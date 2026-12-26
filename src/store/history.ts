// The connection history (the rail's 连接记录): when each session connected
// or failed, kept in `history.json`, newest first.
import { signal } from "nsh";
import { newId } from "../model/id";
import { loadJson, saveSoon } from "../services/persist";

const FILE = "history.json";
const FILE_VERSION = 1;
/** How many entries are kept. */
const MAX_ENTRIES = 300;

export type HistoryOutcome = "connected" | "failed";

export type HistoryEntry = {
  id: string;
  /** The saved host; `null` for a quick connection. */
  hostId: string | null;
  label: string;
  target: string;
  at: number;
  outcome: HistoryOutcome;
  /** Why it failed. */
  message?: string;
};

type HistoryFile = { version: number; entries: HistoryEntry[] };

export const history = signal<HistoryEntry[]>([]);

export async function loadHistory() {
  const file = await loadJson<HistoryFile>(FILE, { version: FILE_VERSION, entries: [] });
  history.set(Array.isArray(file.entries) ? file.entries : []);
}

function save() {
  saveSoon(FILE, { version: FILE_VERSION, entries: history() } satisfies HistoryFile);
}

export function recordConnection(entry: Omit<HistoryEntry, "id" | "at">) {
  history.set([{ id: newId("hist"), at: Date.now(), ...entry }, ...history()].slice(0, MAX_ENTRIES));
  save();
}

export function clearHistory() {
  history.set([]);
  save();
}
