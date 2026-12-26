// What the stores read from the server, as the pages show it: its state and
// its processes.

/** The server's state, as the monitor column shows it. */
export type Monitor = {
  name: string;
  ip: string;
  uptime: string;
  load: string;
  bars: { label: string; text: string; w: number; high: boolean }[];
  procs: { name: string; mem: string; cpu: string }[];
  /** The top by CPU (the card's other order); by sorting `procs` when absent. */
  procsByCpu?: { name: string; mem: string; cpu: string }[];
  up: string;
  down: string;
  iface: string;
  latency: string;
  spark: number[];
  disks: { path: string; text: string; w: number; high: boolean }[];
};

/** A process of the server. */
export type Proc = {
  pid: string;
  user: string;
  mem: string;
  /** The memory in KiB, for sorting (read from `mem` when absent). */
  memKib?: number;
  cpu: string;
  name: string;
  cmd: string;
  loc: string;
  cwd: string;
  started: string;
  env: [string, string][];
};
