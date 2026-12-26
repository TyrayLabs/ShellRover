// Files dragged onto a terminal: its shell gets their paths, quoted as it
// needs them.

/** The remote paths a drag from the file panel carries (the library's `FileBrowser` drags its entries); `null` for any other drag. */
export function draggedPaths(value: unknown): string[] | null {
  const entries = (value as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const paths = entries.map((e) => (e as { path?: unknown } | null)?.path);
  return paths.every((p): p is string => typeof p === "string") ? paths : null;
}

/** Remote paths as typed into a shell: each quoted only when it needs it. */
export function shellWords(paths: readonly string[]): string {
  return paths.map((p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)).join(" ");
}

/** A dropped `file:` URL as a Windows path. */
export function localPathOf(uri: string): string {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ""));
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1).replace(/\//g, "\\") : path;
}
