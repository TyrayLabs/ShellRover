// The settings, one section at a time.
import { effect, type JSX, Picker, Scroll, signal, Text, View } from "nsh";
import { Dialogs, KnownHosts } from "shellrover-native";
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
  type IconName,
  Slider,
  Tabs,
  TabsList,
  TabsTrigger,
  Terminal,
  type TerminalRef,
  terminalSchemes,
} from "tyray-nsh-ui";
import {
  BELL_MODES,
  type BellMode,
  ENCODINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  type Settings,
  TERM_TYPES,
  type ThemeChoice,
  type UnknownHostPolicy,
} from "../../model/settings";
import { configDir } from "../../services/persist";
import { go } from "../../store/app";
import { forgetAllCredentials, forgetCredential, loadSavedCredentials, savedCredentials } from "../../store/credentials";
import { setTerminalBackground, settings, updateSettings } from "../../store/settings";
import { settingsSection, type SettingsSection } from "../../store/ui";
import { attempt, CodeLine, messageOf } from "../parts";
import { About } from "../settings/About";
import { NumberSetting, plainOptions, Section, SelectSetting, Setting, SwitchSetting } from "../settings/rows";
import { ShortcutSettings } from "../settings/Shortcuts";

const SECTIONS: { id: SettingsSection; icon: IconName; label: string }[] = [
  { id: "appearance", icon: "palette", label: "外观" },
  { id: "terminal", icon: "terminal", label: "终端" },
  { id: "security", icon: "shield", label: "连接与安全" },
  { id: "keys", icon: "keyboard", label: "快捷键" },
  { id: "data", icon: "folder", label: "配置数据" },
  { id: "about", icon: "info", label: "关于" },
];

/** One of a few choices, all in view. */
function Choices(props: { label: string; value: string; options: { id: string; label: string }[]; onChange: (id: string) => void }) {
  return (
    <Tabs value={props.value} onChange={({ value }) => props.onChange(value)}>
      <TabsList accessibilityLabel={props.label}>
        {props.options.map((o) => (
          <TabsTrigger value={o.id} class="flex-none px-3">
            {o.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

const SAMPLE = [
  "\x1b[32mdeploy@web-01\x1b[0m:\x1b[34m~/app\x1b[0m$ ls",
  "\x1b[34mlogs\x1b[0m  README.md  \x1b[32mstart.sh\x1b[0m",
  "\x1b[33mwarning\x1b[0m: 2 个文件没有提交  \x1b[31merror\x1b[0m: 0",
].join("\r\n");

/** Some terminal output in the size, colors and background chosen. */
function TerminalPreview() {
  const look = () => settings().appearance;
  let terminal: TerminalRef | undefined;
  effect(() => terminal?.write(SAMPLE));
  return (
    // Only to look at: its menu would change things its own way.
    <View class="pointer-events-none">
      <Terminal
        testID="terminal-preview"
        name="终端预览"
        bar={false}
        readOnly
        ref={(ref) => (terminal = ref)}
        scheme={look().terminalScheme}
        fontSize={look().fontSize}
        background={look().terminalBackground}
        class="h-36 rounded-lg border border-border"
      />
    </View>
  );
}

/** The picture behind the terminals. */
function BackgroundSetting() {
  const has = () => !!settings().appearance.terminalBackground;
  const pick = () =>
    attempt("没能设置背景图片", async () => {
      const [image] = await Picker.pickImages({ maxDimension: 2560 });
      if (image) await setTerminalBackground(URL.createObjectURL(image.file), image.file);
    });
  return (
    <Setting label="背景图片" note="图片上会盖一层底色，保证文字看得清。">
      <If when={has()}>
        <Button variant="ghost" onPress={() => attempt("没能去掉背景图片", () => setTerminalBackground(""))}>
          去掉
        </Button>
      </If>
      <Button variant="outline" iconStart={<Icon name="image" />} onPress={pick}>
        {has() ? "换一张" : "选择图片"}
      </Button>
    </Setting>
  );
}

const SCHEMES = terminalSchemes.map(({ id, name }) => ({ id, label: name }));

function Appearance() {
  const look = () => settings().appearance;
  /** One this version no longer has shows as the theme's, as the terminal draws it. */
  const scheme = () => (SCHEMES.some((s) => s.id === look().terminalScheme) ? look().terminalScheme : SCHEMES[0].id);
  const set = (patch: Partial<Settings["appearance"]>) => updateSettings("appearance", patch);
  return (
    <>
      <Section title="主题">
        <Setting label="深浅色" note="跟随系统时，Windows 切换深浅色会一起切换。">
          <Choices
            label="深浅色"
            value={look().theme}
            options={[
              { id: "system", label: "跟随系统" },
              { id: "light", label: "浅色" },
              { id: "dark", label: "深色" },
            ]}
            onChange={(id) => set({ theme: id as ThemeChoice })}
          />
        </Setting>
        <SwitchSetting
          label="使用 Windows 强调色"
          note="主要按钮和开关用 Windows 的强调色，默认是黑白。"
          checked={look().windowsAccent}
          onChange={(windowsAccent) => set({ windowsAccent })}
        />
      </Section>
      <Section title="窗口">
        <SwitchSetting
          label="关闭窗口后留在系统托盘"
          note="会话继续运行，点托盘图标重新打开。关掉后，关闭窗口就会退出。"
          checked={settings().general.minimizeToTray}
          onChange={(minimizeToTray) => updateSettings("general", { minimizeToTray })}
        />
      </Section>
      <Section title="终端" note="也可以在终端里按右键修改。">
        <TerminalPreview />
        <SelectSetting label="配色" value={scheme()} options={SCHEMES} onChange={(terminalScheme) => set({ terminalScheme })} />
        <Setting label="字号" note={`${look().fontSize} px`}>
          <Slider class="w-52 flex-none" min={FONT_SIZE_MIN} max={FONT_SIZE_MAX} value={look().fontSize} onChange={({ value }) => set({ fontSize: value as number })} />
        </Setting>
        <BackgroundSetting />
      </Section>
    </>
  );
}

function TerminalSettings() {
  const term = () => settings().terminal;
  const look = () => settings().appearance;
  const set = (patch: Partial<Settings["terminal"]>) => updateSettings("terminal", patch);
  const setLook = (patch: Partial<Settings["appearance"]>) => updateSettings("appearance", patch);
  return (
    <>
      <Section title="粘贴">
        <SwitchSetting label="粘贴多行文本前确认" checked={term().confirmMultilinePaste} onChange={(confirmMultilinePaste) => set({ confirmMultilinePaste })} />
      </Section>
      <Section title="会话" note="改动在下次连接时生效。">
        <SelectSetting label="字符编码" value={term().encoding} options={plainOptions(ENCODINGS)} onChange={(encoding) => set({ encoding })} />
        <SelectSetting label="终端类型（TERM）" value={term().term} options={plainOptions(TERM_TYPES)} onChange={(t) => set({ term: t })} />
        <NumberSetting label="回滚行数" note="超出后丢弃最早的输出。" value={term().scrollback} min={100} max={100000} onChange={(scrollback) => set({ scrollback })} />
      </Section>
      <Section title="响铃">
        <SelectSetting label="响铃时" value={term().bell} options={BELL_MODES} onChange={(bell) => set({ bell: bell as BellMode })} />
        <SwitchSetting label="后台标签收到响铃时提醒" checked={look().bellInBackgroundTabs} onChange={(bellInBackgroundTabs) => setLook({ bellInBackgroundTabs })} />
      </Section>
    </>
  );
}

/** The passwords Windows keeps for the app, forgotten one by one or all at once. */
function SavedPasswords() {
  void loadSavedCredentials();
  const list = () => savedCredentials() ?? [];
  return (
    <Section title="保存的密码" note="密码和私钥密码存放在 Windows 凭据管理器，只在这台电脑上有效，不会写进配置文件。">
      <If
        when={list().length > 0}
        else={<Text class="text-sm text-muted-foreground">{savedCredentials() === null ? "正在读取…" : "还没有保存任何密码。"}</Text>}
      >
        <View class="gap-1">
          <Each of={list()} key={(c) => c.account}>
            {(saved) => (
              <View class="min-h-9 flex-row items-center gap-3 rounded-lg px-3 hover:bg-muted/50">
                <Icon name={saved().kind === "password" ? "lock" : "key-round"} class="tint-muted-foreground" />
                <Text class="min-w-0 flex-1 truncate text-sm text-foreground">{saved().label}</Text>
                <Button variant="ghost" size="sm" onPress={() => attempt("没能忘记这个密码", () => forgetCredential(saved().account))}>
                  忘记
                </Button>
              </View>
            )}
          </Each>
        </View>
        <AlertDialog
          trigger={
            <Button variant="outline" class="self-start" iconStart={<Icon name="trash-2" />}>
              清除所有保存的密码
            </Button>
          }
        >
          <AlertDialogHeader>
            <AlertDialogTitle>清除所有保存的密码？</AlertDialogTitle>
            <AlertDialogDescription>下次连接时需要重新输入密码。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onPress={() => attempt("没能清除密码", forgetAllCredentials)}>
              清除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialog>
      </If>
    </Section>
  );
}

function Security() {
  const conn = () => settings().connection;
  const set = (patch: Partial<Settings["connection"]>) => updateSettings("connection", patch);
  const known = signal("");
  void KnownHosts.list().then(
    (list) => known.set(`保存了 ${list.length} 条指纹`),
    (e) => known.set(messageOf(e)),
  );
  return (
    <>
      <Section title="连接">
        <NumberSetting label="心跳间隔（秒）" note="防止空闲连接被防火墙断开。" value={conn().keepaliveSeconds} min={5} max={600} onChange={(keepaliveSeconds) => set({ keepaliveSeconds })} />
        <NumberSetting label="连接超时（秒）" value={conn().timeoutSeconds} min={3} max={120} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
        <SwitchSetting label="断线后自动重连" checked={conn().autoReconnect} onChange={(autoReconnect) => set({ autoReconnect })} />
      </Section>
      <Section title="主机指纹">
        <Setting label="已知主机" note={known()}>
          <Button variant="outline" onPress={() => go("known-hosts")}>
            管理
          </Button>
        </Setting>
        <Setting label="第一次连接未知主机时">
          <Choices
            label="第一次连接未知主机时"
            value={conn().unknownHostPolicy}
            options={[
              { id: "ask", label: "每次询问" },
              { id: "accept", label: "自动接受并记住" },
            ]}
            onChange={(id) => set({ unknownHostPolicy: id as UnknownHostPolicy })}
          />
        </Setting>
        <SwitchSetting label="指纹变更时阻止连接，等我确认" checked={conn().blockChangedHostKey} onChange={(blockChangedHostKey) => set({ blockChangedHostKey })} />
      </Section>
      <SavedPasswords />
    </>
  );
}

function ConfigData() {
  const dir = configDir();
  return (
    <Section title="配置数据" note="主机、命令片段和设置保存在下面的文件夹，不含密码。">
      <CodeLine>{dir}</CodeLine>
      <Button
        variant="outline"
        class="self-start"
        iconStart={<Icon name="folder-open" />}
        onPress={() => attempt("打不开文件夹", () => Dialogs.openPath(dir))}
      >
        打开所在文件夹
      </Button>
    </Section>
  );
}

const CONTENT: Record<SettingsSection, () => JSX.Element> = {
  appearance: () => <Appearance />,
  terminal: () => <TerminalSettings />,
  security: () => <Security />,
  keys: () => <ShortcutSettings />,
  data: () => <ConfigData />,
  about: () => <About />,
};

export function SettingsPage() {
  return (
    <View class="min-h-0 flex-1 flex-row">
      <View class="w-48 shrink-0 gap-3 border-r border-border p-3">
        <Text role="header" class="px-2 pt-2 text-xl font-semibold tracking-tight text-foreground">
          设置
        </Text>
        <Tabs orientation="vertical" value={settingsSection()} onChange={({ value }) => settingsSection.set(value as SettingsSection)}>
          <TabsList class="w-full bg-transparent p-0" accessibilityLabel="设置分类">
            {SECTIONS.map((s) => (
              <TabsTrigger value={s.id} iconStart={<Icon name={s.icon} />} class="min-h-8 px-2 selected:bg-muted">
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </View>
      <Each of={[settingsSection()]}>
        {(section) => (
          <Scroll class="min-w-0 flex-1" contentClass="px-8 py-6">
            <View class="w-full max-w-2xl gap-8">{CONTENT[section()]()}</View>
          </Scroll>
        )}
      </Each>
    </View>
  );
}
