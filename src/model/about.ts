// What the about page says about this build, and what is copied from it.

export type BuildFacts = {
  /** `nsh.json`'s version. */
  version: string;
  /** Run from source (`nsh run`), not a packaged app. */
  development: boolean;
  /** When it was built, in seconds since 1970. */
  builtAt: number;
  /** The commit it was built from; empty when it was not built from a Git checkout. */
  commit: string;
  /** It was built with changes that are not in that commit. */
  modified: boolean;
  nsh: string;
  russh: string;
  /** The operating system, with its version. */
  system: string;
};

/** "2026-12-24" */
export function dayOf(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The line under the app's name. */
export const versionLine = (f: BuildFacts) => `版本 ${f.version} · ${f.development ? "开发版" : `${dayOf(f.builtAt)} 构建`}`;

/** The rows of 版本信息. */
export function factRows(f: BuildFacts): { label: string; value: string }[] {
  return [
    { label: "代码版本", value: f.commit ? `${f.commit}${f.modified ? "（含未提交的改动）" : ""}` : "未知" },
    { label: "界面框架", value: `nsh ${f.nsh}` },
    { label: "SSH 组件", value: `russh ${f.russh}` },
    { label: "操作系统", value: f.system },
  ];
}

/** What 复制版本信息 copies: for pasting into a report of a problem. */
export const factsText = (f: BuildFacts) => [`ShellRover ${versionLine(f)}`, ...factRows(f).map((r) => `${r.label}：${r.value}`)].join("\n");

/** The open source work the app is built on, each with its own page. */
export const OPEN_SOURCE = [
  { name: "nsh", use: "界面框架", license: "Apache-2.0", url: "https://github.com/longbridge/nsh" },
  { name: "tyray-nsh-ui", use: "界面组件", license: "MIT", url: "https://github.com/TyrayLabs/tyray-nsh-ui" },
  { name: "russh", use: "SSH 连接", license: "Apache-2.0", url: "https://github.com/warp-tech/russh" },
  { name: "russh-sftp", use: "文件传输", license: "Apache-2.0", url: "https://github.com/AspectUnk/russh-sftp" },
  { name: "JetBrains Mono", use: "终端字体", license: "OFL 1.1", url: "https://github.com/JetBrains/JetBrainsMono" },
  { name: "Lucide", use: "图标", license: "ISC", url: "https://github.com/lucide-icons/lucide" },
];
