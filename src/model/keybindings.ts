// The app's keyboard shortcuts: the actions they run, their defaults (37 交互
// 规范 and 08 设置 › 快捷键), and converting between how people write a
// shortcut ("Ctrl+Shift+T") and how the keymap does ("ctrl+shift+t").

export type ActionId =
  | "palette"
  | "newHost"
  | "quickConnect"
  | "settings"
  | "closeTab"
  | "nextTab"
  | "prevTab"
  | "split"
  | "toggleBottom"
  | "duplicateTab"
  | "reopenTab";

export type Keybindings = Record<ActionId, string>;

export const ACTION_GROUPS: { name: string; actions: { id: ActionId; label: string }[] }[] = [
  {
    name: "通用",
    actions: [
      { id: "palette", label: "命令面板" },
      { id: "newHost", label: "新建主机" },
      { id: "quickConnect", label: "快速连接" },
      { id: "settings", label: "打开设置" },
    ],
  },
  {
    name: "标签与分屏",
    actions: [
      { id: "closeTab", label: "关闭标签" },
      { id: "nextTab", label: "下一个标签" },
      { id: "prevTab", label: "上一个标签" },
      { id: "duplicateTab", label: "复制会话" },
      { id: "reopenTab", label: "重新打开已关闭的标签" },
      { id: "split", label: "左右分屏" },
      { id: "toggleBottom", label: "显示或隐藏下方面板" },
    ],
  },
];

export const ACTION_LABELS = Object.fromEntries(ACTION_GROUPS.flatMap((g) => g.actions.map((a) => [a.id, a.label]))) as Record<ActionId, string>;

export const DEFAULT_KEYBINDINGS: Keybindings = {
  palette: "Ctrl+K",
  newHost: "Ctrl+N",
  quickConnect: "Ctrl+Shift+T",
  settings: "Ctrl+,",
  closeTab: "Ctrl+W",
  nextTab: "Ctrl+Tab",
  prevTab: "Ctrl+Shift+Tab",
  split: "Ctrl+Shift+D",
  toggleBottom: "Ctrl+J",
  duplicateTab: "Ctrl+Shift+N",
  reopenTab: "",
};

const KEY_NAMES: Record<string, string> = { "=": "plus", "-": "minus", " ": "space" };

/** `Ctrl+Shift+T` as the keymap writes it (`ctrl+shift+t`); `null` for none. */
export function toKeystroke(label: string): string | null {
  if (!label) return null;
  const parts = label.split("+");
  // "Ctrl++" splits into an empty last part: the key is "+".
  const key = parts.pop() || "+";
  const mods = parts.filter(Boolean).map((m) => ({ ctrl: "ctrl", alt: "alt", shift: "shift", win: "win" })[m.toLowerCase()] ?? m.toLowerCase());
  const name = KEY_NAMES[key] ?? (key === "+" ? "plus" : key.toLowerCase());
  return [...mods, name].join("+");
}

/** Keys named otherwise by the keymap than on the keyboard ("plus" is `=`: its key, unshifted). */
const KEY_LABELS: Record<string, string> = { plus: "=", minus: "-", win: "Win", cmd: "Win", pageup: "PageUp", pagedown: "PageDown" };

/**
 * A keystroke as the keymap writes it (`ctrl+shift+t`), as people do ("Ctrl+Shift+T"). `null` for a key that
 * would be taken from typing: one without Ctrl, Alt or Win, but for the function keys.
 */
export function fromKeystroke(stroke: string): string | null {
  const parts = stroke.split("+").filter(Boolean);
  const free = parts.some((p) => ["ctrl", "alt", "win", "cmd"].includes(p)) || /^f\d{1,2}$/.test(parts[parts.length - 1] ?? "");
  if (!free) return null;
  return parts.map((p) => KEY_LABELS[p] ?? p[0].toUpperCase() + p.slice(1)).join("+");
}

/** The action other than `except` that already uses `shortcut`. */
export function actionUsing(bindings: Keybindings, shortcut: string, except: ActionId): ActionId | null {
  const id = (Object.keys(bindings) as ActionId[]).find((a) => a !== except && bindings[a] === shortcut);
  return id ?? null;
}
