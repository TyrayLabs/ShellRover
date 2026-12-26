// Sorting the process list by a column, as its header is pressed.
import type { Proc } from "./view";

export type ProcSortKey = "pid" | "user" | "mem" | "cpu" | "name" | "loc";
export type ProcSort = { key: ProcSortKey; desc: boolean };

/** What the list starts sorted by: the most memory first. */
export const DEFAULT_PROC_SORT: ProcSort = { key: "mem", desc: true };

/** Numbers start from the largest (who uses the most), words from A. */
const NUMERIC: ProcSortKey[] = ["pid", "mem", "cpu"];

/** "1.5G", "196M", "512K", "0B" as KiB. */
export function sizeKib(text: string): number {
  const m = /^([\d.]+)\s*([KMGT]?)/i.exec(text.trim());
  if (!m) return 0;
  const power = { "": 0, K: 0, M: 1, G: 2, T: 3 }[m[2].toUpperCase() as "" | "K" | "M" | "G" | "T"];
  return m[2] === "" ? Number(m[1]) / 1024 : Number(m[1]) * 1024 ** power;
}

/** What `p` is compared by in column `key`: the numbers behind the texts shown, words in lower case. */
export function sortValue(p: Proc, key: ProcSortKey): number | string {
  switch (key) {
    case "pid":
      return Number(p.pid);
    case "mem":
      return p.memKib ?? sizeKib(p.mem);
    case "cpu": {
      // "—" until the second reading: below every measured process.
      const cpu = Number(p.cpu);
      return Number.isFinite(cpu) ? cpu : -1;
    }
    default:
      return p[key].toLowerCase();
  }
}

/** `list` sorted by `sort`; ties keep their order, then go by PID. */
export function sortProcs(list: Proc[], sort: ProcSort): Proc[] {
  const dir = sort.desc ? -1 : 1;
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const x = sortValue(a.p, sort.key);
      const y = sortValue(b.p, sort.key);
      if (x < y) return -dir;
      if (x > y) return dir;
      return a.i - b.i;
    })
    .map((e) => e.p);
}

/** Pressing column `key`'s header: the other way round on the same column, else that column from its natural end. */
export function nextSort(current: ProcSort, key: ProcSortKey): ProcSort {
  if (current.key === key) return { key, desc: !current.desc };
  return { key, desc: NUMERIC.includes(key) };
}
