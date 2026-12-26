// The column beside the terminal: the connected server's processor, memory,
// network, disks and biggest processes, or why there is nothing to show.
import { type JSX, Scroll, Text, View } from "nsh";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon, Progress, Separator, Spinner, Tabs, TabsList, TabsTrigger } from "tyray-nsh-ui";
import type { Monitor } from "../../model/view";
import { hostById, setHideMonitor } from "../../store/hosts";
import { monitorProcSort, monitors, SPARK_LENGTH } from "../../store/monitor";
import { openProcesses } from "../../store/processes";
import type { LiveSession } from "../../store/sessions";
import { CopyButton } from "../parts";

function Section(props: { title: string; end?: JSX.Element; children?: JSX.Element }) {
  return (
    <View class="gap-2.5 px-4 py-3">
      <View class="min-h-5 flex-row items-center justify-between gap-2">
        <Text role="header" class="text-xs font-medium text-muted-foreground">
          {props.title}
        </Text>
        {props.end}
      </View>
      {props.children}
    </View>
  );
}

/** How much of something is in use; from 85% on, its number turns to the danger color. */
function Meter(props: { label: string; text: string; percent: number; high: boolean }) {
  return (
    <View class="gap-1.5">
      <View class="flex-row justify-between gap-2">
        <Text class="min-w-0 shrink truncate text-xs text-foreground">{props.label}</Text>
        <Text class={`text-xs tabular-nums ${props.high ? "font-medium text-destructive" : "text-muted-foreground"}`}>{props.text}</Text>
      </View>
      <Progress accessibilityLabel={props.label} value={props.percent} />
    </View>
  );
}

/** The network's bars, a full row from the first reading on: what is not there yet is a low line at the left. */
const spark = (heights: number[]) => [...Array<number>(Math.max(0, SPARK_LENGTH - heights.length)).fill(2), ...heights];

function Readings(props: { m: Monitor }) {
  const m = () => props.m;
  const procs = () => {
    if (monitorProcSort() === "mem") return m().procs;
    return m().procsByCpu ?? [...m().procs].sort((a, b) => Number(b.cpu) - Number(a.cpu));
  };
  return (
    <>
      <View class="gap-0.5 px-4 py-3">
        <Text role="header" class="truncate text-sm font-semibold text-foreground">
          {m().name}
        </Text>
        <View class="flex-row items-center gap-1">
          <Text class="min-w-0 shrink truncate font-mono text-xs text-muted-foreground">{m().ip}</Text>
          <CopyButton iconOnly value={m().ip} label="复制 IP" />
        </View>
        <Text class="text-xs text-muted-foreground">{`已运行 ${m().uptime} · 负载 ${m().load}`}</Text>
      </View>
      <Separator />
      <Section title="资源">
        <Each of={m().bars} key={(b) => b.label}>
          {(b) => <Meter label={b().label} text={b().text} percent={b().w} high={b().high} />}
        </Each>
      </Section>
      <Separator />
      <Section
        title="进程"
        end={
          <Button variant="link" size="xs" class="min-h-5 px-0" onPress={openProcesses}>
            全部
          </Button>
        }
      >
        <Tabs value={monitorProcSort()} onChange={({ value }) => monitorProcSort.set(value as "mem" | "cpu")}>
          <TabsList class="w-full" accessibilityLabel="按什么列出进程">
            <TabsTrigger value="mem" class="text-xs">
              按内存
            </TabsTrigger>
            <TabsTrigger value="cpu" class="text-xs">
              按 CPU
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <View class="gap-1">
          <Each of={procs()} key="index">
            {(p) => (
              <View class="flex-row items-center gap-2">
                <Text class="min-w-0 flex-1 truncate text-xs text-foreground">{p().name}</Text>
                <Text class="w-11 text-right text-xs text-muted-foreground tabular-nums">{p().mem}</Text>
                <Text class="w-11 text-right text-xs text-muted-foreground tabular-nums">{p().cpu === "—" ? "—" : `${p().cpu}%`}</Text>
              </View>
            )}
          </Each>
        </View>
      </Section>
      <Separator />
      <Section title={`网络 · ${m().iface}`} end={<Text class="text-xs text-muted-foreground tabular-nums">{`延迟 ${m().latency}`}</Text>}>
        <View class="flex-row justify-between">
          <Text class="text-xs text-foreground tabular-nums">{`↑ ${m().up}`}</Text>
          <Text class="text-xs text-foreground tabular-nums">{`↓ ${m().down}`}</Text>
        </View>
        <View accessibilityElementsHidden class="h-9 flex-row items-end gap-0.5">
          <Each of={spark(m().spark)} key="index">
            {(height) => <View class="min-w-0 flex-1 rounded-xs bg-chart-2" style={{ height: height() }} />}
          </Each>
        </View>
      </Section>
      <Separator />
      <Section title="磁盘">
        <Each of={m().disks} key={(d) => d.path}>
          {(d) => <Meter label={d().path} text={d().text} percent={d().w} high={d().high} />}
        </Each>
      </Section>
    </>
  );
}

/** Why there are no readings yet, or at all. */
function Nothing(props: { s: LiveSession }) {
  const state = () => monitors()[props.s.id];
  const why = (): { title: string; text: string; busy?: boolean } => {
    const now = state();
    if (now?.kind === "unavailable") return { title: "读不到服务器状态", text: "这台主机没有 /proc（可能是 BusyBox 或网络设备），终端和文件不受影响。" };
    if (now?.kind === "error") return { title: "读取服务器状态失败", text: now.message };
    if (props.s.phase === "connected") return { title: "正在读取服务器状态", text: "", busy: true };
    if (props.s.phase === "connecting") return { title: "正在连接", text: "连接建立后，这里显示服务器的 CPU、内存、网络和磁盘。", busy: true };
    return { title: "未连接", text: "连接成功后显示服务器状态。" };
  };
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <If when={why().busy} else={<Icon name="server-off" />}>
            <Spinner />
          </If>
        </EmptyMedia>
        <EmptyTitle>{why().title}</EmptyTitle>
        <EmptyDescription>{why().text}</EmptyDescription>
      </EmptyHeader>
      <If when={state()?.kind === "unavailable" && props.s.hostId}>
        <Button variant="outline" size="sm" onPress={() => setHideMonitor(props.s.hostId!, true)}>
          这台主机不再显示
        </Button>
      </If>
    </Empty>
  );
}

/** Whether the user hid the column for this session's host. */
export const monitorHidden = (s: LiveSession) => !!(s.hostId && hostById(s.hostId)?.hideMonitor);

export function MonitorColumn(props: { s: LiveSession }) {
  const reading = () => {
    const state = monitors()[props.s.id];
    return state?.kind === "ready" ? state.data : null;
  };
  /** The last readings stay, dimmed, once the connection dropped. */
  const stale = () => props.s.phase !== "connected";
  return (
    <Scroll accessibilityLabel="服务器状态" class="w-64 shrink-0 border-r border-border" contentClass="grow">
      <If when={reading()} else={<Nothing s={props.s} />}>
        {(m) => (
          <View class={stale() ? "opacity-50" : ""}>
            <Readings m={m()} />
          </View>
        )}
      </If>
    </Scroll>
  );
}
