// The app's logic without its UI: the models, the stores and the text the
// app builds (paths, shortcuts, sizes). `nsh test` runs it headless.
import { expect, test } from "nsh/test";
import type { TerminalRef } from "tyray-nsh-ui";
import { draftOf, emptyDraft, normalizeHost, parsePort, parseQuickTarget, recentFirst, sshCommand, validateDraft, type Host } from "./model/host";
import { dayAndTime } from "./model/time";
import { DEFAULT_SETTINGS, mergeSettings } from "./model/settings";
import { isMultilinePaste, pastedLines, pastedText, riskOf } from "./model/paste";
import { actionUsing, DEFAULT_KEYBINDINGS, fromKeystroke, toKeystroke } from "./model/keybindings";
import { nameOf, parentOf, shellQuote, toFileEntry } from "./store/files";
import { keptName, resolveUpload } from "./store/uploads";
import { isCodePrompt } from "./model/codePrompt";
import { formatKib } from "./store/monitor";
import { closeTransfers, formatBytes, onTransferEvent, queueTransfer, transfers, transfersOpen } from "./store/transfers";
import { setEphemeral } from "./services/persist";
import { keepUnchanged } from "./store/processes";
import type { Proc } from "./model/view";
import { appKeyPaths, hostsUsingKey } from "./model/keys";
import { DEFAULT_PROC_SORT, nextSort, sizeKib, sortProcs } from "./model/procSort";
import { cpuSince, parseClock, parseStat, reading } from "./model/procCpu";
import { addHost, duplicateHost, groupedHosts, hosts, lastDeleted, moveHost, removeHost, undoDelete, updateHost } from "./store/hosts";
import { moveBefore } from "./model/order";
import { draggedPaths, localPathOf, shellWords } from "./model/remoteDrag";
import { dayOf, factRows, factsText, versionLine, type BuildFacts } from "./model/about";
import { CHANGELOG } from "./model/changelog";
import { accentTokens, contrast, parseColor } from "./model/accent";
import { interruptedText, noteLines, updateText } from "./model/update";
import { attachTerminal, closeSession, disconnectSession, quickConnect, reconnect, sessions } from "./store/sessions";
import { cancelDownload, checkUpdates, installUpdate, updater, updateState } from "./store/updates";

// Nothing here may write the user's config.
setEphemeral(true);

// ---------------------------------------------------------------- hosts

test("a host draft needs an address, a port from 1 to 65535, a user and a key file", () => {
  const empty = validateDraft(emptyDraft());
  expect(empty.address).toBe("请填写主机地址");
  expect(empty.user).toBe("请填写用户名");
  expect(empty.keyPath).toBe("请选择私钥文件");
  for (const port of ["0", "70000", "abc", "22.5", ""]) {
    expect(validateDraft({ ...emptyDraft(), port }).port).toBe("端口在 1–65535 之间");
  }
  const ok = validateDraft({ ...emptyDraft(), address: "10.0.0.1", user: "deploy", authKind: "agent" });
  expect(Object.keys(ok)).toEqual([]);
});

test("ports are whole numbers in range", () => {
  expect(parsePort("22")).toBe(22);
  expect(parsePort(" 2222 ")).toBe(2222);
  expect(parsePort("65535")).toBe(65535);
  expect(parsePort("65536")).toBe(null);
  expect(parsePort("-1")).toBe(null);
});

test("quick connect reads user@host:port", () => {
  expect(parseQuickTarget("deploy@10.0.0.1:2222")).toEqual({ user: "deploy", address: "10.0.0.1", port: 2222 });
  expect(parseQuickTarget("root@example.com")).toEqual({ user: "root", address: "example.com", port: 22 });
  expect(parseQuickTarget("example.com")).toBe(null);
  expect(parseQuickTarget("a@b:99999")).toBe(null);
  expect(parseQuickTarget("a@b c")).toBe(null);
});

test("the ssh command names the port and the key only when needed", () => {
  const host: Host = {
    id: "h",
    name: "web",
    address: "10.0.0.5",
    port: 22,
    user: "deploy",
    group: "",
    icon: "server",
    auth: { kind: "agent" },
    createdAt: 0,
  };
  expect(sshCommand(host)).toBe("ssh deploy@10.0.0.5");
  expect(sshCommand({ ...host, port: 2222, auth: { kind: "key", keyPath: "C:\\My Keys\\id" } })).toBe('ssh -p 2222 -i "C:\\My Keys\\id" deploy@10.0.0.5');
});

test("a host named after its address edits with an empty name", () => {
  const draft = { ...emptyDraft(), address: "10.0.0.9", user: "u", authKind: "agent" as const };
  const host = addHost(draft);
  expect(host.name).toBe("10.0.0.9");
  expect(draftOf(host).name).toBe("");
  removeHost(host.id);
});

test("hosts are grouped, moved, copied, deleted and brought back", () => {
  const base = { ...emptyDraft(), user: "deploy", authKind: "agent" as const };
  const a = addHost({ ...base, address: "10.1.0.1", name: "alpha", group: "生产" });
  const b = addHost({ ...base, address: "10.1.0.2", name: "beta" });
  expect(groupedHosts("").map((g) => g.name)).toContain("生产");
  expect(groupedHosts("alp").flatMap((g) => g.hosts.map((h) => h.name))).toEqual(["alpha"]);

  moveHost(b.id, "生产");
  expect(groupedHosts("").find((g) => g.name === "生产")!.hosts.map((h) => h.name)).toEqual(["alpha", "beta"]);

  const copy = duplicateHost(a.id)!;
  expect(copy.name).toBe("alpha 副本");
  expect(hosts().findIndex((h) => h.id === copy.id)).toBe(hosts().findIndex((h) => h.id === a.id) + 1);

  updateHost(a.id, { ...draftOf(a), port: "2200" });
  expect(hosts().find((h) => h.id === a.id)!.port).toBe(2200);

  removeHost(a.id);
  expect(hosts().some((h) => h.id === a.id)).toBe(false);
  expect(lastDeleted()!.host.id).toBe(a.id);
  undoDelete();
  expect(hosts().some((h) => h.id === a.id)).toBe(true);
  expect(lastDeleted()).toBe(null);

  for (const h of [a, b, copy]) removeHost(h.id);
});

test("hosts saved by the earlier ShellRover read as today's", () => {
  const legacy = { id: "old1", name: "111", host: "10.0.4.12", port: 22, user: "root", auth: "password", keyPath: "", lastUsed: 1796985868728 };
  expect(normalizeHost(legacy, () => "new")).toEqual({
    id: "old1",
    name: "111",
    address: "10.0.4.12",
    port: 22,
    user: "root",
    group: "",
    icon: "server",
    auth: { kind: "password" },
    jumpHostId: undefined,
    hideMonitor: undefined,
    createdAt: 0,
    lastConnectedAt: 1796985868728,
  });
  expect(normalizeHost({ host: "10.0.0.1", auth: "key", keyPath: "C:\\k" }, () => "x")!.auth).toEqual({ kind: "key", keyPath: "C:\\k" });
  expect(normalizeHost({ name: "no address" }, () => "x")).toBe(null);
  expect(normalizeHost("junk", () => "x")).toBe(null);
  expect(normalizeHost({ address: "a", port: 99999 }, () => "x")!.port).toBe(22);
});

// ------------------------------------------------------------- settings

test("settings from a file keep only known keys of the right type", () => {
  const merged = mergeSettings({ appearance: { fontSize: 16, theme: 5, extra: true }, keybindings: { palette: "Ctrl+P" }, unknown: {} });
  expect(merged.appearance.fontSize).toBe(16);
  expect(merged.appearance.theme).toBe(DEFAULT_SETTINGS.appearance.theme);
  expect((merged.appearance as Record<string, unknown>).extra).toBe(undefined);
  expect(merged.keybindings.palette).toBe("Ctrl+P");
  expect(merged.keybindings.newHost).toBe("Ctrl+N");
  expect(mergeSettings("not settings")).toEqual(DEFAULT_SETTINGS);
});

// ---------------------------------------------------------------- paste

test("several pasted lines are told apart from typing", () => {
  expect(isMultilinePaste("\r")).toBe(false);
  expect(isMultilinePaste("ls\r")).toBe(false);
  expect(isMultilinePaste("cd /app\rgit pull\r")).toBe(true);
  expect(isMultilinePaste("\x1b[200~a\nb\x1b[201~")).toBe(true);
  expect(pastedText("\x1b[200~ls\x1b[201~")).toBe("ls");
  expect(pastedLines("a\r\nb\n")).toEqual(["a", "b"]);
});

test("risky lines say what they would do", () => {
  expect(riskOf("rm -rf ./releases/2026.11.*")).toBe("会删除文件");
  expect(riskOf("sudo rm -r /var/log/old")).toBe("会删除文件");
  expect(riskOf("dd if=/dev/zero of=/dev/sda")).toBe("会直接写入磁盘");
  expect(riskOf("sudo reboot")).toBe("会关闭或重启服务器");
  expect(riskOf("DROP TABLE users;")).toBe("会删除数据库数据");
  expect(riskOf("git pull --ff-only")).toBe(null);
  expect(riskOf("ls -rf")).toBe(null);
});

// ------------------------------------------------------------ shortcuts

test("shortcuts convert to the keymap's keystrokes", () => {
  expect(toKeystroke("Ctrl+Shift+T")).toBe("ctrl+shift+t");
  expect(toKeystroke("Ctrl+=")).toBe("ctrl+plus");
  expect(toKeystroke("Ctrl+-")).toBe("ctrl+minus");
  expect(toKeystroke("Ctrl+,")).toBe("ctrl+,");
  expect(toKeystroke("Ctrl+Tab")).toBe("ctrl+tab");
  expect(toKeystroke("")).toBe(null);
});

test("recorded keys read as people write them, and need a modifier, except function keys", () => {
  expect(fromKeystroke("ctrl+shift+t")).toBe("Ctrl+Shift+T");
  expect(fromKeystroke("alt+up")).toBe("Alt+Up");
  expect(fromKeystroke("f5")).toBe("F5");
  for (const typing of ["a", "shift+a", ""]) expect(fromKeystroke(typing)).toBe(null);
  // Every default comes back as it is written.
  for (const label of Object.values(DEFAULT_KEYBINDINGS)) if (label) expect(fromKeystroke(toKeystroke(label)!)).toBe(label);
});

test("a shortcut in use names its action", () => {
  expect(actionUsing(DEFAULT_KEYBINDINGS, "Ctrl+Shift+T", "reopenTab")).toBe("quickConnect");
  expect(actionUsing(DEFAULT_KEYBINDINGS, "Ctrl+Shift+T", "quickConnect")).toBe(null);
  expect(actionUsing(DEFAULT_KEYBINDINGS, "Ctrl+Alt+Q", "palette")).toBe(null);
});

// ------------------------------------------------------- files and sizes

test("remote paths go up, give their name and are quoted", () => {
  expect(parentOf("/home/deploy/app")).toBe("/home/deploy");
  expect(parentOf("/home")).toBe("/");
  expect(parentOf("/")).toBe("/");
  expect(nameOf("/home/deploy/")).toBe("deploy");
  expect(shellQuote("it's")).toBe(`'it'\\''s'`);
});

test("sizes read as people write them", () => {
  expect(formatKib(5_662_310)).toBe("5.4G");
  expect(formatKib(98_304)).toBe("96M");
  expect(formatKib(0)).toBe("0B");
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(83_152_896)).toBe("79.3 MB");
});

test("a process list refresh keeps the processes that did not change as they were", () => {
  const proc = (pid: string, cpu: string): Proc => ({
    pid,
    user: "root",
    mem: "44M",
    cpu,
    name: "tuned",
    cmd: "/usr/sbin/tuned -l -P",
    loc: "/usr/libexec/platform-python3.6",
    cwd: "",
    started: "11-12 18:37",
    env: [],
  });
  const before = [proc("1078", "0.4"), proc("803", "0.0")];
  const after = keepUnchanged(before, [proc("803", "0.0"), proc("1078", "0.5"), proc("9", "0.0")]);
  expect(after[0]).toBe(before[1]);
  expect(after[1]).not.toBe(before[0]);
  expect(after[1].cpu).toBe("0.5");
  expect(after.map((p) => p.pid)).toEqual(["803", "1078", "9"]);
  expect(keepUnchanged(undefined, after)).toBe(after);
});

test("the app's keys are the imported ones and its hosts' ones, each once whatever the case", () => {
  const host = (id: string, auth: Host["auth"]): Host =>
    ({ id, name: id, address: "10.0.0.1", port: 22, user: "root", group: "", icon: "server", auth, createdAt: 0 }) as Host;
  const hosts = [
    host("a", { kind: "key", keyPath: "C:\\keys\\work_ed25519" }),
    host("b", { kind: "key", keyPath: "c:\\KEYS\\work_ed25519" }),
    host("c", { kind: "password" }),
    host("d", { kind: "key", keyPath: "D:\\ssh\\deploy" }),
  ];
  expect(appKeyPaths(["C:\\keys\\WORK_ed25519", "E:\\backup"], hosts)).toEqual(["E:\\backup", "D:\\ssh\\deploy", "C:\\keys\\WORK_ed25519"]);
  expect(appKeyPaths([], [])).toEqual([]);
  expect(hostsUsingKey("C:\\Keys\\work_ed25519", hosts).map((h) => h.id)).toEqual(["a", "b"]);
  expect(hostsUsingKey("E:\\backup", hosts)).toEqual([]);
});

test("the main page lists the hosts connected to, latest first, then the others as saved", () => {
  const h = (id: string, lastConnectedAt?: number) => ({ id, lastConnectedAt }) as Host;
  expect(recentFirst([h("a"), h("b", 100), h("c"), h("d", 300), h("e", 200)]).map((x) => x.id)).toEqual(["d", "e", "b", "a", "c"]);
  expect(recentFirst([])).toEqual([]);
});

test("times read as today, yesterday, or the date", () => {
  const now = new Date(2026, 11, 16, 15, 30).getTime();
  expect(dayAndTime(new Date(2026, 11, 16, 9, 5).getTime(), now)).toBe("今天 09:05");
  expect(dayAndTime(new Date(2026, 11, 15, 23, 59).getTime(), now)).toBe("昨天 23:59");
  expect(dayAndTime(new Date(2026, 10, 2, 8, 0).getTime(), now)).toBe("2026-11-02 08:00");
});

test("the transfers list opens with a batch's first transfer, and stays closed for the batch once closed", () => {
  transfers.set([]);
  transfersOpen.set(false);
  const queue = (name: string) => queueTransfer({ sessionId: "s", direction: "upload", name, to: "/tmp", from: "C:\\" });
  const finish = (id: string) => onTransferEvent("s", { kind: "transfer", transferId: id, level: "done", bytes: 10, total: 10 } as never);

  queue("a");
  expect(transfersOpen()).toBe(true);
  closeTransfers();
  queue("b"); // the same batch: a still runs
  expect(transfersOpen()).toBe(false);

  for (const t of transfers()) finish(t.id);
  queue("c"); // a new batch
  expect(transfersOpen()).toBe(true);
  expect(transfers().map((t) => t.name)).toEqual(["c", "b", "a"]); // the newest first

  transfers.set([]);
  transfersOpen.set(false);
});

test("the process list sorts by the column pressed: numbers largest first, words from A, again the other way", () => {
  const p = (pid: string, user: string, mem: string, cpu: string, name: string, memKib?: number) =>
    ({ pid, user, mem, memKib, cpu, name, cmd: name, loc: `/usr/bin/${name}`, cwd: "", started: "", env: [] }) as Proc;
  const list = [p("80", "root", "2G", "0.5", "mysqld", 2_100_000), p("9", "mysql", "2G", "2.2", "java", 1_900_000), p("1200", "Erp", "196M", "0.0", "gnome")];
  const ids = (sort: Parameters<typeof sortProcs>[1]) => sortProcs(list, sort).map((x) => x.pid);

  expect(ids(DEFAULT_PROC_SORT)).toEqual(["80", "9", "1200"]); // both "2G": by the exact size
  expect(ids({ key: "cpu", desc: true })).toEqual(["9", "80", "1200"]);
  expect(ids({ key: "pid", desc: false })).toEqual(["9", "80", "1200"]); // as numbers, not text
  expect(ids({ key: "user", desc: false })).toEqual(["1200", "9", "80"]); // case aside
  expect(ids({ key: "name", desc: true })).toEqual(["80", "9", "1200"]);

  expect(nextSort(DEFAULT_PROC_SORT, "mem")).toEqual({ key: "mem", desc: false });
  expect(nextSort(DEFAULT_PROC_SORT, "cpu")).toEqual({ key: "cpu", desc: true });
  expect(nextSort(DEFAULT_PROC_SORT, "user")).toEqual({ key: "user", desc: false });

  expect(sizeKib("1.5G")).toBe(1.5 * 1024 * 1024);
  expect(sizeKib("196M")).toBe(196 * 1024);
  expect(sizeKib("512K")).toBe(512);
  expect(sizeKib("0B")).toBe(0);
});

test("a process's CPU is its use between two readings, not its average since it started", () => {
  const rows = parseStat(["1 900 3000 systemd", "42 50 2048 Web Content", "77 10 5 a) b", "not a line"]);
  expect(rows).toEqual([
    { pid: "1", ticks: 900, rssPages: 3000, name: "systemd" },
    { pid: "42", ticks: 50, rssPages: 2048, name: "Web Content" },
    { pid: "77", ticks: 10, rssPages: 5, name: "a) b" },
  ]);
  expect(parseClock(["100", "4096"])).toEqual({ hz: 100, pageBytes: 4096 });
  expect(parseClock(undefined)).toEqual({ hz: 100, pageBytes: 4096 });

  const first = reading(1000, rows);
  // None before a second reading.
  expect(cpuSince(undefined, first, 100).size).toBe(0);
  // 3 s later: systemd used no time, 42 a core and a half (450 ticks), 77 restarted (fewer ticks), 99 is new.
  const later = reading(1003, parseStat(["1 900 3000 systemd", "42 500 2048 Web Content", "77 2 5 a) b", "99 30 1 sh"]));
  const cpu = cpuSince(first, later, 100);
  expect(cpu.get("1")).toBe(0);
  expect(cpu.get("42")).toBe(150);
  expect(cpu.has("77")).toBe(false);
  expect(cpu.has("99")).toBe(false);
  expect(cpuSince(later, later, 100).size).toBe(0);
  // Reopened after a while: no average over the gap, "—" until the next reading.
  expect(cpuSince(first, reading(1060, parseStat(["42 900 2048 Web Content"])), 100).size).toBe(0);
});

test("a tab dragged before another moves there, or to the end; a drop where it is changes nothing", () => {
  const ids = ["a", "b", "c", "d"];
  const move = (id: string, before: string | null) => moveBefore(ids, (x) => x, id, before);
  expect(move("d", "b")).toEqual(["a", "d", "b", "c"]);
  expect(move("a", "c")).toEqual(["b", "a", "c", "d"]);
  expect(move("b", null)).toEqual(["a", "c", "d", "b"]);
  expect(move("b", "c")).toBe(ids);
  expect(move("d", null)).toBe(ids);
  expect(move("b", "b")).toBe(ids);
  expect(move("x", "a")).toBe(ids);
  expect(move("a", "x")).toBe(ids);
});

test("Windows' accent is made readable on the theme: darkened on the light one, lightened on the dark one", () => {
  expect(parseColor("#0078d4")).toEqual([0, 120, 212]);
  expect(parseColor("#0078D4FF")).toEqual([0, 120, 212]);
  expect(parseColor("#fff")).toEqual([255, 255, 255]);
  expect(parseColor("rgba(0, 120, 212, 1)")).toEqual([0, 120, 212]);
  expect(parseColor("accent")).toBe(null);
  expect(accentTokens("nonsense", false, "#ffffff")).toBe(null);

  const white = [255, 255, 255] as [number, number, number];
  const darkSurface = parseColor("#13151b")!;
  // Windows' default blue already reads on white: kept as it is.
  expect(accentTokens("#0078d4", false, "#ffffff")!.accent).toBe("#0078d4");
  // A yellow accent: darkened until it reads on white, lightened stays readable on the dark theme.
  for (const system of ["#ffb900", "#00cc6a", "#e81123", "#0063b1", "#744da9"]) {
    const light = accentTokens(system, false, "#ffffff")!;
    const dark = accentTokens(system, true, "#13151b")!;
    expect(contrast(parseColor(light.accent)!, white)).toBeGreaterThan(4.49);
    expect(contrast(parseColor(dark.accent)!, darkSurface)).toBeGreaterThan(4.49);
    // Text on an accent button reads too.
    expect(contrast(parseColor(light.onAccent)!, parseColor(light.accent)!)).toBeGreaterThan(4.49);
  }
});

test("the about page's facts: the day built, the commit and whether more went in, copied as lines", () => {
  const facts: BuildFacts = {
    version: "1.2.0",
    development: false,
    builtAt: new Date(2026, 11, 24, 9, 5).getTime() / 1000,
    commit: "1a1168c",
    modified: false,
    nsh: "0.11.0",
    russh: "0.55.0",
    system: "Windows 10 (19045) x64",
  };
  expect(dayOf(facts.builtAt)).toBe("2026-12-24");
  expect(versionLine(facts)).toBe("版本 1.2.0 · 2026-12-24 构建");
  expect(versionLine({ ...facts, development: true })).toBe("版本 1.2.0 · 开发版");
  expect(factRows({ ...facts, modified: true })[0].value).toBe("1a1168c（含未提交的改动）");
  expect(factRows({ ...facts, commit: "" })[0].value).toBe("未知");
  expect(factsText(facts).split("\n")).toEqual([
    "ShellRover 版本 1.2.0 · 2026-12-24 构建",
    "代码版本：1a1168c",
    "界面框架：nsh 0.11.0",
    "SSH 组件：russh 0.55.0",
    "操作系统：Windows 10 (19045) x64",
  ]);
});

test("the changelog is newest first, each day once and with something to say", () => {
  const days = CHANGELOG.map((e) => e.date);
  expect(days).toEqual([...new Set(days)].sort().reverse());
  expect(CHANGELOG.every((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.changes.length > 0)).toBe(true);
});

test("files dragged from the file panel give the terminal their paths, quoted when needed; other drags none", () => {
  expect(draggedPaths({ browser: "web", entries: [{ path: "/srv/a.txt" }, { path: "/srv/logs" }] })).toEqual(["/srv/a.txt", "/srv/logs"]);
  for (const other of [{ tab: "x" }, { entries: [] }, { entries: [{ name: "a" }] }, null, undefined]) expect(draggedPaths(other)).toBe(null);
  expect(shellWords(["/etc/nginx/nginx.conf", "/srv/my file", "/srv/it's"])).toBe(`/etc/nginx/nginx.conf '/srv/my file' '/srv/it'\\''s'`);
  expect(localPathOf("file:///C:/Users/me/my%20file.txt")).toBe("C:\\Users\\me\\my file.txt");
});

test("a remote entry reads as the file browser takes it: folders without a size, seconds as milliseconds", () => {
  const entry = { name: "app", path: "/srv/app", kind: "dir", size: 4096, mtime: 1000, mode: 0o755, uid: 0, gid: 0 };
  expect(toFileEntry(entry)).toEqual({ path: "/srv/app", name: "app", kind: "folder", size: undefined, modified: 1_000_000, mode: 0o755 });
  expect(toFileEntry({ ...entry, kind: "file" }).size).toBe(4096);
  expect(toFileEntry({ ...entry, kind: "link" }).kind).toBe("link");
  expect(toFileEntry({ ...entry, kind: "other" }).kind).toBe("file");
});

test("an upload over files that are there: overwritten, only the newer ones, kept beside them, or skipped", () => {
  const conflict = (name: string, newer: boolean) => ({ name, path: `C:\\up\\${name}`, local: "", remote: "", newer });
  const up = {
    locals: ["C:\\up\\a.txt", "C:\\up\\b.txt", "C:\\up\\new.txt"],
    taken: ["a.txt", "a (1).txt", "b.txt"],
    conflicts: [conflict("a.txt", true), conflict("b.txt", false)],
  };
  const names = (...args: [Parameters<typeof resolveUpload>[1], boolean]) => resolveUpload(up, ...args).map((f) => f.name);
  expect(names("overwrite", false)).toEqual(["a.txt", "b.txt", "new.txt"]);
  expect(names("overwrite", true)).toEqual(["a.txt", "new.txt"]);
  expect(names("keep", false)).toEqual(["a (2).txt", "b (1).txt", "new.txt"]);
  expect(names("skip", false)).toEqual(["new.txt"]);
  expect(keptName(".env", new Set([".env"]))).toBe(".env (1)");
});

test("a server's single question for a one-time code is told from a password's", () => {
  expect(isCodePrompt([{ text: "Verification code: ", echo: true }])).toBe(true);
  expect(isCodePrompt([{ text: "Password: ", echo: false }])).toBe(false);
  expect(isCodePrompt([{ text: "Code", echo: true }, { text: "Password", echo: false }])).toBe(false);
});

// -------------------------------------------------------------- updating

const RELEASE = { version: "9.0.0", notes: "## 新功能\n\n- **终端**更快\n", url: "https://example.com", canInstall: true, shell: false };

test("the release notes read as plain lines, and what an update interrupts is said", () => {
  expect(noteLines(RELEASE.notes)).toEqual(["新功能", "· 终端更快"]);
  expect(interruptedText(0, 0)).toBe("");
  expect(interruptedText(2, 1)).toBe("更新会重新启动应用，断开 2 个会话、中断 1 个传输。");
});

test("a check finds a newer version or says the app is up to date; a quiet one that fails says nothing", async () => {
  updateState.set({ kind: "idle" });
  updater.checkForUpdate = () => Promise.reject(new Error("offline"));
  expect(await checkUpdates(true)).toBe(false);
  expect(updateState().kind).toBe("idle");
  await checkUpdates();
  expect(updateText(updateState())).toBe("检查更新失败：offline");
  updater.checkForUpdate = () => Promise.resolve(null);
  await checkUpdates();
  expect(updateState().kind).toBe("latest");
  updater.checkForUpdate = () => Promise.resolve(RELEASE);
  expect(await checkUpdates()).toBe(true);
  expect(updateText(updateState())).toBe("有新版本 9.0.0。");
});

test("an update downloads, installs and restarts; cancelled it can be tried again, and a failure keeps the version", async () => {
  const found = { version: "9.0.0", notes: "", url: "", canInstall: true };
  const steps: string[] = [];
  updater.installAndRestart = async () => void steps.push("install");
  updater.downloadUpdate = async (onProgress) => {
    onProgress?.({ received: 1, total: 4 });
    steps.push(updateText(updateState()));
  };
  updateState.set({ kind: "available", found });
  await installUpdate();
  expect(steps).toEqual(["正在下载 9.0.0，25%", "install"]);

  updater.downloadUpdate = (_, options) => new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
  updateState.set({ kind: "available", found });
  const running = installUpdate();
  cancelDownload();
  await running;
  expect(updateState().kind).toBe("available");

  updater.downloadUpdate = () => Promise.reject(new Error("SHA-256 不符"));
  await installUpdate();
  expect(updateText(updateState())).toBe("更新到 9.0.0 失败：SHA-256 不符");
  expect(steps.length).toBe(2);
});

// ------------------------------------------------------------- sessions

/** A connection starts a moment after it is asked for; ending it before that is not what is tested. */
const started = () => new Promise((r) => setTimeout(r, 20));

/** A session the store takes for a connected one (nothing listens on port 1), and what its terminal is sent. */
async function connectedSession() {
  const id = quickConnect("root@127.0.0.1:1")!;
  await started();
  const sent: string[] = [];
  attachTerminal(id, { write: (text: string) => void sent.push(text) } as unknown as TerminalRef);
  sessions.set(sessions().map((s) => (s.id === id ? { ...s, phase: "connected" as const } : s)));
  return { id, output: () => sent.join("") };
}

/** Where the output takes back the mouse modes a program like vim or htop had set; -1: nowhere. */
const mouseBackAt = (output: string) => output.search(/\x1b\[\?1000;1002;1003;1005;1006;1015l/);

test("a dropped connection takes the terminal back from the program that had it, before saying so", async () => {
  const { id, output } = await connectedSession();
  const deadline = Date.now() + 10000;
  while (sessions().find((s) => s.id === id)?.failure?.kind !== "lost" && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  const said = output();
  closeSession(id);
  expect(mouseBackAt(said)).toBeGreaterThanOrEqual(0);
  // In red, on the screen the program was started from.
  expect(said.lastIndexOf("\x1b[31m")).toBeGreaterThan(mouseBackAt(said));
});

test("disconnecting or reconnecting a connected session takes the terminal back too", async () => {
  const left = await connectedSession();
  disconnectSession(left.id);
  expect(mouseBackAt(left.output())).toBeGreaterThanOrEqual(0);
  closeSession(left.id);

  const again = await connectedSession();
  reconnect(again.id);
  expect(mouseBackAt(again.output())).toBeGreaterThanOrEqual(0);
  expect(again.output().indexOf("重新连接")).toBeGreaterThan(mouseBackAt(again.output()));
  await started();
  closeSession(again.id);
});
