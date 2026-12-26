// The transfer queue (the toolbar's transfers button and its list, 06):
// uploads and downloads with their progress, speed and time left, cancelled
// or cleared by the user.
import { signal } from "nsh";
import { Dialogs, type SshEvent } from "shellrover-native";
import { newId } from "../model/id";
import { refresh } from "./files";
import { sessionHandle } from "./sessions";

export type TransferState = "running" | "done" | "cancelled" | "error";

export type TransferItem = {
  id: string;
  sessionId: string;
  direction: "upload" | "download";
  name: string;
  /** The remote folder (upload) or the local folder (download). */
  to: string;
  from: string;
  bytes: number;
  total: number;
  /** Bytes per second, smoothed. */
  speed: number;
  state: TransferState;
  error?: string;
  /** The last progress sample, for the speed. */
  sampledAt: number;
};

/** The newest first: what runs now shows without scrolling. */
export const transfers = signal<TransferItem[]>([]);

/** Whether the transfers list is open under its button. */
export const transfersOpen = signal(false);

/**
 * Whether the user closed the list while this batch (the transfers since the
 * queue was last idle) ran: it then stays closed for the rest of the batch.
 */
let closedThisBatch = false;

/** Closes the list; while transfers run, new ones of the batch leave it closed. */
export function closeTransfers() {
  transfersOpen.set(false);
  if (runningCount() > 0) closedThisBatch = true;
}

const patch = (id: string, change: Partial<TransferItem>) =>
  transfers.set(transfers().map((t) => (t.id === id ? { ...t, ...change } : t)));

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));

/** Starts uploading local files to the remote folder `dir`, as `names` (the same names by default). */
export async function upload(sessionId: string, localPaths: string[], dir: string, names?: string[]) {
  const native = sessionHandle(sessionId);
  if (!native) return;
  for (const [i, local] of localPaths.entries()) {
    const name = names?.[i] ?? fileName(local);
    const remote = dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
    const item = queueTransfer({ sessionId, direction: "upload", name, to: dir, from: folderOf(local) });
    await native.upload(item.id, local, remote).catch((e) => patch(item.id, { state: "error", error: String(e?.message ?? e) }));
  }
}

/** Starts downloading remote files into the local folder `dir` (the Downloads folder by default). */
export async function download(sessionId: string, remotePaths: string[], dir = Dialogs.downloadsDir()) {
  for (const remote of remotePaths) await downloadAs(sessionId, remote, `${dir}\\${fileName(remote)}`);
}

/** Downloads `remote` to the local file `localPath` (a path the save dialog gave: its folder and name). */
export async function downloadAs(sessionId: string, remote: string, localPath: string) {
  const native = sessionHandle(sessionId);
  if (!native) return;
  const at = localPath.lastIndexOf("\\");
  const dir = at < 0 ? Dialogs.downloadsDir() : localPath.slice(0, at);
  const name = at < 0 ? localPath : localPath.slice(at + 1);
  const item = queueTransfer({ sessionId, direction: "download", name, to: dir, from: folderOf(remote) });
  await native.download(item.id, remote, `${dir}\\${name}`).catch((e) => patch(item.id, { state: "error", error: String(e?.message ?? e) }));
}

/** Queues a transfer as running; the first of a batch opens the list (unless closed during the batch). */
export function queueTransfer(init: Pick<TransferItem, "sessionId" | "direction" | "name" | "to" | "from">): TransferItem {
  if (runningCount() === 0) closedThisBatch = false;
  const item: TransferItem = { id: newId("xfer"), bytes: 0, total: 0, speed: 0, state: "running", sampledAt: Date.now(), ...init };
  transfers.set([item, ...transfers()]);
  if (!closedThisBatch) transfersOpen.set(true);
  return item;
}

/** A `transfer` event of session `sessionId`'s copies. */
export function onTransferEvent(sessionId: string, event: SshEvent) {
  const item = transfers().find((t) => t.id === event.transferId);
  if (!item) return;
  const bytes = event.bytes ?? item.bytes;
  const total = event.total ?? item.total;
  switch (event.level) {
    case "progress": {
      const now = Date.now();
      const seconds = (now - item.sampledAt) / 1000;
      const rate = seconds > 0 ? (bytes - item.bytes) / seconds : item.speed;
      // Smoothed, so the speed does not jump at every sample.
      patch(item.id, { bytes, total, speed: item.speed ? item.speed * 0.7 + rate * 0.3 : rate, sampledAt: now });
      break;
    }
    case "done":
      patch(item.id, { bytes: total, total, state: "done" });
      if (item.direction === "upload") refresh(sessionId);
      break;
    case "cancelled":
      patch(item.id, { state: "cancelled" });
      break;
    default:
      patch(item.id, { state: "error", error: event.text ?? "传输失败" });
  }
}

export function cancelTransfer(id: string) {
  const item = transfers().find((t) => t.id === id);
  if (!item) return;
  if (item.state === "running") sessionHandle(item.sessionId)?.cancelTransfer(id);
  transfers.set(transfers().filter((t) => t.id !== id));
}

export function clearFinished() {
  transfers.set(transfers().filter((t) => t.state === "running"));
}

export const runningCount = () => transfers().filter((t) => t.state === "running").length;

/** "79.3 MB" */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}
