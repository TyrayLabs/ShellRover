// Each process's CPU use now, as top shows it: the CPU time it used between
// two readings of /proc, over the time between them (100 = one core busy).
// `ps` gives each process's average since it started instead.

/**
 * The shell lines that print, under `@clk`, the clock ticks per second and
 * the page size, under `@up` the server's uptime, and under `@stat` one
 * line per process: `pid ticks rss-pages name` (its user and system time
 * in ticks, its resident pages, its name, which may hold spaces).
 */
export const PROC_STAT_SCRIPT = [
  "echo @clk; getconf CLK_TCK 2>/dev/null || echo 100; getconf PAGESIZE 2>/dev/null || echo 4096",
  "echo @up; cut -d' ' -f1 /proc/uptime",
  // The name sits in parentheses and may hold ") ": the fields start after the last one.
  `echo @stat; cat /proc/[0-9]*/stat 2>/dev/null | awk '{ n = split($0, a, "[)] "); rest = a[n]; o = index($0, "("); name = substr($0, o + 1, length($0) - length(rest) - o - 2); split(rest, f, " "); print $1, f[12] + f[13], f[22], name }'`,
].join("\n");

export type ProcTicks = { pid: string; ticks: number; rssPages: number; name: string };

/** The `@stat` lines read. */
export function parseStat(lines: string[]): ProcTicks[] {
  return lines.flatMap((line) => {
    const m = /^(\d+) (\d+) (\d+) (.*)$/.exec(line.trim());
    return m ? [{ pid: m[1], ticks: Number(m[2]), rssPages: Number(m[3]), name: m[4] }] : [];
  });
}

/** The `@clk` lines: ticks per second and bytes per page. */
export function parseClock(lines: string[] | undefined): { hz: number; pageBytes: number } {
  const hz = Number(lines?.[0]);
  const pageBytes = Number(lines?.[1]);
  return { hz: hz > 0 ? hz : 100, pageBytes: pageBytes > 0 ? pageBytes : 4096 };
}

/** One reading: the server's uptime (seconds) and each process's ticks. */
export type CpuReading = { uptime: number; ticks: Map<string, number> };

export function reading(uptime: number, rows: ProcTicks[]): CpuReading {
  return { uptime, ticks: new Map(rows.map((r) => [r.pid, r.ticks])) };
}

/** A reading older than this is no "now": its use since would be an average again. */
export const MAX_GAP_SECONDS = 15;

/**
 * Each process's CPU use between `prev` and `cur`, in percent of one core.
 * None before a first reading, with no time between or too long a time
 * (the page was closed a while); a process new since `prev` (or a PID
 * reused, its ticks fewer) is left out.
 */
export function cpuSince(prev: CpuReading | undefined, cur: CpuReading, hz: number): Map<string, number> {
  const out = new Map<string, number>();
  const seconds = prev ? cur.uptime - prev.uptime : 0;
  if (!prev || seconds <= 0 || seconds > MAX_GAP_SECONDS) return out;
  for (const [pid, ticks] of cur.ticks) {
    const before = prev.ticks.get(pid);
    if (before === undefined || ticks < before) continue;
    out.set(pid, ((ticks - before) / hz / seconds) * 100);
  }
  return out;
}
