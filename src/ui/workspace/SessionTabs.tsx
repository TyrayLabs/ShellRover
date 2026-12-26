// The row over the terminal: a tab per session (and the process tab), then
// the transfers and what can be done with the session in front.
import { type JSX, Scroll, Text, View } from "nsh";
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenu,
  Icon,
  Tabs,
  TabsList,
  TabsTrigger,
} from "tyray-nsh-ui";
import { go, page } from "../../store/app";
import { openDialog } from "../../store/dialogs";
import { closeProcesses, processesTab } from "../../store/processes";
import {
  activeSession,
  canReopenTab,
  closeOtherSessions,
  closeSession,
  closeSessionsRightOf,
  disconnectSession,
  duplicateSession,
  type LiveSession,
  moveSession,
  reconnect,
  reopenClosedTab,
  sessionById,
  sessions,
  showSession,
  splitWith,
  statusOf,
} from "../../store/sessions";
import { toggleSplit } from "../../store/terminal";
import { sessionTab } from "../../store/workspace";
import { IconButton, StatusDot } from "../parts";
import { TransfersButton } from "./Transfers";

const PROCESSES = "processes";

/** What can be done with session `id`: its tab's menu, and the row's "…". */
function SessionMenuItems(props: { id: string }) {
  const { id } = props;
  const index = sessions().findIndex((s) => s.id === id);
  const alone = sessions().length < 2;
  const inFront = activeSession()?.id === id;
  return (
    <>
      <ContextMenuItem onSelect={() => duplicateSession(id)}>
        <Icon name="copy" />
        复制会话
      </ContextMenuItem>
      <ContextMenuItem disabled={alone} onSelect={() => toggleSplit(inFront ? undefined : id)}>
        <Icon name="panel-left" />
        {inFront && splitWith() ? "取消分屏" : "左右分屏"}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => openDialog({ kind: "renameTab", sessionId: id })}>
        <Icon name="pencil" />
        重命名标签
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => openDialog({ kind: "log", sessionId: id })}>
        <Icon name="file-text" />
        连接日志
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => reconnect(id)}>
        <Icon name="refresh-cw" />
        重新连接
      </ContextMenuItem>
      <ContextMenuItem disabled={sessionById(id)?.phase !== "connected"} onSelect={() => disconnectSession(id)}>
        <Icon name="unplug" />
        断开
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => closeSession(id)}>
        <Icon name="x" />
        关闭标签
      </ContextMenuItem>
      <ContextMenuItem disabled={alone} onSelect={() => closeOtherSessions(id)}>
        关闭其他标签
      </ContextMenuItem>
      <ContextMenuItem disabled={index === sessions().length - 1} onSelect={() => closeSessionsRightOf(id)}>
        关闭右侧标签
      </ContextMenuItem>
      <ContextMenuItem disabled={!canReopenTab()} onSelect={reopenClosedTab}>
        重新打开已关闭的标签
      </ContextMenuItem>
    </>
  );
}

/** One tab with its close button. */
function TabShell(props: { value: string; label: string; mark: JSX.Element; onClose: () => void }) {
  return (
    <View class="group flex-row items-center">
      <TabsTrigger
        value={props.value}
        iconStart={props.mark}
        class="min-h-6.5 max-w-52 flex-none pr-7 pl-2"
      >
        <Text class="min-w-0 shrink truncate">{props.label}</Text>
      </TabsTrigger>
      <Button
        variant="ghost"
        size="icon-xs"
        focusable={false}
        accessibilityLabel={`关闭 ${props.label}`}
        class="absolute right-1 size-5 opacity-50 group-hover:opacity-100"
        onPress={props.onClose}
      >
        <Icon name="x" />
      </Button>
    </View>
  );
}

type TabDrag = { tab: string };
const draggedTab = (value: unknown) => (value as TabDrag | null)?.tab;

function SessionTab(props: { s: LiveSession }) {
  const id = props.s.id;
  /** A tab dropped on another takes its place: before it from the right, after it from the left. */
  const drop = (dragged: string) => {
    const ids = sessions().map((s) => s.id);
    const [from, to] = [ids.indexOf(dragged), ids.indexOf(id)];
    moveSession(dragged, from < to ? (ids[to + 1] ?? null) : id);
  };
  return (
    <ContextMenu
      popupClass="w-52"
      trigger={
        <View
          testID={`tab:${props.s.label}`}
          dragValue={{ tab: id } satisfies TabDrag}
          canDrop={(v) => !!draggedTab(v) && draggedTab(v) !== id}
          onDrop={(e) => drop(draggedTab(e.value)!)}
          onAuxClick={(e) => e.button === "middle" && closeSession(id)}
          class="rounded-md data-dragging:opacity-50 data-drag-over:bg-accent"
        >
          <TabShell value={id} label={props.s.label} mark={<StatusDot status={statusOf(props.s)} />} onClose={() => closeSession(id)} />
        </View>
      }
    >
      <SessionMenuItems id={id} />
    </ContextMenu>
  );
}

export function SessionTabs() {
  const processesOf = () => {
    const id = processesTab();
    return id ? sessionById(id) : undefined;
  };
  const select = (value: string) => {
    if (value === PROCESSES) return go("processes");
    showSession(value);
    go("workspace");
  };
  return (
    <View class="h-10 shrink-0 flex-row items-center gap-1 border-b border-border px-2">
      <Tabs class="min-w-0 flex-1" value={page() === "processes" ? PROCESSES : sessionTab()} onChange={({ value }) => select(value)}>
        <Scroll horizontal scrollbar={false} fadingEdgeLength={12}>
          <TabsList accessibilityLabel="打开的会话">
            <Each of={sessions()} key={(s) => s.id}>
              {(s) => (
                <>
                  <SessionTab s={s()} />
                  {/* The process tab sits after its session's. */}
                  <If when={processesTab() === s().id}>
                    <TabShell
                      value={PROCESSES}
                      label={`进程 · ${processesOf()?.label ?? ""}`}
                      mark={<Icon name="list" class="size-3.5" />}
                      onClose={closeProcesses}
                    />
                  </If>
                </>
              )}
            </Each>
          </TabsList>
        </Scroll>
      </Tabs>
      <IconButton icon="plus" label="打开另一台主机" onPress={() => go("hosts")} />
      <TransfersButton />
      <DropdownMenu
        align="end"
        popupClass="w-52"
        trigger={
          <Button variant="ghost" size="icon-sm" accessibilityLabel="会话操作">
            <Icon name="ellipsis" />
          </Button>
        }
      >
        <SessionMenuItems id={sessionTab()} />
      </DropdownMenu>
    </View>
  );
}
