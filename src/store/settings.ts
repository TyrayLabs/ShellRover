// The user's settings, kept in `settings.json` (the theme follows them: `ui/theme.ts`).
import { signal } from "nsh";
import { DEFAULT_SETTINGS, mergeSettings, type Settings, type SettingsSectionKey } from "../model/settings";
import { deletePicture, savePicture } from "../services/pictures";
import { loadJson, saveSoon } from "../services/persist";

const FILE = "settings.json";

export const settings = signal<Settings>(DEFAULT_SETTINGS);

export async function loadSettings() {
  settings.set(mergeSettings(await loadJson<unknown>(FILE, {})));
}

/** Changes some settings of one section and saves them. */
export function updateSettings<K extends SettingsSectionKey>(section: K, patch: Partial<Settings[K]>) {
  const current = settings();
  settings.set({ ...current, [section]: { ...current[section], ...patch } });
  saveSoon(FILE, settings());
}

/**
 * Puts a picture behind the terminals, or none (`""`). `file` is one just picked: the app keeps a copy of
 * its own, there after a restart whatever happens to the original. The copy it replaces is deleted.
 */
export async function setTerminalBackground(url: string, file?: File) {
  const before = settings().appearance.terminalBackground;
  const now = file ? await savePicture("terminal-background", url, file) : url;
  updateSettings("appearance", { terminalBackground: now });
  if (before && before !== now) await deletePicture(before);
}
