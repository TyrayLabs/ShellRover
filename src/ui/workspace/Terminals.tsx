// The terminals of the open sessions, one per tab, all kept mounted so each
// keeps its screen and scrollback while another is in front. Split, the one
// in front and the one beside it show side by side, each under its name.
import { computed, effect, Text, untracked, View } from "nsh";
import { Terminal, type TerminalRef } from "tyray-nsh-ui";
import { draggedPaths, localPathOf, shellWords } from "../../model/remoteDrag";
import { DEFAULT_SETTINGS } from "../../model/settings";
import { page } from "../../store/app";
import { dialog } from "../../store/dialogs";
import {
  attachTerminal,
  closeSession,
  focusTerminal,
  type LiveSession,
  resizeSession,
  sendInput,
  sessions,
  showSession,
  splitWith,
  statusOf,
} from "../../store/sessions";
import { setTerminalBackground, settings, updateSettings } from "../../store/settings";
import { onBell } from "../../store/terminal";
import { sessionTab } from "../../store/workspace";
import { attempt, IconButton, StatusDot } from "../parts";

function SessionTerminal(props: { s: LiveSession }) {
  const id = props.s.id;
  let terminal: TerminalRef | undefined;
  const look = () => settings().appearance;
  const front = () => sessionTab() === id;
  const connected = computed(() => props.s.phase === "connected");
  const beside = () => splitWith() === id && !front();
  const split = () => !!splitWith() && (front() || beside());
  // Not in `ref`: the library gives that before the screen exists, and what is written then is lost.
  effect(() => untracked(() => attachTerminal(id, terminal!)));
  // Typing goes to the terminal in front as soon as it is there and connected, with nothing over it.
  effect(() => {
    if (front() && page() === "workspace" && !dialog() && connected()) focusTerminal(id);
  });
  return (
    <View
      onPress={() => showSession(id)}
      // Files dropped on the terminal type their paths, quoted: local ones
      // from the file manager, remote ones from the file panel.
      onFileDrop={(e) => {
        const paths = e.uris.filter((u) => u.startsWith("file:")).map((u) => `"${localPathOf(u)}"`);
        if (paths.length) sendInput(id, paths.join(" "));
      }}
      canDrop={(v) => draggedPaths(v) !== null}
      onDrop={(e) => sendInput(id, shellWords(draggedPaths(e.value) ?? []))}
      class={`min-w-0 flex-1 data-drag-over:inset-ring-2 data-drag-over:inset-ring-ring ${beside() ? "border-l border-border" : ""}`}
      style={{ display: front() || beside() ? "flex" : "none", flexDirection: "column" }}
    >
      <If when={split()}>
        <View class={`h-8 shrink-0 flex-row items-center gap-2 border-b border-border px-3 ${front() ? "bg-muted" : ""}`}>
          <StatusDot status={statusOf(props.s)} />
          <Text class="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{props.s.label}</Text>
          <IconButton
            size="icon-xs"
            icon="maximize"
            label="只看这个会话"
            onPress={() => {
              showSession(id);
              splitWith.set(null);
            }}
          />
          <IconButton size="icon-xs" icon="x" label={beside() ? "取消分屏" : "关闭会话"} onPress={() => (beside() ? splitWith.set(null) : closeSession(id))} />
        </View>
      </If>
      {/* Its menu, find, shortcuts and colors are the library's. No `connect`: the store owns the connection. */}
      <Terminal
        ref={(ref) => (terminal = ref)}
        name={`${props.s.label} 的终端`}
        bar={false}
        scrollback={settings().terminal.scrollback}
        scheme={look().terminalScheme}
        onSchemeChange={({ scheme }) => updateSettings("appearance", { terminalScheme: scheme })}
        fontSize={look().fontSize}
        defaultFontSize={DEFAULT_SETTINGS.appearance.fontSize}
        onFontSizeChange={({ fontSize }) => updateSettings("appearance", { fontSize })}
        background={look().terminalBackground}
        onBackgroundChange={({ background, file }) => attempt("没能保存背景图片", () => setTerminalBackground(background, file))}
        onData={({ data }) => sendInput(id, data)}
        onResize={({ cols, rows }) => resizeSession(id, cols, rows)}
        onBell={() => onBell(id)}
        class="flex-1"
      />
    </View>
  );
}

export function Terminals() {
  return (
    <View class="min-h-0 flex-1 flex-row">
      <Each of={sessions().filter((s) => !s.filesOnly)} key={(s) => s.id}>
        {(s) => <SessionTerminal s={s()} />}
      </Each>
    </View>
  );
}
