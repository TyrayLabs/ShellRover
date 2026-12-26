// Looking before it happens: several lines pasted into a terminal, and an
// upload over files that are there already.
import { Scroll, signal, Text, View } from "nsh";
import {
  Button,
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Icon,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "tyray-nsh-ui";
import { pastedLines, pastedText, riskOf } from "../../model/paste";
import { cancelPaste, confirmPaste, pendingPaste, sessionById } from "../../store/sessions";
import { cancelUpload, confirmUpload, pendingUpload } from "../../store/uploads";

export function PasteConfirmDialog() {
  const paste = pendingPaste()!;
  const rows = pastedLines(pastedText(paste.data)).map((command) => ({ command, risk: riskOf(command) }));
  const risky = rows.findIndex((r) => r.risk);
  return (
    <Dialog open onOpenChange={(e) => !e.open && cancelPaste()} class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{`粘贴 ${rows.length} 行命令？`}</DialogTitle>
        <DialogDescription>{`粘贴到 ${sessionById(paste.sessionId)?.label ?? ""} 后会逐行执行。请先看一遍内容。`}</DialogDescription>
      </DialogHeader>
      <Scroll accessibilityLabel="将要粘贴的内容" class="max-h-72 rounded-lg bg-muted" contentClass="py-2">
        {rows.map((row, i) => (
          <View class={`flex-row items-start gap-3 px-3 py-0.5 ${row.risk ? "bg-destructive/10" : ""}`}>
            <Text class="w-6 shrink-0 text-right font-mono text-xs text-muted-foreground">{String(i + 1)}</Text>
            <Text class="min-w-0 flex-1 font-mono text-xs text-foreground">{row.command}</Text>
            <If when={row.risk}>
              <Icon name="triangle-alert" class="size-3.5 tint-destructive" label={row.risk ?? ""} />
            </If>
          </View>
        ))}
      </Scroll>
      <If when={risky >= 0}>
        <Text role="alert" class="text-sm text-destructive">{`第 ${risky + 1} 行${rows[risky]?.risk ?? ""}，执行后无法撤销。`}</Text>
      </If>
      <DialogFooter>
        <Button variant="outline" onPress={cancelPaste}>
          取消
        </Button>
        <Button variant="outline" onPress={() => confirmPaste(false)}>
          只粘贴，不执行
        </Button>
        <Button onPress={() => confirmPaste(true)}>粘贴并执行</Button>
      </DialogFooter>
    </Dialog>
  );
}

export function UploadConflictDialog() {
  const up = pendingUpload()!;
  const onlyNewer = signal(false);
  return (
    <Dialog open onOpenChange={(e) => !e.open && cancelUpload()} class="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{`${up.conflicts.length} 个文件已经存在`}</DialogTitle>
        <DialogDescription>{`${up.folder} 里已经有同名的文件。`}</DialogDescription>
      </DialogHeader>
      <Scroll class="max-h-72">
        <Table accessibilityLabel="重名的文件">
          <TableHeader>
            <TableRow>
              <TableHead>文件</TableHead>
              <TableHead>本地</TableHead>
              <TableHead>服务器上</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {up.conflicts.map((c) => (
              <TableRow>
                <TableCell>{c.name}</TableCell>
                <TableCell class={`text-xs ${c.newer ? "font-medium" : "text-muted-foreground"}`}>{c.newer ? `${c.local}（较新）` : c.local}</TableCell>
                <TableCell class="text-xs text-muted-foreground">{c.remote}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Scroll>
      <Field orientation="horizontal">
        <Switch checked={onlyNewer()} onChange={({ checked }) => onlyNewer.set(checked)} />
        <FieldLabel>覆盖时，只覆盖本地较新的</FieldLabel>
      </Field>
      <DialogFooter>
        <Button variant="outline" onPress={cancelUpload}>
          取消
        </Button>
        <Button variant="outline" onPress={() => confirmUpload("skip", false)}>
          跳过这些
        </Button>
        <Button variant="outline" onPress={() => confirmUpload("keep", false)}>
          两个都保留
        </Button>
        <Button variant="destructive" onPress={() => confirmUpload("overwrite", onlyNewer())}>
          覆盖
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
