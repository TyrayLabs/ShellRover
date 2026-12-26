// The server's processes: the list, the chosen one's details and
// environment, and ending it.
import { cleanup, computed, Overlay, type Point, Scroll, signal, Text, untracked, View } from "nsh";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertTitle,
  Button,
  DataTable,
  type DataTableColumn,
  DropdownMenu,
  DropdownMenuItem,
  Icon,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  ResizablePanel,
  ResizablePanelGroup,
} from "tyray-nsh-ui";
import { DEFAULT_PROC_SORT, nextSort, type ProcSort, type ProcSortKey, sortProcs, sortValue } from "../../model/procSort";
import type { Proc } from "../../model/view";
import { killError, killProcess, loadDetail, loadProcesses, type ProcDetail, PROCESSES_EVERY_MS, processError, processList } from "../../store/processes";
import { type LiveSession } from "../../store/sessions";
import { CodeLine, CopyButton, Fact, IconButton, messageOf } from "../parts";

/** Narrower than this, the list has no room for where each program is. */
const LOCATION_FROM = 860;

const sort = signal<ProcSort>(DEFAULT_PROC_SORT);

function Details(props: { s: LiveSession; p: Proc }) {
  const pid = computed(() => props.p.pid);
  // Read once for each process chosen; only the latest read counts.
  const read = computed(async (): Promise<{ pid: string; detail?: ProcDetail; problem?: string }> => {
    const of = pid();
    try {
      return { pid: of, detail: await loadDetail(untracked(() => props.s.id), of) };
    } catch (e) {
      return { pid: of, problem: messageOf(e) };
    }
  });
  const now = () => (read()?.pid === pid() ? read() : undefined);
  const env = () => now()?.detail?.env ?? [];
  const envNote = () => {
    if (!now()) return "正在读取…";
    if (now()?.problem) return `读取失败：${now()?.problem}`;
    return now()?.detail?.env === null ? `这个进程不属于 ${props.s.user}，读取环境变量需要 sudo 权限。` : "没有环境变量。";
  };
  return (
    <View class="min-h-0 flex-1 flex-row">
      <Scroll class="min-w-0 flex-3" contentClass="gap-3 p-4">
        <Text role="header" class="text-sm font-semibold text-foreground">{`${props.p.name} · PID ${props.p.pid}`}</Text>
        <View class="gap-1">
          <Fact label="用户" value={props.p.user} />
          <Fact label="程序" value={props.p.loc} mono />
          <Fact label="工作目录" value={now()?.detail?.cwd ?? "…"} mono />
          <Fact label="启动于" value={props.p.started} />
        </View>
        <CodeLine action={<CopyButton iconOnly value={props.p.cmd} label="复制命令行" />}>{props.p.cmd}</CodeLine>
      </Scroll>
      <Scroll class="min-w-0 flex-2 border-l border-border" contentClass="gap-2 p-4">
        <Text role="header" class="text-sm font-medium text-muted-foreground">
          环境变量
        </Text>
        <If when={env().length > 0} else={<Text class="text-sm text-muted-foreground">{envNote()}</Text>}>
          <Each of={env()} key={([name]) => name}>
            {(pair) => (
              <View class="flex-row gap-3">
                <Text class="min-w-0 flex-2 truncate font-mono text-xs text-foreground">{pair()[0]}</Text>
                <Text class="select-text min-w-0 flex-3 font-mono text-xs text-muted-foreground">
                  {pair()[1]}
                </Text>
              </View>
            )}
          </Each>
        </If>
      </Scroll>
    </View>
  );
}

export function Processes(props: { s: LiveSession }) {
  const id = props.s.id;
  const reload = () => {
    if (props.s.phase === "connected") void loadProcesses(id);
  };
  untracked(reload);
  const timer = setInterval(reload, PROCESSES_EVERY_MS);
  cleanup(() => clearInterval(timer));

  const query = signal("");
  const all = () => processList()[id]?.procs ?? [];
  // In the order the table draws them, to know the chosen one's row.
  const shown = computed(() => {
    const q = query().trim().toLowerCase();
    return sortProcs(
      all().filter((p) => !q || [p.pid, p.user, p.name, p.cmd].some((field) => field.toLowerCase().includes(q))),
      sort(),
    );
  });
  const chosenPid = signal<string | null>(null);
  const chosen = computed(() => all().find((p) => p.pid === chosenPid()));
  // The process right-clicked, kept as it was then: a refresh that reorders the list does not change what ends.
  const target = signal<Proc | null>(null);
  const menuAt = signal<Point | null>(null);
  const confirming = signal(false);
  /** The row marked: the one the menu or the question is about, else the chosen one. */
  const row = () => {
    const marked = menuAt() || confirming() ? target()?.pid : chosenPid();
    return shown().findIndex((p) => p.pid === marked);
  };
  /** The list sorts the command line by the program's name. */
  const keyOf = (column: string) => (column === "cmd" ? "name" : column) as ProcSortKey;
  const width = signal(0);
  const column = (key: string, title: string, size: number, more: Partial<DataTableColumn<Proc>> = {}): DataTableColumn<Proc> => ({
    key,
    title,
    width: size,
    grow: 0,
    sortable: true,
    // By the numbers, not the texts shown: "9M" is less than "1.8G".
    sortValue: (p) => sortValue(p, keyOf(key)),
    ...more,
  });
  const columns = computed(() => [
    column("pid", "PID", 92),
    column("user", "用户", 96),
    column("mem", "内存", 84, { align: "end" }),
    column("cpu", "CPU %", 100, { align: "end" }),
    column("cmd", "命令行", 200, { grow: 1 }),
    column("loc", "程序位置", 240, { hidden: width() < LOCATION_FROM }),
  ]);
  const kill = (p: Proc, sudo = false) => void killProcess(id, p.pid, { owner: p.user, user: props.s.user }, sudo);
  const failed = () => (killError()?.sessionId === id ? killError() : null);
  return (
    <View class="min-h-0 flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View class="shrink-0 flex-row items-center gap-3 border-b border-border px-3 py-2">
        <InputGroup class="max-w-72 min-w-36 flex-1">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput accessibilityLabel="筛选进程" placeholder="按名称、PID 或用户筛选" value={query()} onChange={({ value }) => query.set(value)} />
        </InputGroup>
        <Text class={`min-w-0 flex-1 truncate text-sm ${processError()[id] ? "text-destructive" : "text-muted-foreground"}`}>
          {processError()[id] ?? `共 ${all().length} 个进程`}
        </Text>
      </View>
      <If when={failed()}>
        {(problem) => (
          <View class="shrink-0 px-3 pt-2">
            <Alert
              variant="destructive"
              icon={<Icon name="triangle-alert" />}
              action={
                <View class="flex-row gap-1">
                  <If when={problem().sudo}>
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => {
                        const p = all().find((x) => x.pid === problem().pid);
                        if (p) kill(p, true);
                      }}
                    >
                      用 sudo 结束
                    </Button>
                  </If>
                  <IconButton icon="x" label="关闭提示" onPress={() => killError.set(null)} />
                </View>
              }
            >
              <AlertTitle>{problem().message}</AlertTitle>
            </Alert>
          </View>
        )}
      </If>
      <ResizablePanelGroup orientation="vertical" class="min-h-0 flex-1" handleAccessibilityLabel="进程列表的高度">
        <ResizablePanel minSize={140} class="p-3">
          <DataTable
            accessibilityLabel="进程列表"
            class="min-h-0 flex-1"
            columns={columns()}
            data={shown()}
            rowKey={(p: Proc) => p.pid}
            sort={{ key: sort().key === "name" ? "cmd" : sort().key, direction: sort().desc ? "descending" : "ascending" }}
            selection={row() < 0 ? null : { row: row() }}
            classes={{ rowSelected: "bg-muted" }}
            // The column pressed, from its largest number or its first word; no column pressed is the same one again.
            onSortChange={({ sort: by }) => sort.set(nextSort(sort(), by ? keyOf(by.key) : sort().key))}
            onRowPress={({ data }) => chosenPid.set(data.pid)}
            onContextMenu={(e) => {
              const p = e.row == null ? undefined : shown()[e.row];
              if (!p) return;
              target.set(p);
              menuAt.set({ x: e.x, y: e.y });
            }}
          />
        </ResizablePanel>
        <ResizablePanel size={240} minSize={140} visible={!!chosen()}>
          <If when={chosen()}>{(p) => <Details s={props.s} p={p()} />}</If>
        </ResizablePanel>
      </ResizablePanelGroup>
      {/* The table says where it was right-clicked: the menu opens at a point there. */}
      <If when={menuAt()}>
        {(at) => (
          <Overlay style={{ left: at().x, top: at().y }}>
            <DropdownMenu open onOpenChange={(e) => !e.open && menuAt.set(null)} popupClass="w-40" trigger={<View class="size-px" />}>
              <DropdownMenuItem variant="destructive" disabled={props.s.phase !== "connected"} onSelect={() => confirming.set(true)}>
                <Icon name="circle-x" />
                结束进程
              </DropdownMenuItem>
            </DropdownMenu>
          </Overlay>
        )}
      </If>
      <AlertDialog open={confirming()} onOpenChange={(e) => confirming.set(e.open)}>
        <AlertDialogHeader>
          <AlertDialogTitle>{`结束 ${target()?.name ?? ""}（PID ${target()?.pid ?? ""}）？`}</AlertDialogTitle>
          <AlertDialogDescription>它没有保存的数据可能会丢失。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onPress={() => target() && kill(target()!)}>
            结束进程
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialog>
    </View>
  );
}
