// What the bell, split and synchronized input do with the open sessions.
import { settings } from "./settings";
import { activeSession, sessions, setAttention, splitWith, syncGroup } from "./sessions";
import { sessionTab } from "./workspace";

/** A bell in a tab not in front marks it, when the settings ask for it. */
export function onBell(sessionId: string) {
  if (sessionTab() !== sessionId && settings().appearance.bellInBackgroundTabs && settings().terminal.bell !== "none") {
    setAttention(sessionId, true);
  }
}

/** Shows the session beside the one in front (or stops the split): the next connected tab. */
export function toggleSplit(withId?: string) {
  if (splitWith() && !withId) {
    splitWith.set(null);
    return;
  }
  const front = activeSession();
  const other = withId ?? sessions().find((s) => s.id !== front?.id && !s.filesOnly)?.id;
  if (front && other && other !== front.id) splitWith.set(other);
}

/** Adds session `id` to those typing goes to, or takes it out (at least two, else off). */
export function setSynced(id: string, on: boolean) {
  const others = (syncGroup() ?? []).filter((x) => x !== id);
  const next = on ? [...others, id] : others;
  syncGroup.set(next.length > 1 ? next : null);
}

/** Starts typing into the sessions side by side (or all the tabs) at once. */
export function startSync() {
  const front = activeSession();
  if (!front) return;
  const partner = splitWith();
  const group = partner ? [front.id, partner] : sessions().filter((s) => !s.filesOnly && s.phase === "connected").map((s) => s.id);
  syncGroup.set(group.length > 1 ? group : null);
}
