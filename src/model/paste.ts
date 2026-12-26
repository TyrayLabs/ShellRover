// Pasting several lines into a terminal: the lines it holds, and the ones
// that would do something that cannot be undone.

const BRACKET_START = "\x1b[200~";
const BRACKET_END = "\x1b[201~";

/** The text of a paste, without the bracketed-paste markers a terminal adds. */
export function pastedText(data: string): string {
  return data.split(BRACKET_START).join("").split(BRACKET_END).join("");
}

/** The lines `text` would run, without the empty one after a final newline. */
export function pastedLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Whether what came from the terminal is a paste of more than one line (typing sends one key at a time). */
export function isMultilinePaste(data: string): boolean {
  return data.length > 1 && pastedLines(pastedText(data)).length > 1;
}

const RISKY: { test: RegExp; why: string }[] = [
  { test: /\brm\s+(-\w*[rf]\w*\s+)+/, why: "会删除文件" },
  { test: /\b(mkfs(\.\w+)?|wipefs)\b/, why: "会格式化磁盘" },
  { test: /\bdd\b.*\bof=/, why: "会直接写入磁盘" },
  { test: />\s*\/dev\/(sd|nvme|vd|xvd|hd)/, why: "会直接写入磁盘" },
  { test: /\b(shutdown|reboot|poweroff|halt)\b/, why: "会关闭或重启服务器" },
  { test: /\bchmod\s+(-R\s+)?777\s+\//, why: "会放开整个目录的权限" },
  { test: /:\(\)\s*\{\s*:\|:&\s*\};:/, why: "会耗尽服务器资源" },
  { test: /\b(drop\s+(database|table)|truncate\s+table)\b/i, why: "会删除数据库数据" },
];

/** Why `line` is risky to run, or `null` when it is not. */
export function riskOf(line: string): string | null {
  return RISKY.find((r) => r.test.test(line))?.why ?? null;
}
