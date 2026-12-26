// Under the terminal: the server's files, or the saved command snippets.
import { cleanup, Clipboard, type JSX, Scroll, Text, View, type ViewStyle } from "nsh";
import {
  Button,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  FileBrowser,
  type FileEntry,
  Icon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Label,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from "tyray-nsh-ui";
import { localPathOf } from "../../model/remoteDrag";
import { runSnippet } from "../../store/actions";
import { openDialog } from "../../store/dialogs";
import { attachBrowser, compress, detachBrowser, fileSource, folderOf, parentOf, shellQuote, showFolder } from "../../store/files";
import { type LiveSession, sendInput, sessions } from "../../store/sessions";
import { snippets } from "../../store/snippets";
import { download } from "../../store/transfers";
import { downloadTo, pickAndUpload, uploadTo } from "../../store/uploads";
import { bottomTab, type BottomTab, followTerminalDir, showPanel } from "../../store/workspace";
import { attempt, IconButton } from "../parts";

/** Lays a view out as a column, or hides it without taking it away. */
const shownIf = (on: boolean): ViewStyle => ({ display: on ? "flex" : "none", flexDirection: "column" });

const paths = (entries: FileEntry[]) => entries.map((e) => e.path);

function Files(props: { s: LiveSession }) {
  const { id } = props.s;
  const folder = () => folderOf(id) ?? "/";
  cleanup(() => detachBrowser(id));
  const save = (entries: FileEntry[]) => attempt("下载失败", () => download(id, paths(entries)));
  const upload = () => attempt("上传失败", () => pickAndUpload(id, folder()));
  const openInTerminal = (entry: FileEntry) =>
    sendInput(id, `cd ${shellQuote(entry.kind === "folder" ? entry.path : parentOf(entry.path))}\r`);
  const menu = (selected: FileEntry[]): JSX.Element => {
    const [first] = selected;
    const one = selected.length === 1;
    return (
      <>
        <DropdownMenuItem onSelect={() => save(selected)}>
          <Icon name="download" />
          下载
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => attempt("下载失败", () => downloadTo(id, paths(selected)))}>
          <Icon name="folder-input" />
          下载到…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={upload}>
          <Icon name="upload" />
          上传到这里…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void Clipboard.writeText(paths(selected).join("\n"))}>
          <Icon name="copy" />
          复制路径
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!one} onSelect={() => openInTerminal(first)}>
          <Icon name="terminal" />
          在终端中打开
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!one} onSelect={() => attempt("压缩失败", () => compress(id, first.path))}>
          <Icon name="file-archive" />
          压缩为 .tar.gz
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!one} onSelect={() => openDialog({ kind: "owner", sessionId: id, path: first.path })}>
          <Icon name="user" />
          修改所有者…
        </DropdownMenuItem>
      </>
    );
  };
  return (
    <FileBrowser
      ref={(browser) => attachBrowser(id, browser)}
      source={fileSource(id)}
      name={props.s.label}
      icon="server"
      folder={folder()}
      onFolderChange={(e) => showFolder(id, e.folder)}
      defaultShowHidden
      tree
      onOpen={(entry) => save([entry])}
      onFileDrop={({ uris, folder: to }) =>
        attempt("上传失败", () => uploadTo(id, uris.filter((u) => u.startsWith("file:")).map(localPathOf), to))
      }
      menu={menu}
      actions={(selected) => (
        <>
          <Label class="mr-2 text-xs font-normal text-muted-foreground">
            <Switch size="sm" checked={followTerminalDir()} onChange={({ checked }) => followTerminalDir.set(checked)} />
            跟随终端目录
          </Label>
          <Button variant="outline" size="xs" iconStart={<Icon name="upload" />} onPress={upload}>
            上传
          </Button>
          <Button variant="outline" size="xs" iconStart={<Icon name="download" />} disabled={selected.length === 0} onPress={() => save(selected)}>
            下载
          </Button>
        </>
      )}
      class="flex-1"
    />
  );
}

/** The files of every session that connected, the front one's shown: each keeps its folder, its history and its selection. */
function FilesPane(props: { s: LiveSession }) {
  return (
    <>
      <If when={folderOf(props.s.id) === undefined}>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>还没有远程文件</EmptyTitle>
            <EmptyDescription>登录成功后显示服务器上的文件。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </If>
      <Each of={sessions().filter((s) => folderOf(s.id) !== undefined)} key={(s) => s.id}>
        {(s) => (
          // Dimmed while the connection is away.
          <View class={`min-h-0 flex-1 ${s().phase === "connected" ? "" : "opacity-50"}`} style={shownIf(s().id === props.s.id)}>
            <Files s={s()} />
          </View>
        )}
      </Each>
    </>
  );
}

function SnippetsPane() {
  const add = () => openDialog({ kind: "snippet", id: null });
  return (
    <If
      when={snippets().length > 0}
      else={
        <Empty>
          <EmptyHeader>
            <EmptyTitle>还没有命令片段</EmptyTitle>
            <EmptyDescription>把常用命令存下来，一键发送到终端。</EmptyDescription>
          </EmptyHeader>
          <Button size="sm" onPress={add}>
            新建片段
          </Button>
        </Empty>
      }
    >
      <Scroll class="min-h-0 flex-1" contentClass="gap-1 p-2">
        <Each of={snippets()} key={(s) => s.id}>
          {(snippet) => (
            <Item size="xs" class="flex-nowrap hover:bg-muted/50">
              <ItemContent class="min-w-0">
                <ItemTitle>{snippet().name}</ItemTitle>
                <ItemDescription class="font-mono line-clamp-1">{snippet().command}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <IconButton icon="pencil" label={`编辑 ${snippet().name}`} onPress={() => openDialog({ kind: "snippet", id: snippet().id })} />
                <Button variant="outline" size="sm" iconStart={<Icon name="play" />} onPress={() => runSnippet(snippet().command)}>
                  运行
                </Button>
              </ItemActions>
            </Item>
          )}
        </Each>
        <Button variant="ghost" size="sm" class="self-start" iconStart={<Icon name="plus" />} onPress={add}>
          新建片段
        </Button>
      </Scroll>
    </If>
  );
}

export function BottomPanel(props: { s: LiveSession }) {
  return (
    <View class="min-h-0 flex-1">
      <View class="h-9 shrink-0 flex-row items-center justify-between border-b border-border px-2">
        <Tabs value={bottomTab()} onChange={({ value }) => bottomTab.set(value as BottomTab)}>
          <TabsList variant="line" accessibilityLabel="下方面板">
            <TabsTrigger value="files">文件</TabsTrigger>
            <TabsTrigger value="snippets">命令片段</TabsTrigger>
          </TabsList>
        </Tabs>
        <IconButton icon="chevron-down" label="收起下方面板" onPress={() => showPanel(false)} />
      </View>
      {/* Hidden, never made again: the files stay as the user left them. */}
      <View class="min-h-0 flex-1" style={shownIf(bottomTab() === "files")}>
        <FilesPane s={props.s} />
      </View>
      <If when={bottomTab() === "snippets"}>
        <SnippetsPane />
      </If>
    </View>
  );
}
