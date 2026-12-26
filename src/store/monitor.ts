// The server state the workspace's left column shows (CPU, memory, network,
// disks, the biggest processes), read from /proc every 3 seconds while the
// session is connected.
import { signal } from "nsh";
import { cpuSince, parseClock, parseStat, PROC_STAT_SCRIPT, reading, type CpuReading, type ProcTicks } from "../model/procCpu";
import type { Monitor } from "../model/view";
import { activeSession, execOn, sessionById } from "./sessions";

export const MONITOR_EVERY_MS = 3000;
/** How many samples the network sparkline shows, and its tallest bar. */
export const SPARK_LENGTH = 30;
const SPARK_HEIGHT = 34;
/** A meter turns to the warning color from here (percent). */
const HIGH_PERCENT = 85;
/** How many disks and processes the panel lists. */
const MAX_DISKS = 4;
const MAX_PROCS = 4;

/** What the monitor's process card lists the top of: memory or CPU (its header pressed). */
export const monitorProcSort = signal<"mem" | "cpu">("mem");

/** One script for everything, so each sample is one round trip. */
const SAMPLE = [
  "export LC_ALL=C",
  "[ -r /proc/stat ] || { echo @noproc; exit 0; }",
  "echo @host; hostname",
  "echo @ip; hostname -I 2>/dev/null | awk '{print $1}'",
  "echo @uptime; cat /proc/uptime",
  "echo @load; cat /proc/loadavg",
  "echo @cpu; head -n 1 /proc/stat",
  "echo @mem; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo",
  "echo @route; awk '$2==\"00000000\"{print $1; exit}' /proc/net/route",
  "echo @net; tail -n +3 /proc/net/dev",
  "echo @disk; df -kP -x tmpfs -x devtmpfs -x overlay -x squashfs 2>/dev/null | tail -n +2",
  // The processes' memory and ticks, for the top by memory and by CPU now.
  PROC_STAT_SCRIPT,
].join("\n");

type Counters = { at: number; cpuTotal: number; cpuIdle: number; rx: number; tx: number };

export type MonitorState =
  | { kind: "loading" }
  | { kind: "ready"; data: Monitor; at: number }
  /** The server has no /proc (BusyBox, a network device). */
  | { kind: "unavailable" }
  | { kind: "error"; message: string };

export const monitors = signal<Record<string, MonitorState>>({});

const counters = new Map<string, Counters>();
/** Each session's last reading of its processes' ticks. */
const cpuReadings = new Map<string, CpuReading>();
const sparks = new Map<string, number[]>();
const timers = new Map<string, ReturnType<typeof setInterval>>();

const set = (id: string, state: MonitorState) => monitors.set({ ...monitors(), [id]: state });

/** Starts sampling session `id` (it just connected). */
export function startMonitor(id: string) {
  stopMonitor(id);
  if (!monitors()[id]) set(id, { kind: "loading" });
  void sample(id);
  timers.set(id, setInterval(() => void sample(id), MONITOR_EVERY_MS));
}

/** Stops sampling session `id`, keeping its last data (shown dimmed after a drop). */
export function stopMonitor(id: string) {
  clearInterval(timers.get(id));
  timers.delete(id);
  counters.delete(id);
  cpuReadings.delete(id);
}

export function forgetMonitor(id: string) {
  stopMonitor(id);
  sparks.delete(id);
  const { [id]: _, ...rest } = monitors();
  monitors.set(rest);
}

async function sample(id: string) {
  const s = sessionById(id);
  if (!s || s.phase !== "connected") return stopMonitor(id);
  // Only the tab in front is sampled; the others keep their last data.
  if (activeSession()?.id !== id && monitors()[id]?.kind === "ready") return;
  const out = await execOn(id, SAMPLE).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  if (!timers.has(id)) return;
  if (out.stdout.includes("@noproc")) {
    set(id, { kind: "unavailable" });
    return stopMonitor(id);
  }
  if (!out.stdout.includes("@cpu")) {
    set(id, { kind: "error", message: out.stderr.trim() || "读取服务器状态失败" });
    return;
  }
  set(id, { kind: "ready", data: parse(id, out.stdout), at: Date.now() });
}

/** The output's sections, by their `@name` line. */
function sections(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("@")) current = line.slice(1).trim();
    else if (current && line.trim()) (out[current] ??= []).push(line.trim());
  }
  return out;
}

/** "5.4G", "96M", "608M" from KiB. */
export function formatKib(kib: number): string {
  if (kib >= 1024 * 1024) return `${(kib / 1024 / 1024).toFixed(1).replace(/\.0$/, "")}G`;
  if (kib >= 1024) return `${Math.round(kib / 1024)}M`;
  return kib > 0 ? `${kib}K` : "0B";
}

function rate(bytesPerSecond: number): string {
  const kb = bytesPerSecond / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB/s` : `${Math.round(kb)} KB/s`;
}

function uptimeText(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  if (days > 0) return `${days} 天`;
  const hours = Math.floor(seconds / 3600);
  return hours > 0 ? `${hours} 小时` : `${Math.max(1, Math.floor(seconds / 60))} 分钟`;
}

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function parse(id: string, text: string): Monitor {
  const sec = sections(text);
  const now = Date.now();
  const previous = counters.get(id);

  const cpuFields = (sec.cpu?.[0] ?? "").split(/\s+/).slice(1).map(Number);
  const cpuIdle = (cpuFields[3] ?? 0) + (cpuFields[4] ?? 0);
  const cpuTotal = cpuFields.reduce((a, b) => a + (b || 0), 0);
  const cpu = previous ? percent(cpuTotal - previous.cpuTotal - (cpuIdle - previous.cpuIdle), cpuTotal - previous.cpuTotal) : 0;

  const mem: Record<string, number> = {};
  for (const line of sec.mem ?? []) {
    const [key, value] = line.split(":");
    mem[key] = parseInt(value, 10) || 0;
  }
  const memUsed = (mem.MemTotal ?? 0) - (mem.MemAvailable ?? 0);
  const swapUsed = (mem.SwapTotal ?? 0) - (mem.SwapFree ?? 0);

  const iface = sec.route?.[0] ?? "";
  const netLine = (sec.net ?? []).find((l) => l.startsWith(`${iface}:`)) ?? (sec.net ?? []).find((l) => !l.startsWith("lo:")) ?? "";
  const [netName, netData = ""] = netLine.split(":");
  const netFields = netData.trim().split(/\s+/).map(Number);
  const rx = netFields[0] || 0;
  const tx = netFields[8] || 0;
  const seconds = previous ? (now - previous.at) / 1000 : 0;
  const down = seconds ? (rx - previous!.rx) / seconds : 0;
  const up = seconds ? (tx - previous!.tx) / seconds : 0;
  counters.set(id, { at: now, cpuTotal, cpuIdle, rx, tx });

  const history = [...(sparks.get(id) ?? []), up + down].slice(-SPARK_LENGTH);
  sparks.set(id, history);
  // Bar heights in points, the busiest sample the tallest.
  const busiest = Math.max(1, ...history);
  const spark = history.map((v) => Math.max(2, Math.round((v / busiest) * SPARK_HEIGHT)));

  const disks = (sec.disk ?? [])
    .map((line) => line.split(/\s+/))
    .filter((f) => f.length >= 6 && f[5].startsWith("/"))
    .map((f) => ({ size: Number(f[1]), used: Number(f[2]), path: f[5] }))
    .sort((a, b) => (a.path === "/" ? -1 : b.path === "/" ? 1 : b.size - a.size))
    .slice(0, MAX_DISKS)
    .map((d) => {
      const w = percent(d.used, d.size);
      return { path: d.path, text: `${formatKib(d.used)} / ${formatKib(d.size)}`, w, high: w >= HIGH_PERCENT };
    });

  // CPU now: each process's ticks since the last sample ("—" until there is one).
  const { hz, pageBytes } = parseClock(sec.clk);
  const rows = parseStat(sec.stat ?? []);
  const ticksNow = reading(parseFloat(sec.up?.[0] ?? "0"), rows);
  const cpuNow = cpuSince(cpuReadings.get(id), ticksNow, hz);
  cpuReadings.set(id, ticksNow);
  const shown = (r: ProcTicks) => ({
    name: r.name,
    mem: formatKib((r.rssPages * pageBytes) / 1024),
    cpu: cpuNow.has(r.pid) ? cpuNow.get(r.pid)!.toFixed(1) : "—",
  });
  const procs = [...rows].sort((a, b) => b.rssPages - a.rssPages).slice(0, MAX_PROCS).map(shown);
  const procsByCpu =
    cpuNow.size > 0
      ? [...rows].sort((a, b) => (cpuNow.get(b.pid) ?? -1) - (cpuNow.get(a.pid) ?? -1)).slice(0, MAX_PROCS).map(shown)
      : undefined;

  const uptimeSeconds = parseFloat(sec.uptime?.[0] ?? "0");
  const s = sessionById(id);
  const memW = percent(memUsed, mem.MemTotal ?? 0);
  const swapW = percent(swapUsed, mem.SwapTotal ?? 0);
  return {
    name: sec.host?.[0] ?? s?.label ?? "",
    ip: sec.ip?.[0] ?? s?.address ?? "",
    uptime: uptimeText(uptimeSeconds),
    load: (sec.load?.[0] ?? "").split(/\s+/).slice(0, 3).join(" "),
    bars: [
      { label: "CPU", text: `${cpu}%`, w: cpu, high: cpu >= HIGH_PERCENT },
      { label: "内存", text: `${formatKib(memUsed)} / ${formatKib(mem.MemTotal ?? 0)}`, w: memW, high: memW >= HIGH_PERCENT },
      { label: "交换", text: `${formatKib(swapUsed)} / ${formatKib(mem.SwapTotal ?? 0)}`, w: swapW, high: swapW >= HIGH_PERCENT },
    ],
    procs,
    procsByCpu,
    up: rate(Math.max(0, up)),
    down: rate(Math.max(0, down)),
    iface: netName?.trim() || iface,
    latency: s?.latencyMs == null ? "—" : `${s.latencyMs} ms`,
    spark,
    disks,
  };
}
