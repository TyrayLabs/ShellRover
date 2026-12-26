// 新建主机 and 编辑主机: address, port, user, name, how to sign in, connect
// on save. The fields are checked as they change once the user has tried to
// save.
import { computed, signal, Text, View } from "nsh";
import { Dialogs, Keys } from "shellrover-native";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Icon,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Select,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from "tyray-nsh-ui";
import { draftOf, emptyDraft, hasErrors, validateDraft, type AuthKind, type HostDraft } from "../../model/host";
import { saveHostPassword } from "../../services/credentials";
import { openHost } from "../../store/actions";
import { closeDialog } from "../../store/dialogs";
import { addHost, groups, hostById, hosts, updateHost } from "../../store/hosts";
import { attempt, messageOf } from "../parts";

/** `Select` has no value for "none". */
const NO_JUMP = "none";

export function HostDialog(props: { id: string | null }) {
  const editing = props.id ? hostById(props.id) : undefined;
  const draft = signal<HostDraft>(editing ? draftOf(editing) : emptyDraft());
  const password = signal("");
  const connectNow = signal(true);
  const triedToSave = signal(false);
  const errors = computed(() => (triedToSave() ? validateDraft(draft()) : {}));
  const set = (patch: Partial<HostDraft>) => draft.set({ ...draft(), ...patch });

  // What the chosen key file is, read again whenever the path changes; only the latest read counts.
  const keyPath = computed(() => draft().keyPath.trim());
  const keyInfo = computed(async (): Promise<{ path: string; hint?: string; error?: string } | null> => {
    const path = keyPath();
    if (!path) return null;
    try {
      const k = await Keys.inspect(path);
      return { path, hint: `${k.algorithm} · ${k.fingerprint} · ${k.encrypted ? "有密码保护" : "没有密码保护"}` };
    } catch (e) {
      return { path, error: messageOf(e) };
    }
  });
  /** Nothing while the path shown is not the one read (the last read stays while the next loads). */
  const keyRead = () => (keyInfo()?.path === keyPath() ? keyInfo() : null);
  const keyProblem = () => errors().keyPath ?? keyRead()?.error;

  const agent = signal<{ running: boolean; keys: number } | null>(null);
  void Keys.agentStatus()
    .then((s) => agent.set(s))
    .catch(() => agent.set({ running: false, keys: 0 }));
  const agentText = () => {
    const a = agent();
    if (!a) return "正在检查 OpenSSH Authentication Agent…";
    return a.running
      ? `OpenSSH Authentication Agent 正在运行，找到 ${a.keys} 把密钥。连接时会依次尝试。`
      : "OpenSSH Authentication Agent 没有运行。请在 Windows 服务中启动它，再用 ssh-add 添加密钥。";
  };

  const pickKey = () =>
    attempt("打不开选择文件的窗口", async () => {
      const path = await Dialogs.pickFile("选择私钥", Keys.sshDir());
      if (path) set({ keyPath: path });
    });

  const save = () => {
    triedToSave.set(true);
    if (hasErrors(validateDraft(draft()))) return;
    attempt("密码没能保存到 Windows 凭据管理器", async () => {
      if (editing) updateHost(editing.id, draft());
      const host = editing ? hostById(editing.id)! : addHost(draft());
      closeDialog();
      try {
        if (draft().authKind === "password" && password()) await saveHostPassword(host.id, password());
      } finally {
        if (connectNow()) openHost(host);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(e) => !e.open && closeDialog()} class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing ? "编辑主机" : "新建主机"}</DialogTitle>
        <DialogDescription>{editing ? `修改 ${editing.name} 的连接方式。` : "保存后可以在主机列表里一键连接。"}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <View class="flex-row gap-3">
          <Field class="flex-1" invalid={!!errors().address}>
            <FieldLabel>主机地址</FieldLabel>
            <Input autoFocus autoCorrect={false} placeholder="例如 10.0.4.12" value={draft().address} onChange={({ value }) => set({ address: value })} />
            <FieldError>{errors().address ?? ""}</FieldError>
          </Field>
          <Field class="w-28" invalid={!!errors().port}>
            <FieldLabel>端口</FieldLabel>
            <Input value={draft().port} onChange={({ value }) => set({ port: value })} />
            <FieldError>{errors().port ?? ""}</FieldError>
          </Field>
        </View>
        <View class="flex-row gap-3">
          <Field class="flex-1" invalid={!!errors().user}>
            <FieldLabel>用户名</FieldLabel>
            <Input autoCorrect={false} value={draft().user} onChange={({ value }) => set({ user: value })} />
            <FieldError>{errors().user ?? ""}</FieldError>
          </Field>
          <Field class="flex-1">
            <FieldLabel>显示名称</FieldLabel>
            <Input placeholder="默认用主机地址" value={draft().name} onChange={({ value }) => set({ name: value })} />
          </Field>
        </View>

        <View class="gap-2">
          <Text class="text-sm font-medium text-foreground">认证方式</Text>
          <Tabs value={draft().authKind} onChange={({ value }) => set({ authKind: value as AuthKind })}>
            <TabsList class="w-full" accessibilityLabel="认证方式">
              <TabsTrigger value="key">私钥</TabsTrigger>
              <TabsTrigger value="password">密码</TabsTrigger>
              <TabsTrigger value="agent">SSH Agent</TabsTrigger>
            </TabsList>
          </Tabs>
        </View>
        <If when={draft().authKind === "key"}>
          <Field invalid={!!keyProblem()}>
            <FieldLabel>私钥文件</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <Icon name="key-round" />
              </InputGroupAddon>
              <InputGroupInput
                autoCorrect={false}
                placeholder="C:\Users\你\.ssh\id_ed25519"
                value={draft().keyPath}
                onChange={({ value }) => set({ keyPath: value })}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton onPress={pickKey}>选择…</InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            <FieldError>{keyProblem() ?? ""}</FieldError>
            <If when={!keyProblem() && keyRead()?.hint}>
              <FieldDescription class="text-xs">{keyRead()?.hint ?? ""}</FieldDescription>
            </If>
          </Field>
        </If>
        <If when={draft().authKind === "password"}>
          <Field>
            <FieldLabel>密码</FieldLabel>
            <Input
              masked
              placeholder={editing ? "不修改就留空" : "可以留空，连接时再输入"}
              value={password()}
              onChange={({ value }) => password.set(value)}
            />
            <FieldDescription class="text-xs">保存在 Windows 凭据管理器中，不会写入配置文件。</FieldDescription>
          </Field>
        </If>
        <If when={draft().authKind === "agent"}>
          <Alert icon={<Icon name={agent()?.running === false ? "triangle-alert" : "info"} />}>
            <AlertDescription>{agentText()}</AlertDescription>
          </Alert>
        </If>

        <View class="flex-row gap-3">
          <Field class="flex-1">
            <FieldLabel>分组</FieldLabel>
            <Input placeholder={groups().length ? `例如 ${groups()[0]}` : "例如 生产环境"} value={draft().group} onChange={({ value }) => set({ group: value })} />
          </Field>
          <Field class="flex-1">
            <FieldLabel>跳板机</FieldLabel>
            <Select
              items={[
                { value: NO_JUMP, title: "不经过跳板机" },
                ...hosts()
                  .filter((h) => h.id !== editing?.id)
                  .map((h) => ({ value: h.id, title: h.name })),
              ]}
              value={draft().jumpHostId || NO_JUMP}
              onChange={({ value }) => set({ jumpHostId: !value || value === NO_JUMP ? "" : value })}
            />
          </Field>
        </View>
        <Field orientation="horizontal">
          <Switch checked={connectNow()} onChange={({ checked }) => connectNow.set(checked)} />
          <FieldLabel>{editing ? "保存后重新连接" : "保存后立即连接"}</FieldLabel>
        </Field>
      </DialogBody>
      <DialogFooter>
        <DialogClose>取消</DialogClose>
        <Button onPress={save}>{connectNow() ? "保存并连接" : "保存"}</Button>
      </DialogFooter>
    </Dialog>
  );
}
