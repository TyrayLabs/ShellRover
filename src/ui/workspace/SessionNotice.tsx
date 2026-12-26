// What stands over the terminal when the session in front needs saying
// something about: it dropped, could not sign in, ended, or types into
// several at once.
import { cleanup, type JSX, signal, Text, View } from "nsh";
import { Dialogs, Keys } from "shellrover-native";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  Icon,
  type IconName,
} from "tyray-nsh-ui";
import { draftOf } from "../../model/host";
import { openDialog, openEditHost } from "../../store/dialogs";
import { hostById, updateHost } from "../../store/hosts";
import {
  type LiveSession,
  MAX_RECONNECTS,
  reconnect,
  reconnectWithHost,
  sessionById,
  sessions,
  stopAutoReconnect,
  syncGroup,
} from "../../store/sessions";
import { setSynced } from "../../store/terminal";
import { attempt } from "../parts";

function Notice(props: { icon: IconName; title: string; body: string; problem?: boolean; note?: JSX.Element; children?: JSX.Element }) {
  return (
    <View class="shrink-0 border-b border-border p-2">
      <Alert variant={props.problem ? "destructive" : "default"} icon={<Icon name={props.icon} />}>
        <AlertTitle>{props.title}</AlertTitle>
        <AlertDescription>{props.body}</AlertDescription>
        {props.note}
        <View class="mt-2 flex-row flex-wrap gap-2">{props.children}</View>
      </Alert>
    </View>
  );
}

const Reconnect = (props: { id: string; label?: string }) => (
  <Button size="sm" onPress={() => reconnect(props.id)}>
    {props.label ?? "重新连接"}
  </Button>
);
const ShowLog = (props: { id: string }) => (
  <Button variant="outline" size="sm" onPress={() => openDialog({ kind: "log", sessionId: props.id })}>
    查看日志
  </Button>
);
const EditHost = (props: { hostId: string | null }) => (
  <If when={props.hostId}>
    <Button variant="outline" size="sm" onPress={() => openEditHost(props.hostId!)}>
      编辑主机
    </Button>
  </If>
);

/** "N 秒后自动重试", counting down. */
function RetryNote(props: { reconnect: { attempt: number; at: number }; onStop: () => void }) {
  const now = signal(Date.now());
  const tick = setInterval(() => now.set(Date.now()), 500);
  cleanup(() => clearInterval(tick));
  const seconds = () => Math.max(0, Math.ceil((props.reconnect.at - now()) / 1000));
  return (
    <View class="flex-row items-center gap-1">
      <Text class="text-sm text-muted-foreground tabular-nums">
        {`${seconds()} 秒后自动重试（第 ${props.reconnect.attempt} 次，共 ${MAX_RECONNECTS} 次）`}
      </Text>
      <Button variant="link" size="xs" onPress={props.onStop}>
        停止自动重试
      </Button>
    </View>
  );
}

/** Signs in with another private key, which the host keeps. */
function tryAnotherKey(s: LiveSession) {
  attempt("没能换密钥", async () => {
    const host = s.hostId ? hostById(s.hostId) : undefined;
    if (!host) return;
    const keyPath = await Dialogs.pickFile("换一把私钥", Keys.sshDir());
    if (!keyPath) return;
    updateHost(host.id, { ...draftOf(host), authKind: "key", keyPath });
    await reconnectWithHost(s.id, hostById(host.id)!);
  });
}

function SyncNotice(props: { group: string[] }) {
  const names = () => props.group.map((id) => sessionById(id)?.label ?? "").join("、");
  return (
    <View role="status" class="shrink-0 flex-row items-center gap-2 border-b border-border bg-muted px-3 py-1.5">
      <Icon name="keyboard" />
      <Text class="min-w-0 flex-1 truncate text-sm text-foreground">{`正在同步输入到 ${props.group.length} 个会话：${names()}`}</Text>
      <DropdownMenu
        align="end"
        popupClass="w-52"
        trigger={
          <Button variant="outline" size="sm">
            选择会话
          </Button>
        }
      >
        <Each of={sessions().filter((s) => !s.filesOnly)} key={(s) => s.id}>
          {(s) => (
            <DropdownMenuCheckboxItem checked={!!syncGroup()?.includes(s().id)} onChange={({ checked }) => setSynced(s().id, checked)}>
              {s().label}
            </DropdownMenuCheckboxItem>
          )}
        </Each>
      </DropdownMenu>
      <Button size="sm" onPress={() => syncGroup.set(null)}>
        停止同步
      </Button>
    </View>
  );
}

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 8);

export function SessionNotice(props: { s: LiveSession }) {
  const { s } = props;
  const failure = s.failure;
  const where = `${s.label}（${s.address}）`;
  if (failure?.kind === "lost") {
    return (
      <Notice
        problem
        icon="unplug"
        title="连接已断开"
        body={`${where}在 ${clock(failure.lastActivity)} 之后没有响应。可能是网络中断或服务器正在重启。`}
        note={s.reconnect ? <RetryNote reconnect={s.reconnect} onStop={() => stopAutoReconnect(s.id)} /> : undefined}
      >
        <Reconnect id={s.id} />
        <ShowLog id={s.id} />
      </Notice>
    );
  }
  if (failure?.kind === "auth") {
    const tried = failure.tried.join("、") || "没有可用的登录方式";
    const noPassword = !failure.methods.includes("password") && !failure.methods.includes("keyboard-interactive");
    return (
      <Notice
        problem
        icon="shield-alert"
        title="认证失败"
        body={`${where}拒绝了 ${s.user} 的登录，已尝试：${tried}。${noPassword ? "服务器没有开放密码登录，" : ""}请换一把已部署的密钥，或请管理员把你的公钥加入 authorized_keys。`}
      >
        <If when={s.hostId} else={<Reconnect id={s.id} label="重试" />}>
          <Button size="sm" onPress={() => tryAnotherKey(s)}>
            换一把密钥重试
          </Button>
        </If>
        <EditHost hostId={s.hostId} />
        <ShowLog id={s.id} />
      </Notice>
    );
  }
  if (failure?.kind === "error") {
    return (
      <Notice problem icon="circle-alert" title="连接失败" body={`没能连接 ${where}：${failure.message}`}>
        <Reconnect id={s.id} label="重试" />
        <EditHost hostId={s.hostId} />
        <ShowLog id={s.id} />
      </Notice>
    );
  }
  if (s.phase === "closed") {
    return (
      <Notice icon="unplug" title="会话已结束" body={`和 ${s.label} 的连接已关闭。`}>
        <Reconnect id={s.id} />
      </Notice>
    );
  }
  return (
    <If when={syncGroup()?.includes(s.id)}>
      <SyncNotice group={syncGroup() ?? []} />
    </If>
  );
}
