// The workspace's state: the open session tab and the bottom panel.
import { computed, signal, windowSize } from "nsh";

export type BottomTab = "files" | "snippets";

/** The tab in front: a session's id ("" when none is open). */
export const sessionTab = signal("");
export const bottomTab = signal<BottomTab>("files");
export const followTerminalDir = signal(true);
export const bottomOpen = signal(true);

/** The bottom panel's height, dragged with the splitter (360 by default). */
export const BOTTOM_DEFAULT_HEIGHT = 360;
export const BOTTOM_MIN_HEIGHT = 160;
export const bottomHeight = signal(BOTTOM_DEFAULT_HEIGHT);

/** Below this window width the workspace is compact: no server state column, the bottom panel folded (32). */
export const COMPACT_BELOW = 1024;

/** The compact window's bottom panel was opened from its bar of links (it starts as the bar). */
export const compactPanelOpen = signal(false);

/** Whether the workspace is laid out compact now: the window is narrower than `COMPACT_BELOW`. */
export const compactLayout = computed(() => windowSize().width < COMPACT_BELOW);

const isCompact = () => compactLayout();

/** Whether the bottom panel shows its body: the wide window's and the compact one's are each their own. */
export function panelShown(): boolean {
  return isCompact() ? compactPanelOpen() : bottomOpen();
}

export function showPanel(on: boolean) {
  if (isCompact()) compactPanelOpen.set(on);
  else bottomOpen.set(on);
}
