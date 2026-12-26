// Small pieces of UI state more than one page reads.
import { signal } from "nsh";
import { go } from "./app";

export type SettingsSection = "appearance" | "terminal" | "security" | "keys" | "data" | "about";

/** The settings page's section shown. */
export const settingsSection = signal<SettingsSection>("appearance");

export function openSettings(section: SettingsSection = settingsSection()) {
  settingsSection.set(section);
  go("settings");
}
