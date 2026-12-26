// The saved hosts and their groups, kept in `hosts.json`. Every change goes
// through the functions here, which save it.
import { computed, signal } from "nsh";
import { authOf, normalizeHost, parsePort, type Host, type HostDraft } from "../model/host";
import { newId } from "../model/id";
import { loadJson, saveSoon } from "../services/persist";
import { forgetHostPassword } from "../services/credentials";

const FILE = "hosts.json";
const FILE_VERSION = 1;

/** How long a deleted host can be brought back. */
export const UNDO_DELETE_MS = 8000;

type HostsFile = { version: number; groups: string[]; hosts: Host[] };

export const hosts = signal<Host[]>([]);
/** The groups in the order the user sees them, including empty ones. */
export const groups = signal<string[]>([]);

/** The host deleted last, while it can still be brought back. */
export const lastDeleted = signal<{ host: Host; index: number } | null>(null);
let undoTimer: ReturnType<typeof setTimeout> | undefined;


export async function loadHosts() {
  const file = await loadJson<HostsFile>(FILE, { version: FILE_VERSION, groups: [], hosts: [] });
  const list = (Array.isArray(file.hosts) ? (file.hosts as unknown[]) : [])
    .map((raw) => normalizeHost(raw, () => newId("host")))
    .filter((h): h is Host => h !== null);
  hosts.set(list);
  groups.set(Array.isArray(file.groups) ? file.groups.filter((g) => typeof g === "string" && g.trim()) : []);
}

function save() {
  saveSoon(FILE, { version: FILE_VERSION, groups: groups(), hosts: hosts() } satisfies HostsFile);
}

function ensureGroup(name: string) {
  if (name && !groups().includes(name)) groups.set([...groups(), name]);
}

export function hostById(id: string): Host | undefined {
  return hosts().find((h) => h.id === id);
}

function fromDraft(draft: HostDraft): Omit<Host, "id" | "createdAt"> {
  const address = draft.address.trim();
  return {
    name: draft.name.trim() || address,
    address,
    port: parsePort(draft.port) ?? 22,
    user: draft.user.trim(),
    group: draft.group.trim(),
    icon: "server",
    auth: authOf(draft),
    jumpHostId: draft.jumpHostId || undefined,
  };
}

/** Saves a new host from a valid draft. */
export function addHost(draft: HostDraft): Host {
  const host: Host = { id: newId("host"), createdAt: Date.now(), ...fromDraft(draft) };
  ensureGroup(host.group);
  hosts.set([...hosts(), host]);
  save();
  return host;
}

/** Changes host `id` to what a valid draft says, keeping its icon and history. */
export function updateHost(id: string, draft: HostDraft) {
  const next = fromDraft(draft);
  ensureGroup(next.group);
  hosts.set(hosts().map((h) => (h.id === id ? { ...h, ...next, icon: h.icon, hideMonitor: h.hideMonitor } : h)));
  save();
}

/** Adds a copy of host `id` right after it, named "… 副本". */
export function duplicateHost(id: string): Host | undefined {
  const index = hosts().findIndex((h) => h.id === id);
  if (index < 0) return undefined;
  const source = hosts()[index];
  const copy: Host = { ...source, id: newId("host"), name: `${source.name} 副本`, createdAt: Date.now(), lastConnectedAt: undefined };
  const list = [...hosts()];
  list.splice(index + 1, 0, copy);
  hosts.set(list);
  save();
  return copy;
}

export function moveHost(id: string, group: string) {
  ensureGroup(group);
  hosts.set(hosts().map((h) => (h.id === id ? { ...h, group } : h)));
  save();
}

export function setHideMonitor(id: string, hide: boolean) {
  hosts.set(hosts().map((h) => (h.id === id ? { ...h, hideMonitor: hide } : h)));
  save();
}

export function markConnected(id: string) {
  hosts.set(hosts().map((h) => (h.id === id ? { ...h, lastConnectedAt: Date.now() } : h)));
  save();
}

/**
 * Deletes host `id` at once (no confirmation, as the design asks) and keeps
 * it for `UNDO_DELETE_MS` so `undoDelete` can bring it back. Deleting another
 * in the meantime makes the first one final.
 */
export function removeHost(id: string) {
  const index = hosts().findIndex((h) => h.id === id);
  if (index < 0) return;
  const host = hosts()[index];
  hosts.set(hosts().filter((h) => h.id !== id));
  save();
  clearTimeout(undoTimer);
  // A host deleted before stays deleted: its saved password goes too.
  const earlier = lastDeleted();
  if (earlier) void forgetHostPassword(earlier.host.id).catch(() => {});
  lastDeleted.set({ host, index });
  undoTimer = setTimeout(() => {
    lastDeleted.set(null);
    void forgetHostPassword(host.id).catch(() => {});
  }, UNDO_DELETE_MS);
}

export function undoDelete() {
  const deleted = lastDeleted();
  if (!deleted) return;
  clearTimeout(undoTimer);
  lastDeleted.set(null);
  const list = [...hosts()];
  list.splice(Math.min(deleted.index, list.length), 0, deleted.host);
  hosts.set(list);
  save();
}

/** Whether `host` matches what was typed into a search: its name, address, user or group. */
export function hostMatches(host: Host, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [host.name, host.address, host.user, host.group].some((field) => field.toLowerCase().includes(q));
}

export type HostGroup = { name: string; hosts: Host[] };

/** The hosts matching `query` by group, in the groups' order; hosts without a group come last under "未分组". */
export function groupedHosts(query: string): HostGroup[] {
  const matching = hosts().filter((h) => hostMatches(h, query));
  const named = groups().map((name) => ({ name, hosts: matching.filter((h) => h.group === name) }));
  const loose = matching.filter((h) => !h.group || !groups().includes(h.group));
  return [...named, { name: "未分组", hosts: loose }].filter((g) => g.hosts.length > 0);
}

/** Whether the user has saved any host (the welcome page shows until then). */
export const hasHosts = computed(() => hosts().length > 0);
