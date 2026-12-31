// The open sessions: one tab each, its SSH connection (in Rust), its
// terminal, the question it waits on and how it failed. The UI reads the
// signals here; everything that changes a session goes through the
// functions here.
import { computed, signal } from "nsh";
import type { TerminalRef } from "tyray-nsh-ui";
import { SshSession, type ConnectOptions, type HostKeyInfo, type PromptInfo, type SshEvent, type SshReply, type SshTarget } from "shellrover-native";
import { hostTarget, parseQuickTarget, type Host } from "../model/host";
import { newId } from "../model/id";
import { isMultilinePaste } from "../model/paste";
import { moveBefore } from "../model/order";
import { colored, logLine, RESTORE, type LogLevel } from "../services/ansi";
import { hostPassword, keyPassphraseAccount } from "../services/credentials";
import { Credentials } from "shellrover-native";
import { hostById, markConnected } from "./hosts";
import { recordConnection } from "./history";
import { settings } from "./settings";
import { sessionTab } from "./workspace";
import type { Status } from "../model/status";
import { savesNothing } from "../services/persist";

/** Retries after a connection drops, and the wait before each, in seconds. */
const RECONNECT_DELAYS = [4, 8, 15, 30, 60];
export const MAX_RECONNECTS = RECONNECT_DELAYS.length;

export type Phase = "connecting" | "connected" | "failed" | "closed";

/** A question a session waits on; the dialog that asks it answers with `answerPrompt`. */
export type Prompt =
  | { kind: "hostKey"; hop: string; info: HostKeyInfo }
  | { kind: "passphrase"; hop: string; keyPath: string; attempt: number }
  | { kind: "password"; hop: string; user: string; attempt: number }
  | { kind: "prompts"; hop: string; name: string; instructions: string; prompts: PromptInfo[] };

/** Why a session is not working. */
export type Failure =
  | { kind: "auth"; message: string; tried: string[]; methods: string[] }
  | { kind: "lost"; message: string; lastActivity: number }
  | { kind: "error"; message: string };

export type LogEntry = { at: number; level: LogLevel; text: string };

export type LiveSession = {
  id: string;
  /** The saved host; `null` for a quick connection. */
  hostId: string | null;
  label: string;
  address: string;
  /** `user@address:port`. */
  target: string;
  user: string;
  phase: Phase;
  /** No shell: only files (the host menu's 只打开文件). */
  filesOnly: boolean;
  latencyMs: number | null;
  algorithm: string | null;
  cols: number;
  rows: number;
  prompt: Prompt | null;
  failure: Failure | null;
  /** The next automatic retry after a drop: which one and when (ms). */
  reconnect: { attempt: number; at: number } | null;
  log: LogEntry[];
  /** It rang the bell while another tab was in front. */
  attention: boolean;
};

/** What a session needs that is not state the UI shows. */
type Handles = {
  native: SshSession;
  /** Counts the connections made for the tab; events of an earlier one are ignored. */
  generation: number;
  target: SshTarget;
  jump: SshTarget | null;
  terminal?: TerminalRef;
  /** Output that came before the terminal was there. */
  pending: string[];
  reconnectTimer?: ReturnType<typeof setTimeout>;
  /** Sends the terminal's size once it has settled (see `resizeSession`). */
  resizeTimer?: ReturnType<typeof setTimeout>;
  /** The secret the user typed last, saved once it worked when they asked to. */
  toSave?: { account: string; secret: string };
  /**
   * When the server last sent something (ms). Kept out of `sessions`: output
   * arrives many times a second, and only a dropped connection reads it.
   */
  lastActivity: number;
};

export const sessions = signal<LiveSession[]>([]);
const handles = new Map<string, Handles>();

/** The session of the tab in front. */
export const activeSession = computed(() => sessions().find((s) => s.id === sessionTab()) ?? null);

export function sessionById(id: string): LiveSession | undefined {
  return sessions().find((s) => s.id === id);
}

/** The native session of tab `id`, for its file operations. */
export function sessionHandle(id: string): SshSession | undefined {
  return handles.get(id)?.native;
}

type Listeners = {
  /** A session connected (again). */
  ready: ((id: string) => void)[];
  /** A session's tab closed. */
  closed: ((id: string) => void)[];
  /** A copy's progress. */
  transfer: ((id: string, event: SshEvent) => void)[];
  /** The user pressed Enter in a terminal (a command ran; its folder may have changed). */
  enter: ((id: string) => void)[];
};

const listeners: Listeners = { ready: [], closed: [], transfer: [], enter: [] };

/** Hears sessions connect, close, and their copies progress. */
export function onSessions<K extends keyof Listeners>(kind: K, listener: Listeners[K][number]) {
  (listeners[kind] as Listeners[K][number][]).push(listener);
}

/** Notes that session `id`'s server just sent something. */
function touch(id: string) {
  const h = handles.get(id);
  if (h) h.lastActivity = Date.now();
}

function lastActivityOf(id: string): number {
  return handles.get(id)?.lastActivity ?? Date.now();
}

function patch(id: string, change: Partial<LiveSession> | ((s: LiveSession) => Partial<LiveSession>)) {
  sessions.set(sessions().map((s) => (s.id === id ? { ...s, ...(typeof change === "function" ? change(s) : change) } : s)));
}

// ---------------------------------------------------------------- status

/** The status mark of a session's tab and host. */
export function statusOf(s: LiveSession): Status {
  if (s.prompt?.kind === "hostKey" && s.prompt.info.status === "changed") return "warning";
  if (s.attention && s.phase === "connected") return "warning";
  if (s.failure) return "error";
  switch (s.phase) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "failed":
      return "error";
    default:
      return "idle";
  }
}

/** What the status bar and host lists say about a session. */
export function statusTextOf(s: LiveSession): string {
  if (s.prompt) return s.prompt.kind === "hostKey" ? "等待确认" : "等待输入";
  if (s.failure?.kind === "auth") return "认证失败";
  if (s.failure?.kind === "lost") return "已断开";
  if (s.failure) return "连接失败";
  return { connecting: "连接中", connected: "已连接", failed: "连接失败", closed: "已断开" }[s.phase];
}

// ------------------------------------------------------------ connecting

async function targetOf(host: Host): Promise<SshTarget> {
  const target: SshTarget = { host: host.address, port: host.port, user: host.user, auth: host.auth.kind };
  if (host.auth.kind === "key") {
    target.keyPath = host.auth.keyPath;
    target.passphrase = await Credentials.get(keyPassphraseAccount(host.auth.keyPath)).catch(() => null);
  }
  if (host.auth.kind === "password") target.password = await hostPassword(host.id).catch(() => null);
  return target;
}

function connectOptions(h: Handles, s: LiveSession): ConnectOptions {
  const { terminal, connection } = settings();
  return {
    target: h.target,
    jump: h.jump,
    shell: !s.filesOnly,
    cols: s.cols,
    rows: s.rows,
    term: terminal.term,
    encoding: terminal.encoding,
    keepaliveSeconds: connection.keepaliveSeconds,
    timeoutSeconds: connection.timeoutSeconds,
    acceptUnknownHosts: connection.unknownHostPolicy === "accept",
    blockChangedHostKeys: connection.blockChangedHostKey,
  };
}

function openSession(init: { hostId: string | null; label: string; target: SshTarget; jump: SshTarget | null; filesOnly: boolean }): string {
  const id = newId("sess");
  const session: LiveSession = {
    id,
    hostId: init.hostId,
    label: init.label,
    address: init.target.host,
    target: hostTarget({ user: init.target.user, address: init.target.host, port: init.target.port ?? 22 }),
    user: init.target.user,
    phase: "connecting",
    filesOnly: init.filesOnly,
    latencyMs: null,
    algorithm: null,
    cols: 120,
    rows: 30,
    prompt: null,
    failure: null,
    reconnect: null,
    log: [],
    attention: false,
  };
  handles.set(id, { native: new SshSession(), generation: 0, target: init.target, jump: init.jump, pending: [], lastActivity: Date.now() });
  sessions.set([...sessions(), session]);
  sessionTab.set(id);
  start(id);
  return id;
}

/** Starts a connection for session `id` on its current native session; `after` hears each event once it is handled. */
function start(id: string, after?: (event: SshEvent) => void) {
  const h = handles.get(id);
  const s = sessionById(id);
  if (!h || !s) return;
  const generation = ++h.generation;
  const listen = (event: SshEvent) => {
    if (handles.get(id)?.generation !== generation) return;
    onEvent(id, event);
    after?.(event);
  };
  // Resolves when the session ends; a start that fails is reported as a failed connection.
  h.native.start(connectOptions(h, s), listen).catch((e) => listen({ kind: "closed", level: "error", text: String(e?.message ?? e) }));
}

/**
 * Opens a session on a saved host: a new tab, or the tab already on it
 * (reconnecting it when it is not connected) unless `newTab`. `filesOnly`
 * connects without a shell.
 */
export async function connectHost(host: Host, options: { newTab?: boolean; filesOnly?: boolean } = {}) {
  if (!options.newTab) {
    const open = sessions().find((s) => s.hostId === host.id && s.filesOnly === !!options.filesOnly);
    if (open) {
      showSession(open.id);
      // A tab that failed or was closed tries again, with the host as it is now.
      if (open.phase === "failed" || open.phase === "closed") void reconnectWithHost(open.id, host);
      return open.id;
    }
  }
  const jumpHost = host.jumpHostId ? hostById(host.jumpHostId) : undefined;
  const [target, jump] = await Promise.all([targetOf(host), jumpHost ? targetOf(jumpHost) : Promise.resolve(null)]);
  return openSession({ hostId: host.id, label: host.name, target, jump, filesOnly: !!options.filesOnly });
}

/** Connects to `user@host:port` as typed, signing in with the SSH agent; not saved as a host. */
export function quickConnect(text: string): string | null {
  const parsed = parseQuickTarget(text);
  if (!parsed) return null;
  const target: SshTarget = { host: parsed.address, port: parsed.port, user: parsed.user, auth: "agent" };
  return openSession({ hostId: null, label: parsed.address, target, jump: null, filesOnly: false });
}

// --------------------------------------------------------------- events

function write(id: string, text: string) {
  const h = handles.get(id);
  if (!h) return;
  if (h.terminal) h.terminal.write(text);
  else h.pending.push(text);
}

/** Session `id` is ending while connected: a program in it can no longer clean up its terminal, so this does. */
function restoreTerminal(id: string) {
  if (sessionById(id)?.phase === "connected") write(id, RESTORE);
}

function onEvent(id: string, event: SshEvent) {
  const s = sessionById(id);
  if (!s) return;
  switch (event.kind) {
    case "log": {
      const level = (event.level ?? "info") as LogLevel;
      const text = event.text ?? "";
      patch(id, (cur) => ({ log: [...cur.log, { at: Date.now(), level, text }] }));
      write(id, logLine(level, text));
      break;
    }
    case "data":
      write(id, event.text ?? "");
      touch(id);
      break;
    case "hostKey":
      patch(id, { prompt: { kind: "hostKey", hop: event.hop ?? s.address, info: event.hostKey! } });
      break;
    case "passphrase":
      patch(id, { prompt: { kind: "passphrase", hop: event.hop ?? s.address, keyPath: event.keyPath ?? "", attempt: event.attempt ?? 1 } });
      break;
    case "password":
      patch(id, { prompt: { kind: "password", hop: event.hop ?? s.address, user: s.user, attempt: event.attempt ?? 1 } });
      break;
    case "prompts":
      patch(id, {
        prompt: { kind: "prompts", hop: event.hop ?? s.address, name: event.name ?? "", instructions: event.text ?? "", prompts: event.prompts ?? [] },
      });
      break;
    case "authFailed":
      patch(id, { failure: { kind: "auth", message: event.text ?? "", tried: event.tried ?? [], methods: event.methods ?? [] } });
      break;
    case "ready":
      onReady(id, event);
      break;
    case "latency":
      touch(id);
      if (s.latencyMs !== (event.latencyMs ?? null)) patch(id, { latencyMs: event.latencyMs ?? null });
      break;
    case "closed":
      onClosed(id, event);
      break;
    case "transfer":
      for (const l of listeners.transfer) l(id, event);
      break;
  }
}

function onReady(id: string, event: SshEvent) {
  const s = sessionById(id)!;
  touch(id);
  patch(id, { phase: "connected", algorithm: event.algorithm ?? null, failure: null, prompt: null, reconnect: null });
  if (s.hostId) markConnected(s.hostId);
  recordConnection({ hostId: s.hostId, label: s.label, target: s.target, outcome: "connected" });
  for (const l of listeners.ready) l(id);
  const h = handles.get(id)!;
  if (h.toSave) {
    // A test's window keeps no password: what the user typed there goes with the session.
    if (!savesNothing()) void Credentials.save(h.toSave.account, h.toSave.secret).catch((e) => console.error(e));
    h.toSave = undefined;
  }
}

function onClosed(id: string, event: SshEvent) {
  const s = sessionById(id)!;
  const failed = event.level === "error";
  const wasConnected = s.phase === "connected";
  restoreTerminal(id);
  if (!failed) {
    patch(id, { phase: "closed", prompt: null });
    return;
  }
  if (wasConnected) {
    write(id, `\r\n${colored(event.text ?? "连接已断开", "red")}\r\n`);
    patch(id, { phase: "failed", prompt: null, failure: { kind: "lost", message: event.text ?? "", lastActivity: lastActivityOf(id) } });
    scheduleReconnect(id, 1);
    return;
  }
  patch(id, (cur) => ({
    phase: "failed",
    prompt: null,
    // An auth failure was reported already, with what was tried.
    failure: cur.failure ?? { kind: "error", message: event.text ?? "连接失败" },
  }));
  recordConnection({ hostId: s.hostId, label: s.label, target: s.target, outcome: "failed", message: event.text ?? undefined });
}

// ------------------------------------------------------- answering

/** Answers the question session `id` waits on. */
export function answerPrompt(id: string, reply: SshReply & { saveAs?: string }) {
  const h = handles.get(id);
  if (!h) return;
  if (reply.saveAs && reply.secret) h.toSave = { account: reply.saveAs, secret: reply.secret };
  patch(id, { prompt: null });
  h.native.reply(reply);
}

/** Gives up the question session `id` waits on, which ends its connecting. */
export function cancelPrompt(id: string) {
  answerPrompt(id, { cancel: true });
}

// --------------------------------------------------- the terminal

/** Connects a session's terminal; output that came before it shows at once. */
export function attachTerminal(id: string, terminal: TerminalRef) {
  const h = handles.get(id);
  if (!h) return;
  h.terminal = terminal;
  for (const text of h.pending.splice(0)) terminal.write(text);
}

/** Several lines pasted into a terminal, waiting for the user to look at them (17 多行粘贴确认). */
export const pendingPaste = signal<{ sessionId: string; data: string } | null>(null);

/** Sessions that each get what is typed into any of them (31 同步输入); `null` when off. */
export const syncGroup = signal<string[] | null>(null);

/** The session shown beside the one in front (10 分屏); `null` when not split. */
export const splitWith = signal<string | null>(null);

/** Writes `data` to session `id`'s shell, and to every other session typing is synced with. */
function writeToShell(id: string, data: string) {
  const targets = syncGroup()?.includes(id) ? syncGroup()! : [id];
  for (const target of targets) {
    if (sessionById(target)?.phase === "connected") handles.get(target)?.native.write(data);
  }
}

/** What the user typed or pasted into session `id`'s terminal: a paste of several lines waits to be confirmed. */
export function sendInput(id: string, data: string) {
  if (sessionById(id)?.phase !== "connected") return;
  if (settings().terminal.confirmMultilinePaste && isMultilinePaste(data)) {
    pendingPaste.set({ sessionId: id, data });
    return;
  }
  writeToShell(id, data);
  if (data.includes("\r")) for (const l of listeners.enter) l(id);
}

/** Sends the confirmed paste: run it (a final Enter), or only paste it (no final newline). */
export function confirmPaste(run: boolean) {
  const paste = pendingPaste();
  pendingPaste.set(null);
  if (!paste) return;
  const text = paste.data.replace(/[\r\n]+(\x1b\[201~)?$/, "$1");
  writeToShell(paste.sessionId, run ? `${text}\r` : text);
}

export function cancelPaste() {
  pendingPaste.set(null);
}

/** Gives session `id`'s terminal the keyboard focus. */
export function focusTerminal(id: string) {
  handles.get(id)?.terminal?.focus();
}

/** Sends `text` to the session in front, as if typed. */
export function sendToActive(text: string) {
  const s = activeSession();
  if (s) sendInput(s.id, text);
}

/** How long a terminal's size must hold before the server hears it: dragging a split passes through many. */
const RESIZE_SETTLE_MS = 120;

export function resizeSession(id: string, cols: number, rows: number) {
  const s = sessionById(id);
  const h = handles.get(id);
  if (!s || !h || (s.cols === cols && s.rows === rows)) return;
  patch(id, { cols, rows });
  // The shell redraws its prompt on each size it hears, so it hears the last one only.
  clearTimeout(h.resizeTimer);
  h.resizeTimer = setTimeout(() => {
    const now = sessionById(id);
    if (now?.phase === "connected") h.native.resize(now.cols, now.rows);
  }, RESIZE_SETTLE_MS);
}

/** Runs `command` on session `id`'s server beside its shell. */
export function execOn(id: string, command: string) {
  const h = handles.get(id);
  if (!h) return Promise.reject(new Error("会话不存在"));
  return h.native.exec(command);
}

// ------------------------------------------------- reconnecting

function scheduleReconnect(id: string, attempt: number) {
  const h = handles.get(id);
  if (!h || !settings().connection.autoReconnect || attempt > MAX_RECONNECTS) return;
  const delay = RECONNECT_DELAYS[attempt - 1] * 1000;
  patch(id, { reconnect: { attempt, at: Date.now() + delay } });
  h.reconnectTimer = setTimeout(() => reconnect(id, attempt), delay);
}

/** Stops the automatic retries of session `id`. */
export function stopAutoReconnect(id: string) {
  const h = handles.get(id);
  if (h) clearTimeout(h.reconnectTimer);
  patch(id, { reconnect: null });
}

/** Connects session `id` again in its tab, keeping its output; `attempt` counts automatic retries. */
export function reconnect(id: string, attempt = 0) {
  const h = handles.get(id);
  const s = sessionById(id);
  if (!h || !s) return;
  clearTimeout(h.reconnectTimer);
  h.native.close();
  h.native.dispose();
  h.native = new SshSession();
  restoreTerminal(id);
  write(id, `\r\n${colored(attempt ? `— 自动重连（第 ${attempt} 次，共 ${MAX_RECONNECTS} 次）—` : "— 重新连接 —", "gray")}\r\n`);
  patch(id, { phase: "connecting", failure: null, prompt: null, reconnect: null, latencyMs: null });
  start(id, (event) => {
    // A retry that failed again waits for the next one.
    if (event.kind === "closed" && event.level === "error" && attempt && sessionById(id)?.failure?.kind !== "auth") {
      patch(id, { failure: { kind: "lost", message: event.text ?? "", lastActivity: lastActivityOf(id) } });
      scheduleReconnect(id, attempt + 1);
    }
  });
}

/** Reconnects session `id` after its host was changed (another key, a fixed address). */
export async function reconnectWithHost(id: string, host: Host) {
  const h = handles.get(id);
  if (!h) return;
  h.target = await targetOf(host);
  patch(id, { label: host.name, address: host.address, user: host.user, target: hostTarget(host) });
  reconnect(id);
}

// ------------------------------------------------------- tabs

/** Marks session `id` as wanting attention (its bell rang in the background), or clears it. */
/** Brings session `id`'s tab to the front ("": none), clearing the mark its bell left. */
export function showSession(id: string) {
  sessionTab.set(id);
  if (id) setAttention(id, false);
}

export function setAttention(id: string, on: boolean) {
  if (sessionById(id)?.attention !== on) patch(id, { attention: on });
}

export function renameSession(id: string, label: string) {
  if (label.trim()) patch(id, { label: label.trim() });
}

/** Opens another session on the same server, in a new tab. */
export function duplicateSession(id: string) {
  const s = sessionById(id);
  const h = handles.get(id);
  if (!s || !h) return;
  const host = s.hostId ? hostById(s.hostId) : undefined;
  if (host) void connectHost(host, { newTab: true });
  else openSession({ hostId: null, label: s.label, target: h.target, jump: h.jump, filesOnly: false });
}

/** Where the tabs closed last went, to open again (newest last). */
const closedTabs: { hostId: string | null; label: string; target: SshTarget; jump: SshTarget | null }[] = [];
const MAX_CLOSED_TABS = 20;

export function reopenClosedTab() {
  const last = closedTabs.pop();
  if (!last) return;
  const host = last.hostId ? hostById(last.hostId) : undefined;
  if (host) void connectHost(host, { newTab: true });
  else openSession({ ...last, filesOnly: false });
}

export const canReopenTab = () => closedTabs.length > 0;

export function closeOtherSessions(id: string) {
  for (const s of sessions()) if (s.id !== id) closeSession(s.id);
}

export function closeSessionsRightOf(id: string) {
  const index = sessions().findIndex((s) => s.id === id);
  for (const s of sessions().slice(index + 1)) closeSession(s.id);
}

/** Moves to the next (`step` 1) or previous (-1) tab, around the ends. */
export function cycleSession(step: number) {
  const list = sessions();
  if (list.length === 0) return;
  const index = list.findIndex((s) => s.id === sessionTab());
  showSession(list[(index + step + list.length) % list.length].id);
}

// ---------------------------------------------------- closing

/** Moves session `id`'s tab before `beforeId`'s (`null`: to the end). */
export function moveSession(id: string, beforeId: string | null) {
  const list = sessions();
  const moved = moveBefore(list, (s) => s.id, id, beforeId);
  if (moved !== list) sessions.set([...moved]);
}

/** Disconnects session `id` and closes its tab. */
export function closeSession(id: string) {
  const h = handles.get(id);
  const s = sessionById(id);
  if (h && s) {
    clearTimeout(h.reconnectTimer);
    clearTimeout(h.resizeTimer);
    h.native.close();
    h.native.dispose();
    handles.delete(id);
    if (!s.filesOnly) {
      closedTabs.push({ hostId: s.hostId, label: s.label, target: h.target, jump: h.jump });
      if (closedTabs.length > MAX_CLOSED_TABS) closedTabs.shift();
    }
  }
  if (splitWith() === id) splitWith.set(null);
  const group = syncGroup()?.filter((x) => x !== id) ?? null;
  syncGroup.set(group && group.length > 1 ? group : null);
  const list = sessions();
  const index = list.findIndex((s) => s.id === id);
  const rest = list.filter((s) => s.id !== id);
  sessions.set(rest);
  for (const l of listeners.closed) l(id);
  if (sessionTab() === id) showSession(rest[Math.min(index, rest.length - 1)]?.id ?? "");
}

/** Disconnects session `id`, keeping its tab and output. */
export function disconnectSession(id: string) {
  const h = handles.get(id);
  if (!h) return;
  clearTimeout(h.reconnectTimer);
  h.generation++; // its "closed" event is the user's doing, not a drop
  h.native.close();
  restoreTerminal(id);
  patch(id, { phase: "closed", reconnect: null, prompt: null });
}
