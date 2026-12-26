// The remote files of each session: how the file browser reads and changes
// them (over the session's SFTP channel), the folder it shows, and following
// the terminal to its folder.
import { signal } from "nsh";
import type { RemoteEntry } from "shellrover-native";
import type { FileBrowserRef, FileEntry, FileSource } from "tyray-nsh-ui";
import { execOn, sessionHandle } from "./sessions";

/** The folder each session's file browser shows. */
const folders = signal<Record<string, string>>({});
const sources = new Map<string, FileSource>();
const browsers = new Map<string, FileBrowserRef>();

/** The folder session `id`'s browser shows; `undefined` until it first connected. */
export const folderOf = (id: string): string | undefined => folders()[id];

export function showFolder(id: string, folder: string) {
  if (id in folders()) folders.set({ ...folders(), [id]: folder });
}

const native = (id: string) => {
  const n = sessionHandle(id);
  if (!n) throw new Error("会话已关闭");
  return n;
};

/** The folder that holds `path`. */
export function parentOf(path: string): string {
  const cut = path.replace(/\/+$/, "").lastIndexOf("/");
  return cut <= 0 ? "/" : path.slice(0, cut);
}

export const nameOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() ?? "";

/** Single-quotes `text` for the remote shell. */
export const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** A remote entry as the file browser takes it. */
export function toFileEntry(e: RemoteEntry): FileEntry {
  const folder = e.kind === "dir";
  return {
    path: e.path,
    name: e.name,
    kind: folder ? "folder" : e.kind === "link" ? "link" : "file",
    size: folder ? undefined : e.size,
    modified: e.mtime ? e.mtime * 1000 : undefined,
    mode: e.mode,
  };
}

/** Runs `command` on the server; an error with what it said when it fails. */
async function run(id: string, command: string, problem: string) {
  const out = await execOn(id, command);
  if (out.code) throw new Error(out.stderr.trim() || problem);
  return out.stdout;
}

/** How the file browser reads and changes session `id`'s files. The same object each time: a new one would make it read again. */
export function fileSource(id: string): FileSource {
  const known = sources.get(id);
  if (known) return known;
  /** The folders among what was listed: deleting one takes what is in it too. */
  const isFolder = new Map<string, boolean>();
  const source: FileSource = {
    async list(folder) {
      const entries = await native(id).listDir(folder);
      for (const e of entries) isFolder.set(e.path, e.kind === "dir");
      return entries.map(toFileEntry);
    },
    rename: (from, to) => native(id).rename(from, to),
    makeFolder: (path) => native(id).makeDir(path),
    async remove(paths) {
      const inside = paths.filter((p) => isFolder.get(p));
      for (const path of paths) if (!isFolder.get(path)) await native(id).remove(path, false);
      if (inside.length) await run(id, `rm -rf -- ${inside.map(shellQuote).join(" ")}`, "删除失败");
    },
    async setMode(paths, mode) {
      for (const path of paths) await native(id).chmod(path, mode);
    },
  };
  sources.set(id, source);
  return source;
}

/** Session `id` connected: its browser starts at the root, or reads its folder again. */
export function openBrowser(id: string) {
  if (id in folders()) refresh(id);
  else folders.set({ ...folders(), [id]: "/" });
}

export function closeBrowser(id: string) {
  const { [id]: _, ...rest } = folders();
  folders.set(rest);
  sources.delete(id);
  browsers.delete(id);
}

/** The browser shown for session `id`, to have it read again. */
export function attachBrowser(id: string, browser: FileBrowserRef) {
  browsers.set(id, browser);
}

export function detachBrowser(id: string) {
  browsers.delete(id);
}

export function refresh(id: string) {
  browsers.get(id)?.reload();
}

/** Who owns `path`: the names of its user and group. */
export async function ownerOf(id: string, path: string): Promise<{ owner: string; group: string }> {
  const [owner = "", group = ""] = (await run(id, `stat -c '%U:%G' -- ${shellQuote(path)}`, "读取所有者失败")).trim().split(":");
  return { owner, group };
}

/** Changes owner and group with `chown` (SFTP can only set ids). */
export async function changeOwner(id: string, path: string, owner: string, group: string) {
  await run(id, `chown ${shellQuote(`${owner}:${group}`)} -- ${shellQuote(path)}`, "修改所有者失败");
  refresh(id);
}

/** Packs `path` into `name.tar.gz` beside it. */
export async function compress(id: string, path: string) {
  const name = nameOf(path);
  await run(id, `cd ${shellQuote(parentOf(path))} && tar -czf ${shellQuote(`${name}.tar.gz`)} -- ${shellQuote(name)}`, "压缩失败");
  refresh(id);
}

// --------------------------------------------- following the terminal

/**
 * The folder the session's shell is in: the newest shell process of this
 * SSH connection (same `SSH_CONNECTION`), started before this command.
 */
const SHELL_CWD = [
  "for d in /proc/[0-9]*; do",
  '  p=${d#/proc/}; [ "$p" -lt "$$" ] || continue',
  '  case "$(readlink "$d/exe" 2>/dev/null)" in */bash|*/zsh|*/sh|*/dash|*/fish|*/ksh) ;; *) continue ;; esac',
  `  tr '\\000' '\\n' < "$d/environ" 2>/dev/null | grep -qxF "SSH_CONNECTION=$SSH_CONNECTION" && readlink "$d/cwd"`,
  "done | tail -n 1",
].join("\n");

/** Shows the folder the terminal is in, when it is another one. */
export async function followTerminal(id: string) {
  const out = await execOn(id, SHELL_CWD).catch(() => null);
  const dir = out?.stdout.trim();
  if (dir?.startsWith("/") && dir !== folderOf(id)) showFolder(id, dir);
}
