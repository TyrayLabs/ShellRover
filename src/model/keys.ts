// Which private keys the app has: the ones imported on the keys page and
// the ones its saved hosts sign in with. Nothing else on the disk counts.
import type { Host } from "./host";

/** Windows paths name the same file whatever their case. */
export const sameKeyPath = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const keyFileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** The saved hosts that sign in with the key at `path`. */
export function hostsUsingKey(path: string, hosts: Host[]): Host[] {
  return hosts.filter((h) => h.auth.kind === "key" && sameKeyPath(h.auth.keyPath, path));
}

/** The app's keys, each once, by file name: the imported ones and the hosts' ones. */
export function appKeyPaths(imported: string[], hosts: Host[]): string[] {
  const all: string[] = [];
  const add = (path: string) => {
    if (path.trim() && !all.some((p) => sameKeyPath(p, path))) all.push(path.trim());
  };
  imported.forEach(add);
  hosts.forEach((h) => h.auth.kind === "key" && add(h.auth.keyPath));
  const byName = (p: string) => keyFileName(p).toLowerCase();
  return all.sort((a, b) => (byName(a) < byName(b) ? -1 : byName(a) > byName(b) ? 1 : 0));
}
