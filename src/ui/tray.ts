// The app's icon in the system tray: closing the window only hides it, its
// sessions going on, and the icon brings it back or quits the app.
import { effect } from "nsh";
import { Application, Tray, Window } from "nsh/desktop";
import { settings } from "../store/settings";

/** Whether closing the window leaves the app in the tray. */
export const staysInTray = () => settings().general.minimizeToTray;

const showWindow = () => Window.get("main")?.focus();

/** The window's close button was pressed: hidden, not closed, so the terminals keep their screens. */
export function hideToTray() {
  if (staysInTray()) Window.get("main")?.hide();
}

/** Keeps the icon there while the setting is on. Called once, in the app's root. */
export function followTraySetting() {
  effect(() => {
    Tray.set(
      staysInTray()
        ? {
            tooltip: "ShellRover",
            onClick: showWindow,
            menu: [{ label: "打开 ShellRover", onSelect: showWindow }, { type: "separator" }, { role: "quit", label: "退出" }],
          }
        : null,
    );
  });
  // Started again while it runs (nsh.json `singleInstance`): the window there is comes back.
  Application.on("reopen", showWindow);
}
