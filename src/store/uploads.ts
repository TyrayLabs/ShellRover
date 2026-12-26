// Uploading with what is there already in mind: files whose names are taken
// in the folder are asked about first.
import { signal } from "nsh";
import { Dialogs } from "shellrover-native";
import { parentOf } from "./files";
import { sessionHandle } from "./sessions";
import { download, downloadAs, formatBytes, upload } from "./transfers";
import { dayAndTime } from "../model/time";

export type UploadConflict = {
  name: string;
  /** The local file's path. */
  path: string;
  /** Size and time of the local file and of the one on the server. */
  local: string;
  remote: string;
  /** The local file changed after the one on the server. */
  newer: boolean;
};

export type ConflictMode = "overwrite" | "keep" | "skip";

/** An upload waiting for the user to say what to do with the names taken. */
export const pendingUpload = signal<{ sessionId: string; folder: string; locals: string[]; taken: string[]; conflicts: UploadConflict[] } | null>(null);

const localName = (path: string) => path.split(/[\\/]/).pop()!;

/** The name `name` gets when it is kept beside an existing one: "name (1).ext". */
export function keptName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 1; ; i++) {
    const candidate = `${stem} (${i})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Uploads local files to `folder`, asking first about those whose names are taken there. */
export async function uploadTo(sessionId: string, locals: string[], folder: string) {
  const native = sessionHandle(sessionId);
  if (!native || locals.length === 0) return;
  const existing = new Map((await native.listDir(folder)).map((e) => [e.name, e]));
  const conflicts: UploadConflict[] = [];
  for (const path of locals) {
    const remote = existing.get(localName(path));
    if (!remote) continue;
    const stat = await Dialogs.localStat(path).catch(() => null);
    const about = (size: number, mtime: number) => `${formatBytes(size)} · ${dayAndTime(mtime * 1000)}`;
    conflicts.push({
      name: remote.name,
      path,
      local: stat ? about(stat.size, stat.mtime) : "—",
      remote: about(remote.size, remote.mtime),
      newer: !!stat && stat.mtime > remote.mtime,
    });
  }
  if (conflicts.length === 0) return upload(sessionId, locals, folder);
  pendingUpload.set({ sessionId, folder, locals, taken: [...existing.keys()], conflicts });
}

/** What goes up, and under which name, once the user chose what to do with the names taken. */
export function resolveUpload(
  up: { locals: string[]; taken: string[]; conflicts: UploadConflict[] },
  mode: ConflictMode,
  onlyNewer: boolean,
): { path: string; name: string }[] {
  const taken = new Set(up.taken);
  const out: { path: string; name: string }[] = [];
  for (const path of up.locals) {
    const conflict = up.conflicts.find((c) => c.path === path);
    if (conflict && (mode === "skip" || (mode === "overwrite" && onlyNewer && !conflict.newer))) continue;
    const name = conflict && mode === "keep" ? keptName(localName(path), taken) : localName(path);
    taken.add(name);
    out.push({ path, name });
  }
  return out;
}

export function confirmUpload(mode: ConflictMode, onlyNewer: boolean) {
  const up = pendingUpload();
  pendingUpload.set(null);
  if (!up) return;
  const files = resolveUpload(up, mode, onlyNewer);
  void upload(up.sessionId, files.map((f) => f.path), up.folder, files.map((f) => f.name));
}

export const cancelUpload = () => pendingUpload.set(null);

/** Asks for local files and uploads them to `folder`. */
export async function pickAndUpload(sessionId: string, folder: string) {
  await uploadTo(sessionId, await Dialogs.pickFiles("选择要上传的文件"), folder);
}

/** "下载到…": one file or folder to a path the save dialog gives, several into a folder picked. */
export async function downloadTo(sessionId: string, paths: string[]) {
  if (paths.length === 1) {
    const name = paths[0].slice(parentOf(paths[0]).length).replace(/^\//, "");
    const path = await Dialogs.pickSavePath("下载到", name, Dialogs.downloadsDir());
    if (path) await downloadAs(sessionId, paths[0], path);
  } else if (paths.length > 1) {
    const dir = await Dialogs.pickFolder(`把 ${paths.length} 项下载到`);
    if (dir) await download(sessionId, paths, dir);
  }
}
