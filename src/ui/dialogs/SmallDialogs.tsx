// The app's short dialogs: quick connect, a command snippet, a tab's name,
// a connection's log, a file's owner.
import { Scroll, signal, Text } from "nsh";
import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Textarea,
} from "tyray-nsh-ui";
import { openQuickConnection } from "../../store/actions";
import { closeDialog } from "../../store/dialogs";
import { changeOwner, ownerOf } from "../../store/files";
import { renameSession, sessionById } from "../../store/sessions";
import { addSnippet, removeSnippet, snippets, updateSnippet } from "../../store/snippets";
import { messageOf } from "../parts";

const onOpenChange = (e: { open: boolean }) => {
  if (!e.open) closeDialog();
};

export const QUICK_CONNECT_ERROR = "格式是 user@host 或 user@host:端口";

export function QuickConnectDialog() {
  const text = signal("");
  const failed = signal(false);
  const connect = () => {
    if (openQuickConnection(text())) closeDialog();
    else failed.set(true);
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogHeader>
        <DialogTitle>快速连接</DialogTitle>
        <DialogDescription>用 SSH Agent 里的密钥登录，不会保存为主机。</DialogDescription>
      </DialogHeader>
      <Field invalid={failed()}>
        <FieldLabel>连接到</FieldLabel>
        <Input
          autoFocus
          autoCorrect={false}
          placeholder="user@host:22"
          value={text()}
          onChange={({ value }) => {
            text.set(value);
            failed.set(false);
          }}
          onSubmit={connect}
        />
        <FieldError>{failed() ? QUICK_CONNECT_ERROR : ""}</FieldError>
      </Field>
      <DialogFooter>
        <DialogClose>取消</DialogClose>
        <Button onPress={connect}>连接</Button>
      </DialogFooter>
    </Dialog>
  );
}

export function SnippetDialog(props: { id: string | null }) {
  const editing = snippets().find((s) => s.id === props.id);
  const name = signal(editing?.name ?? "");
  const command = signal(editing?.command ?? "");
  const tried = signal(false);
  const missing = (value: string) => tried() && !value.trim();
  const save = () => {
    tried.set(true);
    if (!name().trim() || !command().trim()) return;
    if (editing) updateSnippet(editing.id, name(), command());
    else addSnippet(name(), command());
    closeDialog();
  };
  return (
    <Dialog open onOpenChange={onOpenChange} class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{editing ? "编辑片段" : "新建片段"}</DialogTitle>
        <DialogDescription>保存常用命令，在「命令片段」里一键发送到终端。</DialogDescription>
      </DialogHeader>
      <Field invalid={missing(name())}>
        <FieldLabel>名称</FieldLabel>
        <Input autoFocus placeholder="例如 查看服务状态" value={name()} onChange={({ value }) => name.set(value)} />
        <FieldError>{missing(name()) ? "请填写名称" : ""}</FieldError>
      </Field>
      <Field invalid={missing(command())}>
        <FieldLabel>命令</FieldLabel>
        <Textarea
          autoCorrect={false}
          placeholder="例如 systemctl status api --no-pager"
          class="font-mono"
          value={command()}
          onChange={({ value }) => command.set(value)}
        />
        <FieldError>{missing(command()) ? "请填写命令" : ""}</FieldError>
      </Field>
      <DialogFooter>
        <If when={editing}>
          <Button
            variant="destructive"
            class="sm:mr-auto"
            onPress={() => {
              removeSnippet(editing!.id);
              closeDialog();
            }}
          >
            删除片段
          </Button>
        </If>
        <DialogClose>取消</DialogClose>
        <Button onPress={save}>保存</Button>
      </DialogFooter>
    </Dialog>
  );
}

export function RenameTabDialog(props: { sessionId: string }) {
  const label = signal(sessionById(props.sessionId)?.label ?? "");
  const save = () => {
    renameSession(props.sessionId, label());
    closeDialog();
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogHeader>
        <DialogTitle>重命名标签</DialogTitle>
      </DialogHeader>
      <Field>
        <FieldLabel>名称</FieldLabel>
        <Input autoFocus selectTextOnFocus value={label()} onChange={({ value }) => label.set(value)} onSubmit={save} />
      </Field>
      <DialogFooter>
        <DialogClose>取消</DialogClose>
        <Button onPress={save}>保存</Button>
      </DialogFooter>
    </Dialog>
  );
}

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 8);

export function LogDialog(props: { sessionId: string }) {
  const s = () => sessionById(props.sessionId);
  return (
    <Dialog open onOpenChange={onOpenChange} class="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{`${s()?.label ?? ""} 的连接日志`}</DialogTitle>
        <DialogDescription>{s()?.target ?? ""}</DialogDescription>
      </DialogHeader>
      <Scroll class="max-h-90 rounded-lg bg-muted" contentClass="gap-0.5 p-3">
        <Each of={s()?.log ?? []}>
          {(entry) => (
            <Text class={`select-text font-mono text-xs ${entry().level === "error" ? "text-destructive" : "text-foreground"}`}>
              {`${clock(entry().at)}  ${entry().text}`}
            </Text>
          )}
        </Each>
      </Scroll>
    </Dialog>
  );
}

export function OwnerDialog(props: { sessionId: string; path: string }) {
  const owner = signal("");
  const group = signal("");
  const problem = signal("");
  const busy = signal(true);
  void ownerOf(props.sessionId, props.path)
    .then((now) => {
      owner.set(now.owner);
      group.set(now.group);
    })
    .catch((e) => problem.set(messageOf(e)))
    .finally(() => busy.set(false));
  const valid = () => /^[\w.-]+\$?$/.test(owner()) && /^[\w.-]+\$?$/.test(group());
  const save = async () => {
    if (!valid()) return;
    busy.set(true);
    problem.set("");
    try {
      await changeOwner(props.sessionId, props.path, owner(), group());
      closeDialog();
    } catch (e) {
      problem.set(messageOf(e));
      busy.set(false);
    }
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogHeader>
        <DialogTitle>修改所有者</DialogTitle>
        <DialogDescription>{props.path}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel>所有者</FieldLabel>
        <Input autoCorrect={false} value={owner()} onChange={({ value }) => owner.set(value)} />
      </Field>
      <Field>
        <FieldLabel>用户组</FieldLabel>
        <Input autoCorrect={false} value={group()} onChange={({ value }) => group.set(value)} />
        <FieldDescription class="text-xs">一般只有 root 能修改所有者。</FieldDescription>
      </Field>
      <FieldError>{problem()}</FieldError>
      <DialogFooter>
        <DialogClose>取消</DialogClose>
        <Button loading={busy()} disabled={!valid()} onPress={() => void save()}>
          应用
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
