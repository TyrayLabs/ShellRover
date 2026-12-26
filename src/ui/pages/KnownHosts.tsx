// The servers' fingerprints the user trusted in this app.
import { signal, Text, View } from "nsh";
import { KnownHosts, type KnownHost } from "shellrover-native";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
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
import { attempt, messageOf, Page, PageScroll } from "../parts";

const COLS = { host: "flex-3", algorithm: "w-24 flex-none", fingerprint: "flex-4", remove: "w-12 flex-none" };

const namesOf = (e: KnownHost) => (e.hashed ? "（主机名已加密）" : e.hosts.join("、"));

export function KnownHostsPage() {
  const entries = signal<KnownHost[] | null>(null);
  const problem = signal("");
  const query = signal("");
  const reload = () =>
    KnownHosts.list().then(
      (list) => entries.set(list),
      (e) => problem.set(messageOf(e)),
    );
  void reload();
  const shown = () => {
    const q = query().trim().toLowerCase();
    return (entries() ?? []).filter((e) => !q || namesOf(e).toLowerCase().includes(q) || e.fingerprint.toLowerCase().includes(q));
  };
  const nothing = () => {
    if (problem()) return problem();
    if (entries() === null) return "正在读取…";
    return query() ? `没有找到「${query()}」` : "还没有已知主机。第一次连接并确认指纹后，会出现在这里。";
  };
  return (
    <Page title="已知主机" description="在本应用里确认过的服务器指纹，连接时用来校验。">
      <PageScroll>
        <InputGroup class="max-w-md">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput accessibilityLabel="搜索已知主机" placeholder="按主机名或指纹搜索" value={query()} onChange={({ value }) => query.set(value)} />
        </InputGroup>
        <If when={shown().length > 0} else={<Text class="py-10 text-center text-sm text-muted-foreground">{nothing()}</Text>}>
          <Table accessibilityLabel="已知主机">
            <TableHeader>
              <TableRow>
                <TableHead class={COLS.host}>主机</TableHead>
                <TableHead class={COLS.algorithm}>算法</TableHead>
                <TableHead class={COLS.fingerprint}>指纹</TableHead>
                <TableHead class={COLS.remove}> </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <Each of={shown()} key={(e) => `${e.line}:${e.fingerprint}`}>
                {(entry) => (
                  <TableRow>
                    <TableCell class={COLS.host}>{namesOf(entry())}</TableCell>
                    <TableCell class={COLS.algorithm}>{entry().algorithm}</TableCell>
                    <TableCell class={`${COLS.fingerprint} font-mono text-xs text-muted-foreground`}>{entry().fingerprint}</TableCell>
                    <TableCell class={COLS.remove}>
                      <AlertDialog
                        trigger={
                          <Button variant="ghost" size="icon-sm" accessibilityLabel={`删除 ${namesOf(entry())} 的指纹`}>
                            <Icon name="trash-2" />
                          </Button>
                        }
                      >
                        <AlertDialogHeader>
                          <AlertDialogTitle>{`删除 ${namesOf(entry())} 的指纹？`}</AlertDialogTitle>
                          <AlertDialogDescription>下次连接这台主机时，会重新让你确认指纹。</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>取消</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            onPress={() => attempt("没能删除指纹", () => KnownHosts.remove(entry().line).finally(reload))}
                          >
                            删除
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialog>
                    </TableCell>
                  </TableRow>
                )}
              </Each>
            </TableBody>
          </Table>
        </If>
        <View class="flex-1" />
        <Text class="select-text font-mono text-xs text-muted-foreground">
          {KnownHosts.path()}
        </Text>
      </PageScroll>
    </Page>
  );
}
