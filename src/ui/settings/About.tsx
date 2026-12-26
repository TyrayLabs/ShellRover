// 设置 › 关于: this build's facts, what changed, and the open source work in it.
import { appInfo, Image, openUrl, Text, View } from "nsh";
import { shellInfo } from "nsh/updater";
import { AppInfo } from "shellrover-native";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Icon, Item, ItemContent, ItemDescription, ItemTitle } from "tyray-nsh-ui";
import appIcon from "../../assets/app-icon.png";
import { factRows, factsText, OPEN_SOURCE, versionLine, type BuildFacts } from "../../model/about";
import { CHANGELOG } from "../../model/changelog";
import { foundIn, isBusy, updateText } from "../../model/update";
import { openDialog } from "../../store/dialogs";
import { settings, updateSettings } from "../../store/settings";
import { checkUpdates, updateState } from "../../store/updates";
import { CopyButton, Fact } from "../parts";
import { Section, Setting, SwitchSetting } from "./rows";

function buildFacts(): BuildFacts {
  const app = appInfo();
  return {
    version: app.version ?? "1.0.0",
    development: app.development,
    builtAt: AppInfo.builtAt(),
    commit: AppInfo.commit(),
    modified: AppInfo.modified(),
    nsh: shellInfo().nshVersion,
    russh: AppInfo.russhVersion(),
    system: AppInfo.system(),
  };
}

/** Looking for a newer version, and the one found. */
function Updates(props: { development: boolean }) {
  const found = () => foundIn(updateState());
  const check = async () => {
    if (await checkUpdates()) openDialog({ kind: "update" });
  };
  return (
    <Section title="在线更新">
      <Setting label="新版本" note={props.development ? "开发版不能在线更新。" : updateText(updateState())}>
        <If
          when={found()}
          else={
            <Button variant="outline" disabled={props.development || isBusy(updateState())} onPress={() => void check()}>
              检查更新
            </Button>
          }
        >
          <Button onPress={() => openDialog({ kind: "update" })}>查看更新</Button>
        </If>
      </Setting>
      <SwitchSetting
        label="自动检查更新"
        note="启动时和之后每天检查一次，只提醒，不会自动安装。"
        checked={settings().general.checkUpdates}
        onChange={(checkUpdates) => updateSettings("general", { checkUpdates })}
      />
    </Section>
  );
}

export function About() {
  const facts = buildFacts();
  return (
    <>
      <View class="flex-row items-center gap-4">
        <Image src={appIcon} accessible={false} class="size-14" />
        <View class="min-w-0 flex-1 gap-0.5">
          <Text class="text-base font-semibold text-foreground">ShellRover</Text>
          <Text class="text-sm text-muted-foreground">桌面 SSH 客户端：终端、文件传输、服务器监控</Text>
          <Text class="text-xs text-muted-foreground">{versionLine(facts)}</Text>
        </View>
        <CopyButton value={factsText(facts)} label="复制版本信息" />
      </View>
      <Updates development={facts.development} />
      <Section title="版本信息">
        <View class="gap-2">
          {factRows(facts).map((r) => (
            <Fact label={r.label} value={r.value} mono />
          ))}
        </View>
      </Section>
      <Section title="更新内容">
        <Accordion defaultValue={[CHANGELOG[0].date]}>
          {CHANGELOG.map((entry) => (
            <AccordionItem value={entry.date}>
              <AccordionTrigger>{entry.date}</AccordionTrigger>
              <AccordionContent>
                <View class="gap-1">
                  {entry.changes.map((change) => (
                    <Text class="text-sm text-muted-foreground">{`· ${change}`}</Text>
                  ))}
                </View>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Section>
      <Section title="开源组件">
        <View class="gap-2">
          {OPEN_SOURCE.map((item) => (
            <Item variant="outline" size="xs" class="flex-nowrap" onPress={() => void openUrl(item.url)}>
              <ItemContent>
                <ItemTitle>{item.name}</ItemTitle>
                <ItemDescription>{`${item.use} · ${item.license}`}</ItemDescription>
              </ItemContent>
              <Icon name="external-link" class="tint-muted-foreground" label={`打开 ${item.name} 的网页`} />
            </Item>
          ))}
        </View>
      </Section>
    </>
  );
}
