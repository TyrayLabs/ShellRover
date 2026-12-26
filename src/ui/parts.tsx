// Small pieces several screens share, made of the library's components.
import { cleanup, Clipboard, type JSX, Scroll, signal, split, Text, View } from "nsh";
import { Button, type ButtonProps, Icon, type IconName, Spinner, toast, Tooltip } from "tyray-nsh-ui";
import type { Status } from "../model/status";

/** What an error says. */
export const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** Runs `work`; when it fails, says why in a toast titled `problem`. */
export function attempt(problem: string, work: () => Promise<unknown> | undefined) {
  void Promise.resolve()
    .then(work)
    .catch((e) => toast({ type: "error", title: problem, description: messageOf(e) }));
}

const DOTS: Record<Exclude<Status, "connecting">, string> = {
  connected: "bg-emerald-500",
  idle: "border border-muted-foreground/60",
  error: "bg-destructive",
  warning: "bg-amber-500",
};

/** The mark of a session's or a host's status; the text beside it says it in words. */
export function StatusDot(props: { status: Status }) {
  return (
    <View class="size-3.5 shrink-0 items-center justify-center">
      <If when={props.status === "connecting"} else={<View class={`size-2 rounded-full ${DOTS[props.status as keyof typeof DOTS]}`} />}>
        <Spinner class="size-3 tint-muted-foreground" label="正在连接" />
      </If>
    </View>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "children" | "iconStart" | "iconEnd" | "accessibilityLabel" | "tooltip"> {
  icon: IconName;
  /** What it does: its tooltip and what screen readers say. */
  label: string;
}

/** A button with only an icon, its name shown while the pointer rests on it. */
export function IconButton(props: IconButtonProps) {
  const [own, rest] = split(props, ["icon", "label"]);
  return (
    <Button variant="ghost" size="icon-sm" {...rest} accessibilityLabel={own.label} tooltip={<Tooltip>{own.label}</Tooltip>}>
      <Icon name={own.icon} />
    </Button>
  );
}

const COPIED_MS = 1500;

/** Copies `value`, and says so for a moment. */
export function CopyButton(props: { value: string; label: string; iconOnly?: boolean; class?: string }) {
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  const copy = () => {
    void Clipboard.writeText(props.value);
    copied.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => copied.set(false), COPIED_MS);
  };
  const icon = (): IconName => (copied() ? "check" : "copy");
  return props.iconOnly ? (
    <IconButton size="icon-xs" icon={icon()} label={copied() ? "已复制" : props.label} onPress={copy} class={props.class} />
  ) : (
    <Button variant="outline" size="sm" iconStart={<Icon name={icon()} />} onPress={copy} class={props.class}>
      {copied() ? "已复制" : props.label}
    </Button>
  );
}

/** A page: its title, what can be done on it, and its content under them. */
export function Page(props: { title: string; description?: JSX.Element; actions?: JSX.Element; children?: JSX.Element }) {
  return (
    <View class="min-h-0 flex-1">
      <View class="flex-row flex-wrap items-center gap-3 px-6 pt-5 pb-4">
        <View class="min-w-0 flex-1 gap-1">
          <Text role="header" class="text-xl font-semibold tracking-tight text-foreground">
            {props.title}
          </Text>
          <If when={props.description}>
            <Text class="text-sm text-muted-foreground">{props.description}</Text>
          </If>
        </View>
        <View class="shrink-0 flex-row items-center gap-2">{props.actions}</View>
      </View>
      {props.children}
    </View>
  );
}

/** A page's content that scrolls. */
export function PageScroll(props: { children?: JSX.Element }) {
  return (
    <Scroll class="min-h-0 flex-1" contentClass="grow gap-4 px-6 pb-6">
      {props.children}
    </Scroll>
  );
}

/** A name and its value in a column of them. */
export function Fact(props: { label: string; value: string; mono?: boolean; class?: string }) {
  return (
    <View class={`flex-row gap-3 ${props.class ?? ""}`}>
      <Text class="w-20 shrink-0 text-sm text-muted-foreground">{props.label}</Text>
      <Text class={`select-text min-w-0 flex-1 text-foreground ${props.mono ? "font-mono text-xs leading-5" : "text-sm"}`}>
        {props.value}
      </Text>
    </View>
  );
}

/** Code or a command, in a box of its own. */
export function CodeLine(props: { children: string; action?: JSX.Element; class?: string }) {
  return (
    <View class={`flex-row items-center gap-2 rounded-lg bg-muted px-3 py-2 ${props.class ?? ""}`}>
      <Text class="select-text min-w-0 flex-1 font-mono text-xs text-foreground">
        {props.children}
      </Text>
      {props.action}
    </View>
  );
}
