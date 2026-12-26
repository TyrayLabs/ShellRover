// A newer version: what changed, what installing it interrupts, and its progress.
import { openUrl, Scroll, Text, View } from "nsh";
import { Button, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Progress } from "tyray-nsh-ui";
import { foundIn, interruptedText, isBusy, noteLines, updateText } from "../../model/update";
import { closeDialog } from "../../store/dialogs";
import { cancelDownload, installUpdate, interrupted, updateState } from "../../store/updates";

export function UpdateDialog() {
  const state = updateState;
  const found = foundIn(state())!;
  const lines = noteLines(found.notes);
  const warning = () => {
    const now = interrupted();
    return interruptedText(now.connected, now.copying);
  };
  const percent = () => {
    const s = state();
    return s.kind === "downloading" ? s.percent : null;
  };
  return (
    <Dialog open onOpenChange={(e) => !e.open && closeDialog()} class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{`新版本 ${found.version}`}</DialogTitle>
        <DialogDescription>{found.canInstall ? "下载后自动安装并重新启动，主机和设置都会保留。" : "应用所在的文件夹不能写入，请到下载页手动更新。"}</DialogDescription>
      </DialogHeader>
      <If when={lines.length > 0}>
        <Scroll accessibilityLabel="更新内容" class="max-h-72 rounded-lg bg-muted" contentClass="gap-1 p-3">
          {lines.map((line) => (
            <Text class="select-text text-sm text-foreground">{line}</Text>
          ))}
        </Scroll>
      </If>
      <If when={isBusy(state())}>
        <View class="gap-2">
          <Progress accessibilityLabel="下载进度" value={percent() ?? 0} indeterminate={percent() === null} />
          <Text class="text-sm text-muted-foreground tabular-nums">{updateText(state())}</Text>
        </View>
      </If>
      <If when={state().kind === "failed"}>
        <Text role="alert" class="select-text text-sm text-destructive">{updateText(state())}</Text>
      </If>
      <If when={found.canInstall && !isBusy(state()) && warning()}>
        <Text class="text-sm text-amber-600 dark:text-amber-400">{warning()}</Text>
      </If>
      <DialogFooter>
        <If
          when={isBusy(state())}
          else={
            <>
              <Button variant="outline" onPress={closeDialog}>
                以后再说
              </Button>
              <Button onPress={() => (found.canInstall ? void installUpdate() : void openUrl(found.url))}>
                {!found.canInstall ? "打开下载页" : state().kind === "failed" ? "重试" : "更新并重启"}
              </Button>
            </>
          }
        >
          <Button variant="outline" disabled={state().kind !== "downloading"} onPress={cancelDownload}>
            取消下载
          </Button>
        </If>
      </DialogFooter>
    </Dialog>
  );
}
