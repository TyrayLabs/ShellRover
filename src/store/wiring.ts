// What follows a session as it connects, runs commands, copies files and
// closes. Called once at start.
import { closeBrowser, followTerminal, openBrowser } from "./files";
import { forgetMonitor, startMonitor } from "./monitor";
import { closeProcesses, processesTab } from "./processes";
import { onSessions } from "./sessions";
import { onTransferEvent } from "./transfers";
import { followTerminalDir } from "./workspace";

/** How long after Enter the shell's folder is read (a `cd` takes a moment). */
const FOLLOW_DELAY_MS = 600;

export function wireSessions() {
  onSessions("ready", (id) => {
    openBrowser(id);
    startMonitor(id);
  });
  onSessions("closed", (id) => {
    closeBrowser(id);
    forgetMonitor(id);
    if (processesTab() === id) closeProcesses();
  });
  onSessions("transfer", onTransferEvent);
  // "跟随终端目录": after a command, the file panel shows the shell's folder.
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  onSessions("enter", (id) => {
    if (!followTerminalDir()) return;
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => void followTerminal(id), FOLLOW_DELAY_MS));
  });
}
