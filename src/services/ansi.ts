// Lines the app writes into a terminal itself (the connection's progress),
// colored as the design's terminals show them.

const CSI = "\x1b[";
const RESET = `${CSI}0m`;

/**
 * Takes the terminal back from a program that ended without cleaning up
 * (vim, htop): leaves its full screen, bracketed paste and mouse modes, shows
 * the cursor, resets colors. With the mouse still the program's, each click
 * after a reconnect would type garbage into the new shell.
 */
export const RESTORE = `${CSI}?1049l${CSI}?2004l${CSI}?1000;1002;1003;1005;1006;1015l${CSI}?25h${RESET}`;

const COLORS = { red: 31, green: 32, yellow: 33, cyan: 36, gray: 90 } as const;

export function colored(text: string, color: keyof typeof COLORS): string {
  return `${CSI}${COLORS[color]}m${text}${RESET}`;
}

export type LogLevel = "info" | "ok" | "warn" | "error";

/** A progress line: "✓ " in green when it went well, "! " in yellow for a warning, red for an error. */
export function logLine(level: LogLevel, text: string): string {
  switch (level) {
    case "ok":
      return `${colored("✓ ", "green")}${text}\r\n`;
    case "warn":
      return `${colored("! ", "yellow")}${colored(text, "yellow")}\r\n`;
    case "error":
      return `${colored(text, "red")}\r\n`;
    default:
      return `${colored(text, "gray")}\r\n`;
  }
}
