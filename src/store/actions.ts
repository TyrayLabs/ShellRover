// What the app's buttons, menus and shortcuts do with hosts and sessions,
// in one place, so every entry point behaves the same.
import { go } from "./app";
import { connectHost, quickConnect, sendToActive } from "./sessions";
import { bottomTab, showPanel } from "./workspace";
import type { Host } from "../model/host";

/** Connects to `host` and shows its tab. */
export function openHost(host: Host, options: { newTab?: boolean; filesOnly?: boolean } = {}) {
  if (options.filesOnly) openFiles();
  // The page first shows once the session exists (`connectHost` reads the password before it makes one).
  void connectHost(host, options).then(() => go("workspace"));
}

/** Connects to `user@host:port` as typed; false when it cannot be read. */
export function openQuickConnection(text: string): boolean {
  if (!quickConnect(text)) return false;
  go("workspace");
  return true;
}

/** Shows the remote files under the terminal. */
export function openFiles() {
  bottomTab.set("files");
  showPanel(true);
}

/** Sends a snippet's command to the terminal in front and runs it. */
export function runSnippet(command: string) {
  sendToActive(`${command}\r`);
}
