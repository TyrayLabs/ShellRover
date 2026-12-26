// Where updating the app stands, and what is said about it.

export type NewVersion = {
  version: string;
  /** What changed, as the release says it. */
  notes: string;
  /** Where to get it by hand. */
  url: string;
  /** The app can replace itself (it is packaged, in a folder the user can write). */
  canInstall: boolean;
};

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; found: NewVersion }
  /** `percent`: `null` when the size is unknown. */
  | { kind: "downloading"; found: NewVersion; percent: number | null }
  | { kind: "installing"; found: NewVersion }
  /** `found`: the version that did not download or install; `null` when the check itself failed. */
  | { kind: "failed"; found: NewVersion | null; message: string };

/** The new version `state` is about, if any. */
export const foundIn = (state: UpdateState): NewVersion | null => ("found" in state ? state.found : null);

export const isBusy = (state: UpdateState) => state.kind === "checking" || state.kind === "downloading" || state.kind === "installing";

/** What the about page says under 在线更新. */
export function updateText(state: UpdateState): string {
  switch (state.kind) {
    case "idle":
      return "从 GitHub 获取新版本。";
    case "checking":
      return "正在检查…";
    case "latest":
      return "已经是最新版本。";
    case "available":
      return `有新版本 ${state.found.version}。`;
    case "downloading":
      return state.percent === null ? `正在下载 ${state.found.version}…` : `正在下载 ${state.found.version}，${state.percent}%`;
    case "installing":
      return `正在安装 ${state.found.version}，马上会重新启动…`;
    case "failed":
      return state.found ? `更新到 ${state.found.version} 失败：${state.message}` : `检查更新失败：${state.message}`;
  }
}

/** The release notes' lines without their Markdown marks. */
export function noteLines(notes: string): string[] {
  return notes
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^#+\s*/, "").replace(/^[-*]\s+/, "· ").replace(/\*\*|`/g, ""))
    .filter(Boolean);
}

/** What restarting for the update interrupts; "" for nothing. */
export function interruptedText(connected: number, copying: number): string {
  const parts = [connected ? `断开 ${connected} 个会话` : "", copying ? `中断 ${copying} 个传输` : ""].filter(Boolean);
  return parts.length ? `更新会重新启动应用，${parts.join("、")}。` : "";
}
