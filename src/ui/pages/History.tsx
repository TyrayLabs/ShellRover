// When each connection was made, or why it was not.
import { Text } from "nsh";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Icon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "tyray-nsh-ui";
import { dayAndTime } from "../../model/time";
import { openHost } from "../../store/actions";
import { clearHistory, history, type HistoryEntry } from "../../store/history";
import { hostById } from "../../store/hosts";
import { Page, PageScroll, StatusDot } from "../parts";

function Entry(props: { entry: HistoryEntry }) {
  const failed = () => props.entry.outcome === "failed";
  const host = () => (props.entry.hostId ? hostById(props.entry.hostId) : undefined);
  return (
    <Item size="xs" class="flex-nowrap">
      <ItemMedia>
        <StatusDot status={failed() ? "error" : "connected"} />
      </ItemMedia>
      <ItemContent class="min-w-0">
        <ItemTitle>{props.entry.label}</ItemTitle>
        <ItemDescription class={failed() ? "text-destructive" : ""}>
          {failed() ? `连接失败：${props.entry.message ?? ""}` : props.entry.target}
        </ItemDescription>
      </ItemContent>
      <Text class="text-xs text-muted-foreground tabular-nums">{dayAndTime(props.entry.at)}</Text>
      <ItemActions class="w-14 justify-end">
        <If when={host()}>
          <Button variant="outline" size="sm" onPress={() => openHost(host()!)}>
            连接
          </Button>
        </If>
      </ItemActions>
    </Item>
  );
}

export function HistoryPage() {
  return (
    <Page
      title="连接记录"
      description={`最近 ${history().length} 次连接，包括失败的尝试。`}
      actions={
        <If when={history().length > 0}>
          <AlertDialog
            trigger={
              <Button variant="outline" iconStart={<Icon name="trash-2" />}>
                清空记录
              </Button>
            }
          >
            <AlertDialogHeader>
              <AlertDialogTitle>清空连接记录？</AlertDialogTitle>
              <AlertDialogDescription>清空后不能恢复。已保存的主机不受影响。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onPress={clearHistory}>
                清空
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialog>
        </If>
      }
    >
      <If
        when={history().length > 0}
        else={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon name="clock" />
              </EmptyMedia>
              <EmptyTitle>还没有连接过任何主机</EmptyTitle>
              <EmptyDescription>连接成功或失败后，会记在这里。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
      >
        <PageScroll>
          <Each of={history()} key={(e) => e.id}>
            {(entry) => <Entry entry={entry()} />}
          </Each>
        </PageScroll>
      </If>
    </Page>
  );
}
