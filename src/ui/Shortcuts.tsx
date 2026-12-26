// The app's keyboard shortcuts, bound from the settings (and bound again as
// they change).
import { cleanup, effect, keymap } from "nsh";
import { ACTION_GROUPS, toKeystroke, type ActionId } from "../model/keybindings";
import { page } from "../store/app";
import { openDialog, openNewHost } from "../store/dialogs";
import { activeSession, closeSession, cycleSession, duplicateSession, reopenClosedTab } from "../store/sessions";
import { settings } from "../store/settings";
import { toggleSplit } from "../store/terminal";
import { openSettings } from "../store/ui";
import { panelShown, showPanel } from "../store/workspace";

/** Does `run` with the session in front, while the sessions show. */
const onSession = (run: (id: string) => void) => () => {
  const s = activeSession();
  if (s && page() === "workspace") run(s.id);
};

/** What each action does when its shortcut is pressed. */
const HANDLERS: Record<ActionId, () => void> = {
  palette: () => openDialog({ kind: "palette" }),
  newHost: openNewHost,
  quickConnect: () => openDialog({ kind: "quickConnect" }),
  settings: () => openSettings(),
  closeTab: onSession(closeSession),
  nextTab: onSession(() => cycleSession(1)),
  prevTab: onSession(() => cycleSession(-1)),
  split: onSession(() => toggleSplit()),
  toggleBottom: onSession(() => showPanel(!panelShown())),
  duplicateTab: onSession(duplicateSession),
  reopenTab: reopenClosedTab,
};

export function Shortcuts() {
  effect(() => {
    const bindings = settings().keybindings;
    for (const action of ACTION_GROUPS.flatMap((g) => g.actions)) {
      const stroke = toKeystroke(bindings[action.id]);
      if (!stroke) continue;
      try {
        // Over the terminal too: the app's shortcuts come before the shell's keys.
        cleanup(keymap.bind(stroke, HANDLERS[action.id], { when: "always", overFocused: true }));
      } catch (e) {
        console.warn(`快捷键 ${bindings[action.id]} 无法绑定`, e);
      }
    }
  });
  return null;
}
