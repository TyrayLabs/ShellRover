// The main page: the saved hosts, the latest connected first, or how to
// begin before there are any.
import { signal, Text, View } from "nsh";
import {
  Button,
  ContextMenu,
  DropdownMenu,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Icon,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "tyray-nsh-ui";
import { recentFirst, type Host } from "../../model/host";
import { dayAndTime } from "../../model/time";
import { openHost } from "../../store/actions";
import { openDialog, openNewHost } from "../../store/dialogs";
import { hasHosts, hostMatches, hosts } from "../../store/hosts";
import { presenceOf } from "../../store/presence";
import { HostMenuItems } from "../HostMenu";
import { Page, PageScroll, StatusDot } from "../parts";

/** Each column's width, the same in the header and the rows. */
const COLS = { name: "flex-3", address: "flex-3", user: "flex-2", group: "flex-2", last: "flex-2", more: "w-12 flex-none" };

const quickConnect = () => openDialog({ kind: "quickConnect" });

function Welcome() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon name="server" />
        </EmptyMedia>
        <EmptyTitle>连接你的每一台服务器</EmptyTitle>
        <EmptyDescription>保存一台主机，以后一键打开它的终端、文件和运行状态。</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <View class="flex-row gap-2">
          <Button iconStart={<Icon name="plus" />} onPress={openNewHost}>
            新建主机
          </Button>
          <Button variant="outline" iconStart={<Icon name="terminal" />} onPress={quickConnect}>
            快速连接
          </Button>
        </View>
      </EmptyContent>
    </Empty>
  );
}

function HostRow(props: { host: Host }) {
  const host = () => props.host;
  const presence = () => presenceOf(host().id);
  return (
    <ContextMenu
      popupClass="w-52"
      trigger={
        <View onPress={() => openHost(host())}>
          <TableRow testID={`host:${host().name}`} class="last:border-b">
            <TableCell class={COLS.name}>
              <View class="flex-row items-center gap-2">
                <StatusDot status={presence().status} />
                <Text class="min-w-0 shrink truncate font-medium">{host().name}</Text>
              </View>
            </TableCell>
            <TableCell class={`${COLS.address} font-mono text-xs`}>{`${host().address}:${host().port}`}</TableCell>
            <TableCell class={COLS.user}>{host().user}</TableCell>
            <TableCell class={`${COLS.group} text-muted-foreground`}>{host().group || "—"}</TableCell>
            <TableCell class={`${COLS.last} text-muted-foreground`}>
              {presence().text ?? (host().lastConnectedAt ? dayAndTime(host().lastConnectedAt!) : "从未连接")}
            </TableCell>
            <TableCell class={COLS.more}>
              <DropdownMenu
                popupClass="w-52"
                align="end"
                trigger={
                  <Button variant="ghost" size="icon-sm" accessibilityLabel={`${host().name} 的更多操作`}>
                    <Icon name="ellipsis" />
                  </Button>
                }
              >
                <HostMenuItems host={host()} />
              </DropdownMenu>
            </TableCell>
          </TableRow>
        </View>
      }
    >
      <HostMenuItems host={host()} />
    </ContextMenu>
  );
}

function HostTable() {
  const query = signal("");
  const shown = () => recentFirst(hosts().filter((h) => hostMatches(h, query())));
  return (
    <Page
      title="主机"
      description={`${hosts().length} 台已保存的主机，点一下就连接。`}
      actions={
        <>
          <Button variant="outline" iconStart={<Icon name="terminal" />} onPress={quickConnect}>
            快速连接
          </Button>
          <Button iconStart={<Icon name="plus" />} onPress={openNewHost}>
            新建主机
          </Button>
        </>
      }
    >
      <PageScroll>
        <InputGroup class="max-w-md">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput
            accessibilityLabel="搜索主机"
            placeholder="搜索名称、地址、用户或分组，回车连接第一台"
            value={query()}
            onChange={({ value }) => query.set(value)}
            onSubmit={() => shown()[0] && openHost(shown()[0])}
          />
        </InputGroup>
        <If
          when={shown().length > 0}
          else={<Text class="py-10 text-center text-sm text-muted-foreground">{`没有找到「${query()}」`}</Text>}
        >
          <Table accessibilityLabel="已保存的主机">
            <TableHeader>
              <TableRow>
                <TableHead class={COLS.name}>名称</TableHead>
                <TableHead class={COLS.address}>地址</TableHead>
                <TableHead class={COLS.user}>用户</TableHead>
                <TableHead class={COLS.group}>分组</TableHead>
                <TableHead class={COLS.last}>最近连接</TableHead>
                <TableHead class={COLS.more}> </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <Each of={shown()} key={(h) => h.id}>
                {(host) => <HostRow host={host()} />}
              </Each>
            </TableBody>
          </Table>
        </If>
      </PageScroll>
    </Page>
  );
}

export function HostsPage() {
  return (
    <If when={hasHosts()} else={<Welcome />}>
      <HostTable />
    </If>
  );
}
