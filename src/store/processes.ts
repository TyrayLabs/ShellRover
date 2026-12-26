// The server's processes for the process page (11 进程管理): the list,
// refreshed every 3 seconds, the chosen one's details and environment, and
// ending one (with sudo when it is someone else's).
import { signal } from "nsh";
import type { Proc } from "../model/view";
import { formatKib } from "./monitor";
import { cpuSince, parseClock, parseStat, PROC_STAT_SCRIPT, reading, type CpuReading } from "../model/procCpu";
import { activeSession, execOn } from "./sessions";
import { go, page } from "./app";

export const PROCESSES_EVERY_MS = 3000;

/** The session whose process tab is open (11: "进程 · host", beside its session's tab), or `null`. */
export const processesTab = signal<string | null>(null);

/** Opens the process tab of the session in front and shows it. */
export function openProcesses() {
  const s = activeSession();
  if (s) processesTab.set(s.id);
  go("processes");
}

/** Closes the process tab, back to the sessions when it was showing. */
export function closeProcesses() {
  processesTab.set(null);
  if (page() === "processes") go("workspace");
}

const LIST = [
  "export LC_ALL=C",
  "echo @ps; ps -eo pid=,user:32=,rss=,etimes=,comm:64=,args= --sort=-rss 2>/dev/null",
  // Each process's CPU now comes from its ticks between two readings (`ps` only has its average).
  PROC_STAT_SCRIPT,
  `echo @exe; for p in /proc/[0-9]*; do e=$(readlink "$p/exe" 2>/dev/null) && echo "\${p#/proc/} $e"; done`,
].join("\n");

export type ProcList = { procs: Proc[]; at: number };

export const processList = signal<Record<string, ProcList>>({});
/** Why the list could not be read, by session. */
export const processError = signal<Record<string, string>>({});
/** An error ending a process, shown in the page (33: not a dialog), with whether sudo may help. */
export const killError = signal<{ sessionId: string; pid: string; message: string; sudo: boolean } | null>(null);

const pad = (n: number) => String(n).padStart(2, "0");

function startedAt(elapsedSeconds: number): string {
  const d = new Date(Date.now() - elapsedSeconds * 1000);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Each session's last CPU reading, for the next list's CPU. */
const cpuReadings = new Map<string, CpuReading>();

function parseList(sessionId: string, text: string): Proc[] {
  const exe = new Map<string, string>();
  const rows: string[] = [];
  const stat: string[] = [];
  const clock: string[] = [];
  let uptime = 0;
  let section = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("@")) section = line.slice(1).trim();
    else if (!line.trim()) continue;
    else if (section === "ps") rows.push(line);
    else if (section === "stat") stat.push(line);
    else if (section === "clk") clock.push(line.trim());
    else if (section === "up") uptime = parseFloat(line);
    else if (section === "exe") {
      const space = line.indexOf(" ");
      exe.set(line.slice(0, space), line.slice(space + 1));
    }
  }
  const now = reading(uptime, parseStat(stat));
  const cpu = cpuSince(cpuReadings.get(sessionId), now, parseClock(clock).hz);
  cpuReadings.set(sessionId, now);
  return rows.map((line) => {
    const [pid, user, rss, etimes, comm, ...args] = line.trim().split(/\s+/);
    return {
      pid,
      user,
      mem: formatKib(Number(rss)),
      memKib: Number(rss),
      // "—" until a second reading gives it.
      cpu: cpu.has(pid) ? cpu.get(pid)!.toFixed(1) : "—",
      name: comm,
      cmd: args.join(" ") || comm,
      loc: exe.get(pid) ?? "—",
      cwd: "",
      started: startedAt(Number(etimes)),
      env: [],
    };
  });
}

const SAME_WHEN_EQUAL = ["pid", "user", "mem", "memKib", "cpu", "name", "cmd", "loc", "started"] as const satisfies readonly (keyof Proc)[];

/** `next`, with each process that did not change kept as the object it was, so its row has nothing to update. */
export function keepUnchanged(prev: readonly Proc[] | undefined, next: Proc[]): Proc[] {
  if (!prev?.length) return next;
  const before = new Map(prev.map((p) => [p.pid, p]));
  return next.map((p) => {
    const old = before.get(p.pid);
    return old && SAME_WHEN_EQUAL.every((key) => old[key] === p[key]) ? old : p;
  });
}

export async function loadProcesses(sessionId: string) {
  try {
    const out = await execOn(sessionId, LIST);
    if (!out.stdout.includes("@ps")) throw new Error(out.stderr.trim() || "读取进程失败");
    const procs = keepUnchanged(processList()[sessionId]?.procs, parseList(sessionId, out.stdout));
    processList.set({ ...processList(), [sessionId]: { procs, at: Date.now() } });
    if (sessionId in processError()) {
      const { [sessionId]: _, ...rest } = processError();
      processError.set(rest);
    }
  } catch (e) {
    processError.set({ ...processError(), [sessionId]: String((e as Error)?.message ?? e) });
  }
}

export type ProcDetail = { cwd: string; env: [string, string][] | null };

/** A process's working folder and environment; `env` is `null` when it may not be read (another user's). */
export async function loadDetail(sessionId: string, pid: string): Promise<ProcDetail> {
  const out = await execOn(sessionId, `readlink /proc/${pid}/cwd 2>/dev/null; echo @env; tr '\\000' '\\n' < /proc/${pid}/environ 2>/dev/null || echo @denied`);
  const [cwd, envText = ""] = out.stdout.split("@env");
  const denied = envText.includes("@denied");
  const env = denied
    ? null
    : envText
        .split("\n")
        .filter((l) => l.includes("="))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)] as [string, string]);
  return { cwd: cwd.trim() || "—", env };
}

/** Ends process `pid` of `owner`, as the session's `user`; with `sudo`, as root (without asking for a password). */
export async function killProcess(sessionId: string, pid: string, who: { owner: string; user: string }, sudo = false) {
  if (!/^\d+$/.test(pid)) return;
  const out = await execOn(sessionId, `${sudo ? "sudo -n " : ""}kill ${pid}`).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  if (!out.code) {
    killError.set(null);
    return loadProcesses(sessionId);
  }
  const text = out.stderr.trim();
  if (sudo) {
    const needsPassword = /password|密码/i.test(text);
    killError.set({
      sessionId,
      pid,
      sudo: false,
      message: needsPassword ? `用 sudo 结束 PID ${pid} 需要密码，请在终端里运行 sudo kill ${pid}。` : `用 sudo 结束 PID ${pid} 失败：${text}`,
    });
    return;
  }
  const denied = /not permitted|permission/i.test(text);
  killError.set({
    sessionId,
    pid,
    sudo: denied,
    message: denied ? `结束 PID ${pid} 失败：进程属于 ${who.owner}，${who.user} 没有权限。` : `结束 PID ${pid} 失败：${text}`,
  });
}
