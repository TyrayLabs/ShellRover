// The saved command snippets, kept in `snippets.json`.
import { signal } from "nsh";
import { newId } from "../model/id";
import type { Snippet } from "../model/snippet";
import { loadJson, saveSoon } from "../services/persist";

const FILE = "snippets.json";
const FILE_VERSION = 1;

type SnippetsFile = { version: number; snippets: Snippet[] };

export const snippets = signal<Snippet[]>([]);


export async function loadSnippets() {
  const file = await loadJson<SnippetsFile>(FILE, { version: FILE_VERSION, snippets: [] });
  snippets.set(Array.isArray(file.snippets) ? file.snippets : []);
}

function save() {
  saveSoon(FILE, { version: FILE_VERSION, snippets: snippets() } satisfies SnippetsFile);
}

export function addSnippet(name: string, command: string): Snippet {
  const snippet = { id: newId("snip"), name: name.trim(), command };
  snippets.set([...snippets(), snippet]);
  save();
  return snippet;
}

export function updateSnippet(id: string, name: string, command: string) {
  snippets.set(snippets().map((s) => (s.id === id ? { ...s, name: name.trim(), command } : s)));
  save();
}

export function removeSnippet(id: string) {
  snippets.set(snippets().filter((s) => s.id !== id));
  save();
}
