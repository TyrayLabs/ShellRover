// Everything the settings page changes, by its sections, with the defaults
// the design shows.
import { DEFAULT_KEYBINDINGS, type Keybindings } from "./keybindings";

export type ThemeChoice = "system" | "light" | "dark";
export type BellMode = "flash-tab" | "sound" | "none";
export type UnknownHostPolicy = "ask" | "accept";

export type Settings = {
  general: {
    launchAtLogin: boolean;
    restoreSessions: boolean;
    minimizeToTray: boolean;
    /** Looks for a newer version at start and once a day. */
    checkUpdates: boolean;
    language: string;
  };
  appearance: {
    theme: ThemeChoice;
    /** Buttons and selected marks take Windows' 强调色 (made readable on the theme) instead of the library's black and white. */
    windowsAccent: boolean;
    /** The terminal's, as its scheme and background are: changed here or in its menu. */
    fontSize: number;
    /** One of the library's `terminalSchemes`, `"theme"` following the app's theme. */
    terminalScheme: string;
    /** The picture behind the terminal: its path, empty for none. */
    terminalBackground: string;
    copyOnSelect: boolean;
    bellInBackgroundTabs: boolean;
  };
  terminal: {
    encoding: string;
    term: string;
    scrollback: number;
    bell: BellMode;
    altAsMeta: boolean;
    confirmMultilinePaste: boolean;
    scrollOnOutput: boolean;
    warnBeforeClosingBusyTab: boolean;
  };
  connection: {
    keepaliveSeconds: number;
    timeoutSeconds: number;
    autoReconnect: boolean;
    unknownHostPolicy: UnknownHostPolicy;
    blockChangedHostKey: boolean;
  };
  keybindings: Keybindings;
};

export type SettingsSectionKey = keyof Settings;

/** What the library's terminal zooms between. */
export const FONT_SIZE_MIN = 9;
export const FONT_SIZE_MAX = 28;

export const DEFAULT_SETTINGS: Settings = {
  general: { launchAtLogin: false, restoreSessions: true, minimizeToTray: true, checkUpdates: true, language: "zh-CN" },
  appearance: {
    theme: "system",
    windowsAccent: false,
    fontSize: 14,
    terminalScheme: "theme",
    terminalBackground: "",
    copyOnSelect: true,
    bellInBackgroundTabs: true,
  },
  terminal: {
    encoding: "UTF-8",
    term: "xterm-256color",
    scrollback: 10000,
    bell: "flash-tab",
    altAsMeta: false,
    confirmMultilinePaste: true,
    scrollOnOutput: true,
    warnBeforeClosingBusyTab: true,
  },
  connection: {
    keepaliveSeconds: 30,
    timeoutSeconds: 15,
    autoReconnect: true,
    unknownHostPolicy: "ask",
    blockChangedHostKey: true,
  },
  keybindings: DEFAULT_KEYBINDINGS,
};

/**
 * `saved` over the defaults, section by section and key by key, keeping only
 * the keys the defaults know and values of their type: a file from an older
 * or newer version still gives complete settings.
 */
export function mergeSettings(saved: unknown): Settings {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, Record<string, unknown>>;
  if (!isObject(saved)) return out as Settings;
  for (const [section, defaults] of Object.entries(out)) {
    const from = saved[section];
    if (!isObject(from)) continue;
    for (const key of Object.keys(defaults)) {
      if (typeof from[key] === typeof defaults[key]) defaults[key] = from[key];
    }
  }
  return out as Settings;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The choices of the settings page's selects. */
export const ENCODINGS = ["UTF-8", "GBK", "GB18030", "Big5", "ISO-8859-1"];
export const TERM_TYPES = ["xterm-256color", "xterm", "vt100", "linux"];
export const BELL_MODES: { id: BellMode; label: string }[] = [
  { id: "flash-tab", label: "闪烁标签" },
  { id: "sound", label: "播放提示音" },
  { id: "none", label: "不提醒" },
];
