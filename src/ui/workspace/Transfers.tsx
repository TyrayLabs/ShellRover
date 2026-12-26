// The transfers button, and the list of uploads and downloads it opens.
import { Scroll, Text, View } from "nsh";
import { Dialogs } from "shellrover-native";
import { Badge, Button, Icon, Popover, Progress } from "tyray-nsh-ui";
import {
  cancelTransfer,
  clearFinished,
  closeTransfers,
  formatBytes,
  runningCount,
  type TransferItem,
  transfers,
  transfersOpen,
} from "../../store/transfers";
import { attempt, IconButton } from "../parts";

/** "79.3 MB / 123.9 MB · 12.4 MB/s · 剩余 4 秒" */
function progressText(t: TransferItem): string {
  switch (t.state) {
    case "done":
      return `${formatBytes(t.total)} · 已完成`;
    case "cancelled":
      return "已取消";
    case "error":
      return t.error ?? "传输失败";
    case "running": {
      const left = t.speed > 0 ? ` · 剩余 ${Math.ceil((t.total - t.bytes) / t.speed)} 秒` : "";
      return `${formatBytes(t.bytes)} / ${formatBytes(t.total)} · ${formatBytes(t.speed)}/s${left}`;
    }
  }
}

function Transfer(props: { t: TransferItem }) {
  const t = () => props.t;
  const running = () => t().state === "running";
  return (
    <View class="gap-1.5 rounded-lg px-2 py-2 hover:bg-muted/50">
      <View class="flex-row items-center gap-2">
        <Icon name={t().direction === "upload" ? "upload" : "download"} class="tint-muted-foreground" />
        <Text class="min-w-0 flex-1 truncate text-sm text-foreground">{t().name}</Text>
        <If when={t().state === "done" && t().direction === "download"}>
          <IconButton
            size="icon-xs"
            icon="folder-open"
            label={`在文件夹中显示 ${t().name}`}
            onPress={() => attempt("找不到这个文件", () => Dialogs.revealPath(`${t().to}\\${t().name}`))}
          />
        </If>
        <IconButton size="icon-xs" icon="x" label={running() ? `取消传输 ${t().name}` : `移除 ${t().name}`} onPress={() => cancelTransfer(t().id)} />
      </View>
      <If when={running()}>
        <Progress accessibilityLabel={`${t().name} 的进度`} value={t().total ? (t().bytes / t().total) * 100 : 0} />
      </If>
      <Text class={`truncate text-xs tabular-nums ${t().state === "error" ? "text-destructive" : "text-muted-foreground"}`}>{progressText(t())}</Text>
      <Text class="truncate text-xs text-muted-foreground">{`${t().direction === "upload" ? "上传到" : "下载到"} ${t().to}`}</Text>
    </View>
  );
}

export function TransfersButton() {
  const label = () => (runningCount() ? `传输，${runningCount()} 个进行中` : "传输");
  return (
    <Popover
      open={transfersOpen()}
      onOpenChange={({ open }) => (open ? transfersOpen.set(true) : closeTransfers())}
      align="end"
      popupClass="w-96"
      trigger={
        <Button
          variant="ghost"
          size={runningCount() ? "sm" : "icon-sm"}
          accessibilityLabel={label()}
          iconEnd={runningCount() ? <Badge>{String(runningCount())}</Badge> : undefined}
        >
          <Icon name="arrow-up-down" />
        </Button>
      }
    >
      <View class="flex-row items-center gap-2 px-1">
        <Text role="header" class="flex-1 text-sm font-medium">
          传输
        </Text>
        <If when={transfers().some((t) => t.state !== "running")}>
          <Button variant="ghost" size="xs" onPress={clearFinished}>
            清除已完成
          </Button>
        </If>
        <IconButton
          size="icon-xs"
          icon="folder-open"
          label="打开下载文件夹"
          onPress={() => attempt("打不开下载文件夹", () => Dialogs.openPath(Dialogs.downloadsDir()))}
        />
      </View>
      <If
        when={transfers().length > 0}
        else={<Text class="px-4 py-6 text-center text-sm text-muted-foreground">没有传输。在下方文件列表里上传或下载后，会显示在这里。</Text>}
      >
        <Scroll class="max-h-96">
          <Each of={transfers()} key={(t) => t.id}>
            {(t) => <Transfer t={t()} />}
          </Each>
        </Scroll>
      </If>
    </Popover>
  );
}
