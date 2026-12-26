// What can be done with a saved host, the same in every place that lists it.
import { Clipboard } from "nsh";
import {
  ContextMenuCheckboxItem,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  Icon,
} from "tyray-nsh-ui";
import { sshCommand, type Host } from "../model/host";
import { openHost } from "../store/actions";
import { openEditHost } from "../store/dialogs";
import { duplicateHost, groups, moveHost, removeHost } from "../store/hosts";

/** The items of a host's menu, for a `ContextMenu` or a `DropdownMenu` alike. */
export function HostMenuItems(props: { host: Host }) {
  const host = () => props.host;
  return (
    <>
      <ContextMenuItem onSelect={() => openHost(host())}>
        <Icon name="terminal" />
        连接
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => openHost(host(), { newTab: true })}>
        <Icon name="plus" />
        在新标签中连接
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => openHost(host(), { filesOnly: true })}>
        <Icon name="folder-open" />
        只打开文件
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => openEditHost(host().id)}>
        <Icon name="pencil" />
        编辑…
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => duplicateHost(host().id)}>
        <Icon name="copy" />
        复制为新主机
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => void Clipboard.writeText(sshCommand(host()))}>
        <Icon name="code" />
        复制 ssh 命令
      </ContextMenuItem>
      <ContextMenuSub
        trigger={
          <>
            <Icon name="folder" />
            移到分组
          </>
        }
      >
        <Each of={groups()}>
          {(name) => (
            <ContextMenuCheckboxItem closeOnSelect checked={host().group === name()} onChange={() => moveHost(host().id, name())}>
              {name()}
            </ContextMenuCheckboxItem>
          )}
        </Each>
        <If when={groups().length > 0}>
          <ContextMenuSeparator />
        </If>
        <ContextMenuCheckboxItem closeOnSelect checked={!host().group} onChange={() => moveHost(host().id, "")}>
          不分组
        </ContextMenuCheckboxItem>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={() => removeHost(host().id)}>
        <Icon name="trash-2" />
        删除
      </ContextMenuItem>
    </>
  );
}
