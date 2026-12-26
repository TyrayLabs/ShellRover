// 设置 › 快捷键: every action's shortcut, each recorded in its own field.
import { signal, Text, View } from "nsh";
import { ShortcutInput } from "nsh/base";
import { Button, Icon, InputGroup, InputGroupAddon, InputGroupInput, toast } from "tyray-nsh-ui";
import { ACTION_GROUPS, ACTION_LABELS, actionUsing, DEFAULT_KEYBINDINGS, fromKeystroke, toKeystroke, type ActionId } from "../../model/keybindings";
import { settings, updateSettings } from "../../store/settings";
import { Section } from "./rows";

const bindings = () => settings().keybindings;

/** Gives `action` the shortcut `stroke` (none when empty), taking it from the action that had it. */
function rebind(action: ActionId, stroke: string) {
  const label = stroke ? fromKeystroke(stroke) : "";
  if (label === null) {
    toast({ id: "shortcut", type: "warning", title: "这个键不能单独用", description: "请和 Ctrl、Alt 一起按，或者用 F1 到 F12。" });
    return;
  }
  const next = { ...bindings(), [action]: label };
  const taken = label ? actionUsing(bindings(), label, action) : null;
  if (taken) next[taken] = "";
  updateSettings("keybindings", next);
  if (taken) toast({ id: "shortcut", title: `${label} 已改给「${ACTION_LABELS[action]}」`, description: `「${ACTION_LABELS[taken]}」现在没有快捷键。` });
}

export function ShortcutSettings() {
  const query = signal("");
  const shown = () => {
    const q = query().trim().toLowerCase();
    return ACTION_GROUPS.map((g) => ({
      name: g.name,
      actions: g.actions.filter((a) => !q || a.label.toLowerCase().includes(q) || bindings()[a.id].toLowerCase().includes(q)),
    })).filter((g) => g.actions.length > 0);
  };
  return (
    <>
      <View class="flex-row items-center gap-2">
        <InputGroup class="flex-1">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput accessibilityLabel="搜索快捷键" placeholder="按名称或按键搜索" value={query()} onChange={({ value }) => query.set(value)} />
        </InputGroup>
        <Button variant="outline" iconStart={<Icon name="rotate-ccw" />} onPress={() => updateSettings("keybindings", DEFAULT_KEYBINDINGS)}>
          恢复默认
        </Button>
      </View>
      <Text class="text-sm text-muted-foreground">点右边的格子，再按新的组合键。按退格键清除，按 Esc 结束。</Text>
      <Each of={shown()} key={(g) => g.name}>
        {(group) => (
          <Section title={group().name}>
            <View class="gap-2">
              <Each of={group().actions} key={(a) => a.id}>
                {(action) => (
                  <View class="flex-row items-center gap-3">
                    <Text class="flex-1 text-sm text-foreground">{action().label}</Text>
                    <ShortcutInput
                      accessibilityLabel={`${action().label}的快捷键`}
                      placeholder="未设置"
                      value={toKeystroke(bindings()[action().id]) ?? ""}
                      onChange={({ value }) => rebind(action().id, value)}
                      class="h-8 w-44 justify-center rounded-lg border border-input px-2.5 text-sm text-foreground outline-none data-empty:text-muted-foreground focus:border-ring focus:ring-3 focus:ring-ring/50 dark:bg-input/30"
                    />
                  </View>
                )}
              </Each>
            </View>
          </Section>
        )}
      </Each>
    </>
  );
}
