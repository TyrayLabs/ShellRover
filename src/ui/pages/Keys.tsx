// The app's private keys: the ones imported here and the ones its hosts
// sign in with, each read from its file, which stays where it is.
import { computed, effect, signal, Text, View } from "nsh";
import { Dialogs, Keys, type KeyInfo } from "shellrover-native";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Icon,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "tyray-nsh-ui";
import { hostsUsingKey, keyFileName, sameKeyPath } from "../../model/keys";
import { openHost } from "../../store/actions";
import { hosts } from "../../store/hosts";
import { appKeys, forgetKey, importedKeys, importKey } from "../../store/keys";
import { presenceOf } from "../../store/presence";
import { attempt, CodeLine, CopyButton, messageOf, Page, PageScroll, StatusDot } from "../parts";

type KeyRead = KeyInfo | { error: string };

function KeyDetail(props: { path: string; info?: KeyRead }) {
  const info = () => (props.info && !("error" in props.info) ? props.info : null);
  const problem = () => (props.info && "error" in props.info ? props.info.error : "");
  const using = () => hostsUsingKey(props.path, hosts());
  /** Only an imported key no host uses can leave the list. */
  const removable = () => using().length === 0 && importedKeys().some((p) => sameKeyPath(p, props.path));
  return (
    <PageScroll>
      <View class="gap-1">
        <View class="flex-row items-center gap-2">
          <Text role="header" class="text-base font-semibold text-foreground">
            {keyFileName(props.path)}
          </Text>
          <If when={info()}>
            <Badge variant="secondary">{info()?.algorithm ?? ""}</Badge>
            <Badge variant="outline" iconStart={<Icon name={info()?.encrypted ? "lock" : "key-round"} />}>
              {info()?.encrypted ? "有密码保护" : "没有密码保护"}
            </Badge>
          </If>
        </View>
        <Text class="select-text font-mono text-xs text-muted-foreground">
          {props.path}
        </Text>
      </View>
      <If when={problem()}>
        <Alert variant="destructive" icon={<Icon name="triangle-alert" />}>
          <AlertDescription>{problem()}</AlertDescription>
        </Alert>
      </If>
      <If when={info()}>
        <View class="gap-2">
          <Text class="text-sm font-medium text-foreground">指纹</Text>
          <CodeLine action={<CopyButton iconOnly value={info()?.fingerprint ?? ""} label="复制指纹" />}>{info()?.fingerprint ?? ""}</CodeLine>
        </View>
        <View class="gap-2">
          <Text class="text-sm font-medium text-foreground">公钥</Text>
          <CodeLine action={<CopyButton iconOnly value={info()?.publicKey ?? ""} label="复制公钥" />}>{info()?.publicKey ?? ""}</CodeLine>
        </View>
      </If>
      <View class="gap-2">
        <Text class="text-sm font-medium text-foreground">{`使用这把密钥的主机 · ${using().length}`}</Text>
        <If
          when={using().length > 0}
          else={<Text class="text-sm text-muted-foreground">还没有已保存的主机用这把密钥登录。</Text>}
        >
          <View class="gap-2">
            <Each of={using()} key={(h) => h.id}>
              {(host) => (
                <Item variant="outline" size="xs" onPress={() => openHost(host())}>
                  <ItemMedia>
                    <StatusDot status={presenceOf(host().id).status} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{host().name}</ItemTitle>
                  </ItemContent>
                  <Text class="font-mono text-xs text-muted-foreground">{host().address}</Text>
                </Item>
              )}
            </Each>
          </View>
        </If>
      </View>
      <View class="flex-row gap-2">
        <Button
          variant="outline"
          size="sm"
          iconStart={<Icon name="folder-open" />}
          onPress={() => attempt("打不开所在文件夹", () => Dialogs.revealPath(props.path))}
        >
          在资源管理器中显示
        </Button>
        <If when={removable()}>
          <Button variant="destructive" size="sm" iconStart={<Icon name="trash-2" />} onPress={() => forgetKey(props.path)}>
            从列表中移除
          </Button>
        </If>
      </View>
    </PageScroll>
  );
}

export function KeysPage() {
  const infos = signal<Record<string, KeyRead>>({});
  const keep = (path: string, info: KeyRead) => infos.set({ ...infos(), [path]: info });
  const asked = new Set<string>();
  effect(() => {
    for (const path of appKeys()) {
      if (asked.has(path)) continue;
      asked.add(path);
      void Keys.inspect(path).then(
        (info) => keep(path, info),
        (e) => keep(path, { error: messageOf(e) }),
      );
    }
  });
  const chosen = signal("");
  const shown = computed(() => (appKeys().includes(chosen()) ? chosen() : appKeys()[0]));
  const onImport = () =>
    attempt("这个文件不能导入", async () => {
      const path = await Dialogs.pickFile("导入私钥", Keys.sshDir());
      if (!path) return;
      keep(path, await Keys.inspect(path));
      importKey(path);
      chosen.set(path);
    });
  const typeOf = (path: string) => {
    const info = infos()[path];
    if (!info) return "正在读取…";
    return "error" in info ? "无法读取" : `${info.algorithm} · ${hostsUsingKey(path, hosts()).length} 台主机在用`;
  };
  return (
    <Page
      title="密钥"
      description="已保存主机用到的和你导入的私钥。私钥文件留在原处，不会被复制。"
      actions={
        <Button iconStart={<Icon name="download" />} onPress={onImport}>
          导入私钥
        </Button>
      }
    >
      <If
        when={shown()}
        else={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon name="key-round" />
              </EmptyMedia>
              <EmptyTitle>应用里还没有密钥</EmptyTitle>
              <EmptyDescription>导入一把私钥，或在新建主机时选择私钥，它就会出现在这里。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
      >
        <View class="min-h-0 flex-1 flex-row border-t border-border">
          <View role="list" class="w-72 shrink-0 gap-1 border-r border-border p-3">
            <Each of={appKeys()}>
              {(path) => (
                <Item size="xs" class={shown() === path() ? "bg-muted" : ""} onPress={() => chosen.set(path())}>
                  <ItemMedia>
                    <Icon name="key-round" class="tint-muted-foreground" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{keyFileName(path())}</ItemTitle>
                    <ItemDescription>{typeOf(path())}</ItemDescription>
                  </ItemContent>
                </Item>
              )}
            </Each>
          </View>
          <View class="min-w-0 flex-1 pt-4">
            <KeyDetail path={shown() ?? ""} info={infos()[shown() ?? ""]} />
          </View>
        </View>
      </If>
    </Page>
  );
}
