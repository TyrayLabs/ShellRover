// Every dialog of the app, over whichever page shows: the one opened
// (`dialog`), else what the session in front asks.
import { computed, effect, signal, untracked } from "nsh";
import { CommandDialog, toast } from "tyray-nsh-ui";
import { toKeystroke } from "../model/keybindings";
import { appCommands } from "../store/commands";
import { closeDialog, dialog, openDialog, type AppDialog } from "../store/dialogs";
import { lastDeleted, undoDelete, UNDO_DELETE_MS } from "../store/hosts";
import { activeSession, pendingPaste } from "../store/sessions";
import { page } from "../store/app";
import { pendingUpload } from "../store/uploads";
import { watchForUpdates } from "../store/updates";
import { PasteConfirmDialog, UploadConflictDialog } from "./dialogs/Confirmations";
import { HostDialog } from "./dialogs/HostDialog";
import { SessionPrompt } from "./dialogs/SessionPrompt";
import { LogDialog, OwnerDialog, QuickConnectDialog, RenameTabDialog, SnippetDialog } from "./dialogs/SmallDialogs";
import { UpdateDialog } from "./dialogs/UpdateDialog";

function Palette() {
  const commands = computed(appCommands);
  const query = signal("");
  return (
    <CommandDialog
      open
      onOpenChange={closeDialog}
      class="sm:max-w-lg"
      placeholder="搜索主机、命令或设置"
      query={query()}
      onQueryChange={(e) => query.set(e.query)}
      items={commands().map((c) => ({ id: c.id, label: c.label, group: c.group, icon: c.icon, keywords: c.keywords, shortcut: c.shortcut ? toKeystroke(c.shortcut) : undefined }))}
      onSelect={({ id }) => commands().find((c) => c.id === id)?.run()}
    />
  );
}

function Opened(props: { d: AppDialog }) {
  const { d } = props;
  switch (d.kind) {
    case "palette":
      return <Palette />;
    case "quickConnect":
      return <QuickConnectDialog />;
    case "host":
      return <HostDialog id={d.id} />;
    case "snippet":
      return <SnippetDialog id={d.id} />;
    case "renameTab":
      return <RenameTabDialog sessionId={d.sessionId} />;
    case "log":
      return <LogDialog sessionId={d.sessionId} />;
    case "owner":
      return <OwnerDialog sessionId={d.sessionId} path={d.path} />;
    case "update":
      return <UpdateDialog />;
  }
}

const UNDO_TOAST = "undo-delete";

/** Deleting a host happens at once; a toast brings it back for a while. */
function offerUndo() {
  effect(() => {
    const deleted = lastDeleted();
    if (!deleted) return toast.close(UNDO_TOAST);
    toast({
      id: UNDO_TOAST,
      title: `已删除 ${deleted.host.name}`,
      description: `${UNDO_DELETE_MS / 1000} 秒内可撤销`,
      timeout: UNDO_DELETE_MS,
      action: { label: "撤销", onPress: undoDelete },
    });
  });
}

/** A newer version found on its own is offered in a toast, which stays until it is answered. */
function offerUpdates() {
  watchForUpdates((version) =>
    toast({
      id: "update",
      title: `有新版本 ${version}`,
      description: "可以现在更新，也可以稍后到「设置 › 关于」里更新。",
      timeout: null,
      action: { label: "查看", onPress: () => openDialog({ kind: "update" }) },
    }),
  );
}

export function Dialogs() {
  offerUndo();
  offerUpdates();
  // The same question stays the same dialog while the session's other state changes.
  const prompt = computed(() => (page() === "workspace" && !dialog() ? (activeSession()?.prompt ?? null) : null));
  return (
    <>
      <Each of={dialog() ? [dialog()!] : []}>{(d) => <Opened d={untracked(d)} />}</Each>
      <Each of={prompt() ? [prompt()!] : []}>{(p) => <SessionPrompt s={untracked(() => activeSession()!)} prompt={untracked(p)} />}</Each>
      <If when={pendingPaste()}>{() => <PasteConfirmDialog />}</If>
      <If when={pendingUpload()}>{() => <UploadConflictDialog />}</If>
    </>
  );
}
