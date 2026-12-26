// The question the session in front waits on while it connects: a host key
// to trust, a passphrase, a password, or the server's own questions.
import { cleanup, signal, Text, View } from "nsh";
import { Keys } from "shellrover-native";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogBody,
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
  InputOTP,
  Switch,
} from "tyray-nsh-ui";
import { CODE_LENGTH, fingerprintCommand, isCodePrompt } from "../../model/codePrompt";
import { keyFileName } from "../../model/keys";
import { hostPasswordAccount } from "../../services/credentials";
import { go } from "../../store/app";
import { answerPrompt, cancelPrompt, type LiveSession, type Prompt } from "../../store/sessions";
import { CodeLine, CopyButton, Fact } from "../parts";

type PromptOf<K extends Prompt["kind"]> = { s: LiveSession; prompt: Extract<Prompt, { kind: K }> };

/** How many times a secret may be typed wrong (as the native side counts). */
const MAX_TRIES = 3;
const triesNote = (attempt: number) => (attempt > 1 ? `不对，请再试一次（第 ${attempt} 次，共 ${MAX_TRIES} 次）。` : "");

/** Where the server asking is: the target's label, or the jump host's address. */
const hopLabel = (p: { s: LiveSession; prompt: Prompt }) => (p.prompt.hop === p.s.address ? p.s.label : `跳板机 ${p.prompt.hop}`);

/** The props every question's dialog shares: closing it gives up connecting, and a press outside does not. */
const asking = (id: string) => ({
  open: true,
  closeOnBackdropPress: false,
  onOpenChange: (e: { open: boolean }) => {
    if (!e.open) cancelPrompt(id);
  },
});

function HowToCheck(props: { algorithm: string }) {
  const command = fingerprintCommand(props.algorithm);
  return (
    <View class="gap-2">
      <Text class="text-sm text-muted-foreground">怎么确认：请服务器管理员在服务器上运行下面的命令，比对输出是否一致。</Text>
      <CodeLine action={<CopyButton iconOnly value={command} label="复制命令" />}>{command}</CodeLine>
    </View>
  );
}

function FirstConnect(props: PromptOf<"hostKey">) {
  const info = props.prompt.info;
  return (
    <Dialog {...asking(props.s.id)} class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{`第一次连接 ${hopLabel(props)}`}</DialogTitle>
        <DialogDescription>还没有见过这台主机。确认指纹无误后会保存下来，以后每次连接自动校验。</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <View class="flex-row items-start gap-4">
          <View class="min-w-0 flex-1 gap-2">
            <Fact label="主机" value={info.address} mono />
            <Fact label="算法" value={info.algorithm} mono />
            <Fact label="指纹" value={info.fingerprint} mono />
            <CopyButton value={info.fingerprint} label="复制指纹" class="mt-1 self-start" />
          </View>
          <Text accessibilityLabel="指纹随机图" class="shrink-0 rounded-lg bg-muted px-3 py-2 font-mono text-xs text-foreground">
            {info.randomart}
          </Text>
        </View>
        <HowToCheck algorithm={info.algorithm} />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onPress={() => cancelPrompt(props.s.id)}>
          取消
        </Button>
        <Button onPress={() => answerPrompt(props.s.id, { accept: true })}>信任并连接</Button>
      </DialogFooter>
    </Dialog>
  );
}

function KeyChanged(props: PromptOf<"hostKey">) {
  const info = props.prompt.info;
  return (
    <Dialog {...asking(props.s.id)} class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>主机指纹已变更</DialogTitle>
        <DialogDescription>{`${hopLabel(props)}（${info.address.replace(/:22$/, "")}）`}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Alert variant="destructive" icon={<Icon name="shield-alert" />}>
          <AlertTitle>收到的指纹和保存的不一致</AlertTitle>
          <AlertDescription>可能是服务器重装了系统，也可能有人在拦截连接。确认无误后再继续。</AlertDescription>
        </Alert>
        <View class="gap-2">
          <Fact label="已保存" value={info.savedFingerprint ?? "—"} mono />
          <Fact label="本次收到" value={info.fingerprint} mono />
          <Text class="text-xs text-muted-foreground">
            {`保存的是 ${info.savedAlgorithm ?? info.algorithm} 密钥，在 known_hosts 第 ${info.savedLine ?? "?"} 行。`}
          </Text>
        </View>
        <HowToCheck algorithm={info.algorithm} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" class="sm:mr-auto" onPress={() => go("known-hosts")}>
          查看已知主机
        </Button>
        <Button variant="outline" onPress={() => cancelPrompt(props.s.id)}>
          取消连接
        </Button>
        <Button variant="destructive" onPress={() => answerPrompt(props.s.id, { accept: true })}>
          信任新指纹
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function Passphrase(props: PromptOf<"passphrase">) {
  const { keyPath, attempt } = props.prompt;
  const secret = signal("");
  const remember = signal(true);
  const fingerprint = signal("");
  void Keys.inspect(keyPath)
    .then((k) => fingerprint.set(k.fingerprint))
    .catch(() => {});
  const unlock = () => answerPrompt(props.s.id, { secret: secret(), remember: remember() });
  return (
    <Dialog {...asking(props.s.id)} class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>输入私钥密码</DialogTitle>
        <DialogDescription>{`这把私钥有密码保护，解锁后才能登录 ${props.s.label}。`}</DialogDescription>
      </DialogHeader>
      <View class="flex-row items-center gap-3 rounded-lg bg-muted px-3 py-2">
        <Icon name="key-round" class="tint-muted-foreground" />
        <View class="min-w-0 flex-1">
          <Text class="text-sm font-medium text-foreground">{keyFileName(keyPath)}</Text>
          <Text class="truncate font-mono text-xs text-muted-foreground">{fingerprint() || keyPath}</Text>
        </View>
      </View>
      <Field invalid={attempt > 1}>
        <FieldLabel>私钥密码</FieldLabel>
        <Input masked autoFocus value={secret()} onChange={({ value }) => secret.set(value)} onSubmit={unlock} />
        <FieldError>{triesNote(attempt)}</FieldError>
        <FieldDescription class="text-xs">{`连续输错 ${MAX_TRIES} 次会停止尝试，不会锁定服务器账号。`}</FieldDescription>
      </Field>
      <Field orientation="horizontal">
        <Switch checked={remember()} onChange={({ checked }) => remember.set(checked)} />
        <FieldLabel>本次运行期间记住（交给 SSH Agent 保管）</FieldLabel>
      </Field>
      <DialogFooter>
        <Button variant="outline" onPress={() => cancelPrompt(props.s.id)}>
          取消
        </Button>
        <Button onPress={unlock}>解锁并连接</Button>
      </DialogFooter>
    </Dialog>
  );
}

function Password(props: PromptOf<"password">) {
  const secret = signal("");
  const save = signal(false);
  const hostId = props.s.hostId;
  const submit = () => answerPrompt(props.s.id, { secret: secret(), saveAs: save() && hostId ? hostPasswordAccount(hostId) : undefined });
  return (
    <Dialog {...asking(props.s.id)} class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>输入密码</DialogTitle>
        <DialogDescription>{`登录 ${hopLabel(props)} 需要 ${props.prompt.user} 的密码。`}</DialogDescription>
      </DialogHeader>
      <Field invalid={props.prompt.attempt > 1}>
        <FieldLabel>密码</FieldLabel>
        <Input masked autoFocus value={secret()} onChange={({ value }) => secret.set(value)} onSubmit={submit} />
        <FieldError>{triesNote(props.prompt.attempt)}</FieldError>
        <FieldDescription class="text-xs">{`连续输错 ${MAX_TRIES} 次会停止尝试。`}</FieldDescription>
      </Field>
      <If when={hostId}>
        <Field orientation="horizontal">
          <Switch checked={save()} onChange={({ checked }) => save.set(checked)} />
          <FieldLabel>保存到 Windows 凭据管理器</FieldLabel>
        </Field>
      </If>
      <DialogFooter>
        <Button variant="outline" onPress={() => cancelPrompt(props.s.id)}>
          取消
        </Button>
        <Button onPress={submit}>登录</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** Seconds left of the current 30-second one-time code. */
const codeSecondsLeft = () => 30 - (Math.floor(Date.now() / 1000) % 30);

function Questions(props: PromptOf<"prompts">) {
  const { prompts, instructions } = props.prompt;
  const answers = signal<string[]>(prompts.map(() => ""));
  const codeOnly = isCodePrompt(prompts);
  const left = signal(codeSecondsLeft());
  const tick = setInterval(() => left.set(codeSecondsLeft()), 1000);
  cleanup(() => clearInterval(tick));
  const setAnswer = (i: number, value: string) => answers.set(answers().map((a, at) => (at === i ? value : a)));
  const submit = () => answerPrompt(props.s.id, { answers: answers() });
  return (
    <Dialog {...asking(props.s.id)} class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>两步验证</DialogTitle>
        <DialogDescription>{`${hopLabel(props)} 要求${codeOnly ? `输入 ${CODE_LENGTH} 位验证码` : "回答下面的问题"}。`}</DialogDescription>
      </DialogHeader>
      <CodeLine>{[instructions, ...prompts.map((p) => p.text)].filter(Boolean).join("\n")}</CodeLine>
      <If
        when={codeOnly}
        else={
          <View class="gap-4">
            {prompts.map((p, i) => (
              <Field>
                <FieldLabel>{p.text.trim()}</FieldLabel>
                <Input masked={!p.echo} autoFocus={i === 0} value={answers()[i]} onChange={({ value }) => setAnswer(i, value)} onSubmit={submit} />
              </Field>
            ))}
          </View>
        }
      >
        <View class="gap-2">
          <InputOTP
            ref={(boxes) => setTimeout(() => boxes.focus(), 0)}
            length={CODE_LENGTH}
            groups={2}
            accessibilityLabel="验证码"
            value={answers()[0]}
            onChange={({ value }) => setAnswer(0, value)}
            onComplete={({ value }) => answerPrompt(props.s.id, { answers: [value] })}
          />
          <Text class="text-xs text-muted-foreground tabular-nums">{`当前验证码还剩 ${left()} 秒`}</Text>
        </View>
      </If>
      <DialogFooter>
        <Button variant="outline" onPress={() => cancelPrompt(props.s.id)}>
          取消
        </Button>
        <Button onPress={submit}>验证</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** The dialog for `prompt`, which session `s` waits on. */
export function SessionPrompt(props: { s: LiveSession; prompt: Prompt }) {
  const { s, prompt } = props;
  switch (prompt.kind) {
    case "hostKey":
      return prompt.info.status === "changed" ? <KeyChanged s={s} prompt={prompt} /> : <FirstConnect s={s} prompt={prompt} />;
    case "passphrase":
      return <Passphrase s={s} prompt={prompt} />;
    case "password":
      return <Password s={s} prompt={prompt} />;
    case "prompts":
      return <Questions s={s} prompt={prompt} />;
  }
}
