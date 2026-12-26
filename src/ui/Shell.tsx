// The window around every page: the sidebar (the pages and the saved hosts),
// and the title bar with the window's own buttons.
import { Image, type JSX, signal, Text, View, windowSize } from "nsh";
import { TitleBar } from "nsh/base";
import { type WindowControl, windowState } from "nsh/desktop";
import {
  ContextMenu,
  Icon,
  type IconName,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "tyray-nsh-ui";
import appIcon from "../assets/app-icon.png";
import { openHost } from "../store/actions";
import { go, page, type PageId } from "../store/app";
import { openNewHost } from "../store/dialogs";
import { groupedHosts, hasHosts } from "../store/hosts";
import { activeHostId, presenceOf } from "../store/presence";
import { activeSession, sessions } from "../store/sessions";
import { HostMenuItems } from "./HostMenu";
import { StatusDot } from "./parts";

/** From this window width the sidebar starts open; narrower, it is a column of icons until the user opens it. */
const SIDEBAR_OPEN_FROM = 1200;

const TITLE_BAR = "h-10 shrink-0";

function NavItem(props: { to: PageId; icon: IconName; label: string; badge?: number }) {
  const current = () => page() === props.to || (props.to === "workspace" && page() === "processes");
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={current()} iconStart={<Icon name={props.icon} />} tooltip={props.label} badge={props.badge} onPress={() => go(props.to)}>
        {props.label}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** The saved hosts by group; pressing one connects to it. */
function HostList() {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>已保存的主机</SidebarGroupLabel>
      <SidebarGroupAction accessibilityLabel="新建主机" onPress={openNewHost}>
        <Icon name="plus" />
      </SidebarGroupAction>
      <SidebarGroupContent>
        <Each of={groupedHosts("")} key={(g) => g.name}>
          {(group) => (
            <View>
              <If when={groupedHosts("").length > 1}>
                <Text class="px-2 pt-2 pb-1 text-xs text-muted-foreground">{group().name}</Text>
              </If>
              <SidebarMenu>
                <Each of={group().hosts} key={(h) => h.id}>
                  {(host) => (
                    <SidebarMenuItem>
                      <ContextMenu
                        popupClass="w-52"
                        trigger={
                          <SidebarMenuButton
                            testID={`sidebar-host:${host().name}`}
                            isActive={page() === "workspace" && activeHostId() === host().id}
                            iconStart={<StatusDot status={presenceOf(host().id).status} />}
                            onPress={() => openHost(host())}
                          >
                            {host().name}
                          </SidebarMenuButton>
                        }
                      >
                        <HostMenuItems host={host()} />
                      </ContextMenu>
                    </SidebarMenuItem>
                  )}
                </Each>
              </SidebarMenu>
            </View>
          )}
        </Each>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function AppSidebar() {
  const bar = useSidebar();
  return (
    <Sidebar collapsible="icon" accessibilityLabel="主导航">
      <TitleBar class={TITLE_BAR}>
        <View class={`flex-1 flex-row items-center gap-2 ${bar.open() ? "px-3" : "justify-center"}`}>
          <Image src={appIcon} accessible={false} class="size-5" />
          <If when={bar.open()}>
            <Text class="text-sm font-semibold text-sidebar-foreground">ShellRover</Text>
          </If>
        </View>
      </TitleBar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu class="gap-0.5">
            <NavItem to="hosts" icon="server" label="主机" />
            <If when={sessions().length > 0}>
              <NavItem to="workspace" icon="terminal" label="会话" badge={sessions().length} />
            </If>
            <NavItem to="keys" icon="key-round" label="密钥" />
            <NavItem to="known-hosts" icon="shield" label="已知主机" />
            <NavItem to="history" icon="clock" label="连接记录" />
          </SidebarMenu>
        </SidebarGroup>
        <If when={bar.open() && hasHosts()}>
          <HostList />
        </If>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem to="settings" icon="settings" label="设置" />
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

const CAPTIONS: { control: WindowControl; icon: IconName; label: string }[] = [
  { control: "minimize", icon: "minus", label: "最小化" },
  { control: "maximize", icon: "square", label: "最大化" },
  { control: "close", icon: "x", label: "关闭" },
];

/** One of the window's buttons: the system acts on it (`windowControl`), snap layouts included. */
function CaptionButton(props: { control: WindowControl; icon: IconName; label: string }) {
  const restores = () => props.control === "maximize" && windowState()?.mode === "maximized";
  const close = props.control === "close";
  return (
    <View
      role="button"
      accessibilityLabel={restores() ? "还原" : props.label}
      desktop={{ windowControl: props.control }}
      class={`group w-11.5 items-center justify-center self-stretch ${close ? "hover:bg-red-600" : "hover:bg-muted"}`}
    >
      <Icon
        name={restores() ? "copy" : props.icon}
        class={`${close ? "size-4 group-hover:tint-white" : "size-3.5"} ${windowState()?.focused === false ? "tint-muted-foreground" : "tint-foreground"}`}
      />
    </View>
  );
}

/** The bar over the page: moves the window, and holds its buttons. */
function Header() {
  const where = () => (page() === "workspace" || page() === "processes" ? activeSession()?.target : undefined);
  return (
    <TitleBar class={`${TITLE_BAR} border-b border-border`}>
      <View class="min-w-0 flex-1 flex-row items-center gap-2 self-stretch pl-2">
        <SidebarTrigger />
        <Text class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{where() ?? ""}</Text>
        <View class="flex-row self-stretch">
          {CAPTIONS.map((c) => (
            <CaptionButton control={c.control} icon={c.icon} label={c.label} />
          ))}
        </View>
      </View>
    </TitleBar>
  );
}

export function Shell(props: { children?: JSX.Element }) {
  /** What the user chose with the button; until then the window's width decides. */
  const chosen = signal<boolean | null>(null);
  return (
    // No shortcut of its own: Ctrl+B belongs to the shell (tmux).
    <SidebarProvider
      shortcut={null}
      open={chosen() ?? windowSize().width >= SIDEBAR_OPEN_FROM}
      onOpenChange={({ open }) => chosen.set(open)}
    >
      <AppSidebar />
      <SidebarInset>
        <Header />
        <View class="min-h-0 flex-1">{props.children}</View>
      </SidebarInset>
    </SidebarProvider>
  );
}
