// A saved host: where it is, who signs in, and how. Passwords are never
// part of it; they live in the Windows Credential Manager.

export type HostIcon = "server" | "database" | "hard-drive";

/** How a host signs in. */
export type HostAuth =
  | { kind: "key"; keyPath: string }
  | { kind: "password" }
  | { kind: "agent" };

export type AuthKind = HostAuth["kind"];

export type Host = {
  id: string;
  /** What lists show; the address when the user gave none. */
  name: string;
  address: string;
  port: number;
  user: string;
  /** The group's name; "" for none. */
  group: string;
  icon: HostIcon;
  auth: HostAuth;
  /** The saved host to go through first (ProxyJump); none when absent. */
  jumpHostId?: string;
  /** The server state column is hidden for it (a host without /proc). */
  hideMonitor?: boolean;
  createdAt: number;
  lastConnectedAt?: number;
};

/** What the new-host dialog edits: every field as typed. */
export type HostDraft = {
  address: string;
  port: string;
  user: string;
  name: string;
  group: string;
  authKind: AuthKind;
  keyPath: string;
  /** The jump host's id; "" for none. */
  jumpHostId: string;
};

export type DraftErrors = Partial<Record<keyof HostDraft, string>>;

export const DEFAULT_PORT = 22;

export function emptyDraft(group = ""): HostDraft {
  return { address: "", port: String(DEFAULT_PORT), user: "", name: "", group, authKind: "key", keyPath: "", jumpHostId: "" };
}

export function draftOf(host: Host): HostDraft {
  return {
    address: host.address,
    port: String(host.port),
    user: host.user,
    name: host.name === host.address ? "" : host.name,
    group: host.group,
    authKind: host.auth.kind,
    keyPath: host.auth.kind === "key" ? host.auth.keyPath : "",
    jumpHostId: host.jumpHostId ?? "",
  };
}

/** The port typed, when it is a whole number from 1 to 65535. */
export function parsePort(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const port = Number(text.trim());
  return port >= 1 && port <= 65535 ? port : null;
}

/** What is wrong with each field; empty when the draft can be saved. */
export function validateDraft(draft: HostDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.address.trim()) errors.address = "请填写主机地址";
  else if (/\s/.test(draft.address.trim())) errors.address = "主机地址不能有空格";
  if (parsePort(draft.port) === null) errors.port = "端口在 1–65535 之间";
  if (!draft.user.trim()) errors.user = "请填写用户名";
  if (draft.authKind === "key" && !draft.keyPath.trim()) errors.keyPath = "请选择私钥文件";
  return errors;
}

export function hasErrors(errors: DraftErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** The auth a draft describes. */
export function authOf(draft: HostDraft): HostAuth {
  switch (draft.authKind) {
    case "key":
      return { kind: "key", keyPath: draft.keyPath.trim() };
    case "password":
      return { kind: "password" };
    case "agent":
      return { kind: "agent" };
  }
}

/** `user@address:port`, as the status bar shows it. */
/**
 * The hosts as the main page lists them: those connected to, the latest
 * first, then those never connected to, in the order they were saved.
 */
export function recentFirst(list: Host[]): Host[] {
  const seen = list.filter((h) => h.lastConnectedAt).sort((a, b) => b.lastConnectedAt! - a.lastConnectedAt!);
  return [...seen, ...list.filter((h) => !h.lastConnectedAt)];
}

export function hostTarget(host: Pick<Host, "user" | "address" | "port">): string {
  return `${host.user}@${host.address}:${host.port}`;
}

/** The OpenSSH command that reaches `host`. */
export function sshCommand(host: Host): string {
  const parts = ["ssh"];
  if (host.port !== DEFAULT_PORT) parts.push("-p", String(host.port));
  if (host.auth.kind === "key") parts.push("-i", quoteArg(host.auth.keyPath));
  parts.push(`${host.user}@${host.address}`);
  return parts.join(" ");
}

function quoteArg(arg: string): string {
  return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

/** `user@host:port` (user and port optional) as typed into quick connect. */
export type QuickTarget = { user: string; address: string; port: number };

export function parseQuickTarget(text: string, defaultUser = ""): QuickTarget | null {
  const m = /^(?:([^@\s]+)@)?(\[[^\]]+\]|[^:\s@]+)(?::(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const port = m[3] ? parsePort(m[3]) : DEFAULT_PORT;
  if (port === null) return null;
  const user = m[1] ?? defaultUser;
  if (!user) return null;
  return { user, address: m[2].replace(/^\[|\]$/g, ""), port };
}

const AUTH_KINDS: AuthKind[] = ["key", "password", "agent"];
const ICONS: HostIcon[] = ["server", "database", "hard-drive"];

/**
 * A host as saved, checked and brought to the current shape: hosts saved by
 * the earlier ShellRover (`host`, `auth: "password"`, `keyPath`, `lastUsed`)
 * read as today's. `null` for something that is no host (no address).
 */
export function normalizeHost(raw: unknown, fallbackId: () => string): Host | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const address = text(r.address) || text(r.host);
  if (!address) return null;
  const legacyKind = typeof r.auth === "string" ? (r.auth as string) : undefined;
  const authKind = (legacyKind ?? text((r.auth as { kind?: unknown } | undefined)?.kind)) as AuthKind;
  const keyPath = text((r.auth as { keyPath?: unknown } | undefined)?.keyPath) || text(r.keyPath);
  const kind: AuthKind = AUTH_KINDS.includes(authKind) ? authKind : keyPath ? "key" : "password";
  const port = typeof r.port === "number" ? r.port : parsePort(String(r.port ?? ""));
  const lastConnectedAt = typeof r.lastConnectedAt === "number" ? r.lastConnectedAt : typeof r.lastUsed === "number" ? r.lastUsed : undefined;
  return {
    id: text(r.id) || fallbackId(),
    name: text(r.name) || address,
    address,
    port: port && port >= 1 && port <= 65535 ? port : DEFAULT_PORT,
    user: text(r.user),
    group: text(r.group),
    icon: ICONS.includes(r.icon as HostIcon) ? (r.icon as HostIcon) : "server",
    auth: kind === "key" ? { kind, keyPath } : { kind },
    jumpHostId: text(r.jumpHostId) || undefined,
    hideMonitor: r.hideMonitor === true || undefined,
    createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
    lastConnectedAt,
  };
}
