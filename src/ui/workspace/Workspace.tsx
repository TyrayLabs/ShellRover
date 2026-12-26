// The open sessions: the server's state beside the terminals, the files and
// snippets under them, and the process tab in their place while it shows.
import { computed, Text, View, windowSize } from "nsh";
import { Button, Icon, ResizablePanel, ResizablePanelGroup } from "tyray-nsh-ui";
import { page } from "../../store/app";
import { monitors } from "../../store/monitor";
import { processesTab } from "../../store/processes";
import { activeSession, type LiveSession, sessionById, statusOf, statusTextOf } from "../../store/sessions";
import { settings } from "../../store/settings";
import { BOTTOM_MIN_HEIGHT, bottomHeight, bottomTab, type BottomTab, compactLayout, panelShown, showPanel } from "../../store/workspace";
import { StatusDot } from "../parts";
import { BottomPanel } from "./BottomPanel";
import { MonitorColumn, monitorHidden } from "./Monitor";
import { Processes } from "./Processes";
import { SessionNotice } from "./SessionNotice";
import { SessionTabs } from "./SessionTabs";
import { Terminals } from "./Terminals";

/** The terminal keeps at least this height above the panel. */
const TERMINAL_MIN_HEIGHT = 120;

function PanelButton(props: { tab: BottomTab; icon: "folder" | "code"; label: string }) {
  const on = () => panelShown() && bottomTab() === props.tab;
  return (
    <Button
      variant={on() ? "secondary" : "ghost"}
      size="xs"
      accessibilityState={{ pressed: on() }}
      iconStart={<Icon name={props.icon} />}
      onPress={() => {
        showPanel(!on());
        bottomTab.set(props.tab);
      }}
    >
      {props.label}
    </Button>
  );
}

/** The line at the window's bottom: the connection's facts, and what opens under the terminal. */
function StatusBar(props: { s: LiveSession }) {
  const s = () => props.s;
  const usage = () => {
    const state = monitors()[s().id];
    if (!compactLayout() || state?.kind !== "ready") return "";
    const [cpu, mem] = state.data.bars;
    return `CPU ${cpu.w}% · 内存 ${mem.w}%`;
  };
  const facts = () =>
    [
      s().latencyMs === null ? "" : `${s().latencyMs} ms`,
      s().algorithm ?? "",
      settings().terminal.encoding,
      s().filesOnly ? "只有文件" : `${s().cols} × ${s().rows}`,
      usage(),
    ].filter(Boolean);
  return (
    <View class="h-8 shrink-0 flex-row items-center gap-3 border-t border-border px-3">
      <View class="flex-row items-center gap-1.5">
        <StatusDot status={statusOf(s())} />
        <Text class="text-xs text-foreground">{statusTextOf(s())}</Text>
      </View>
      <Text class="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">{facts().join("  ·  ")}</Text>
      <PanelButton tab="files" icon="folder" label="文件" />
      <PanelButton tab="snippets" icon="code" label="命令片段" />
    </View>
  );
}

export function Workspace() {
  const front = activeSession;
  /** What the notice over the terminal is about: made again only when one of these changes, not with each latency reading. */
  const noticed = computed(() => front(), {
    equals: (a, b) =>
      a === b || (!!a && !!b && (["id", "label", "phase", "failure", "reconnect"] as const).every((key) => a[key] === b[key])),
  });
  const processesOf = () => {
    const id = processesTab();
    return page() === "processes" && id ? sessionById(id) : undefined;
  };
  return (
    <View class="min-h-0 flex-1 flex-row">
      <If when={!compactLayout() && front() && !monitorHidden(front()!)}>
        <Each of={[front()!]} key={(s) => s.id}>
          {(s) => <MonitorColumn s={s()} />}
        </Each>
      </If>
      <View class="min-w-0 flex-1">
        <SessionTabs />
        <If when={processesOf()}>
          <Each of={processesOf() ? [processesOf()!] : []} key={(s) => s.id}>
            {(s) => <Processes s={s()} />}
          </Each>
        </If>
        {/* Hidden, never made again: each terminal keeps its screen. */}
        <View class="min-h-0 flex-1" style={{ display: processesOf() ? "none" : "flex", flexDirection: "column" }}>
          <ResizablePanelGroup orientation="vertical" class="min-h-0 flex-1" handleAccessibilityLabel="终端和下方面板的高度">
            <ResizablePanel minSize={TERMINAL_MIN_HEIGHT}>
              <Each of={noticed() ? [noticed()!] : []}>{(s) => <SessionNotice s={s()} />}</Each>
              <View accessibilityLabel="终端区域" class={`min-h-0 flex-1 ${front()?.phase === "connected" || front()?.phase === "connecting" ? "" : "opacity-60"}`}>
                <Terminals />
              </View>
            </ResizablePanel>
            <ResizablePanel
              size={bottomHeight()}
              minSize={BOTTOM_MIN_HEIGHT}
              maxSize={Math.round(windowSize().height * 0.7)}
              visible={panelShown()}
              onResize={({ size }) => bottomHeight.set(size)}
            >
              <If when={front()}>
                <BottomPanel s={front()!} />
              </If>
            </ResizablePanel>
          </ResizablePanelGroup>
          <If when={front()}>{(s) => <StatusBar s={s()} />}</If>
        </View>
      </View>
    </View>
  );
}
