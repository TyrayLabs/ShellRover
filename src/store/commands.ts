// What the command palette offers: the hosts, the app's actions and some
// settings, each with what choosing it does.
import type { IconName } from "tyray-nsh-ui";
import { openHost, openFiles } from "./actions";
import { go } from "./app";
import { openDialog, openNewHost } from "./dialogs";
import { hosts } from "./hosts";
import { sessions } from "./sessions";
import { settings, updateSettings } from "./settings";
import { startSync, toggleSplit } from "./terminal";
import { openSettings } from "./ui";

export type AppCommand = { id: string; label: string; group: string; icon: IconName; keywords?: string[]; shortcut?: string; run: () => void };

function hostCommands(): AppCommand[] {
  const byRecent = [...hosts()].sort((a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0));
  return byRecent.map((h) => ({
    id: `host:${h.id}`,
    label: `连接 ${h.name}`,
    group: "主机",
    icon: h.icon,
    keywords: [h.address, h.user, h.group],
    run: () => openHost(h),
  }));
}

function actionCommands(): AppCommand[] {
  const keys = settings().keybindings;
  const action = (id: string, label: string, icon: IconName, run: () => void, shortcut?: string): AppCommand => ({
    id,
    label,
    group: "操作",
    icon,
    shortcut: shortcut || undefined,
    run,
  });
  return [
    action("new-host", "新建主机", "plus", openNewHost, keys.newHost),
    action("quick-connect", "快速连接", "terminal", () => openDialog({ kind: "quickConnect" }), keys.quickConnect),
    action("keys", "管理密钥", "key-round", () => go("keys")),
    ...(sessions().length > 0
      ? [
          action("files", "打开远程文件", "folder-open", () => {
            openFiles();
            go("workspace");
          }),
        ]
      : []),
    ...(sessions().length > 1
      ? [
          action("split", "左右分屏", "panel-left", () => toggleSplit(), keys.split),
          action("sync", "同步输入到多个会话", "keyboard", startSync),
        ]
      : []),
  ];
}

function settingCommands(): AppCommand[] {
  const dark = settings().appearance.theme === "dark";
  return [
    {
      id: "toggle-theme",
      label: dark ? "切换到浅色主题" : "切换到深色主题",
      group: "设置",
      icon: dark ? "sun" : "moon",
      run: () => updateSettings("appearance", { theme: dark ? "light" : "dark" }),
    },
    { id: "font-size", label: "终端字号", group: "设置", icon: "settings", run: () => openSettings("appearance") },
  ];
}

/** Every command, the hosts first, the latest connected at the top. */
export const appCommands = (): AppCommand[] => [...hostCommands(), ...actionCommands(), ...settingCommands()];
