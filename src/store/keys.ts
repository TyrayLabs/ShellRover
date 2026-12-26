// The keys imported on the keys page, kept in `keys.json` (their paths only;
// the files stay where they are). With the keys the saved hosts sign in
// with, they are the app's keys (see model/keys).
import { computed, signal } from "nsh";
import { appKeyPaths, sameKeyPath } from "../model/keys";
import { loadJson, saveSoon } from "../services/persist";
import { hosts } from "./hosts";

const FILE = "keys.json";
const FILE_VERSION = 1;

type KeysFile = { version: number; imported: string[] };

export const importedKeys = signal<string[]>([]);

/** Every key the app has, by file name. */
export const appKeys = computed(() => appKeyPaths(importedKeys(), hosts()));

export async function loadKeys() {
  const file = await loadJson<KeysFile>(FILE, { version: FILE_VERSION, imported: [] });
  importedKeys.set(Array.isArray(file.imported) ? file.imported.filter((p) => typeof p === "string") : []);
}

function save() {
  saveSoon(FILE, { version: FILE_VERSION, imported: importedKeys() } satisfies KeysFile);
}

export function importKey(path: string) {
  if (importedKeys().some((p) => sameKeyPath(p, path))) return;
  importedKeys.set([...importedKeys(), path]);
  save();
}

/** Takes the key off the list; its file is left alone. */
export function forgetKey(path: string) {
  importedKeys.set(importedKeys().filter((p) => !sameKeyPath(p, path)));
  save();
}
