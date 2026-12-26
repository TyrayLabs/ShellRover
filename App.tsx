// ShellRover entry: one window, its pages in the shell around them.
import { ErrorBoundary, mount, Storage, Text, type Point, View } from "nsh";
import { displays, Window } from "nsh/desktop";
import { Button, Toaster } from "tyray-nsh-ui";
import { followThemeSettings } from "./src/ui/theme";
import { followTraySetting, hideToTray, staysInTray } from "./src/ui/tray";
import { setEphemeral, setReadOnly } from "./src/services/persist";
import { page } from "./src/store/app";
import { loadAll } from "./src/store/boot";
import { sessions } from "./src/store/sessions";
import { wireSessions } from "./src/store/wiring";
import { Dialogs } from "./src/ui/Dialogs";
import { HistoryPage } from "./src/ui/pages/History";
import { HostsPage } from "./src/ui/pages/Hosts";
import { KeysPage } from "./src/ui/pages/Keys";
import { KnownHostsPage } from "./src/ui/pages/KnownHosts";
import { SettingsPage } from "./src/ui/pages/Settings";
import { Shell } from "./src/ui/Shell";
import { Shortcuts } from "./src/ui/Shortcuts";
import { Workspace } from "./src/ui/workspace/Workspace";

const atWorkspace = () => page() === "workspace" || page() === "processes";

/** What a page that failed shows in its place. */
function Failed(props: { error: unknown; onRetry: () => void }) {
  return (
    <View role="alert" class="flex-1 items-start gap-3 p-6">
      <Text class="text-base font-semibold text-foreground">这个页面出错了</Text>
      <Text class="select-text font-mono text-xs text-destructive">
        {String((props.error as Error)?.stack ?? props.error)}
      </Text>
      <Button onPress={props.onRetry}>重新显示</Button>
    </View>
  );
}

function App() {
  followThemeSettings();
  return (
    <View class="min-h-0 flex-1 bg-background">
      <Shell>
        <ErrorBoundary fallback={(error, reset) => <Failed error={error} onRetry={reset} />}>
          <If when={page() === "hosts"}>
            <HostsPage />
          </If>
          {/* The open sessions stay mounted on the other pages (hidden), so each terminal keeps its screen. */}
          <If when={sessions().length > 0}>
            <View class="min-h-0 flex-1" style={{ display: atWorkspace() ? "flex" : "none", flexDirection: "column" }}>
              <Workspace />
            </View>
          </If>
          <If when={page() === "keys"}>
            <KeysPage />
          </If>
          <If when={page() === "known-hosts"}>
            <KnownHostsPage />
          </If>
          <If when={page() === "history"}>
            <HistoryPage />
          </If>
          <If when={page() === "settings"}>
            <SettingsPage />
          </If>
        </ErrorBoundary>
      </Shell>
      <Dialogs />
      <Shortcuts />
      <Toaster />
    </View>
  );
}

/** Where a screenshot run (`dev.offscreen` in storage) opens its window: on
 * a display besides the primary one, else off every screen, so it never
 * covers the screen in use. */
function offscreenOrigin(): Point {
  const other = displays().find((d) => !d.primary);
  if (other) return { x: other.visibleBounds.origin.x + 40, y: other.visibleBounds.origin.y + 40 };
  return { x: -6000, y: 0 };
}

wireSessions();

// The saved config first, then the window.
void Promise.all([Storage.getItem("dev.ephemeral"), Storage.getItem("dev.readonly")])
  .then(([ephemeral, readOnly]) => {
    // Tests run on an empty config of their own and save nothing; a test
    // against a real server reads the user's own config and saves nothing.
    setEphemeral(!!ephemeral);
    setReadOnly(!!readOnly);
    return loadAll();
  })
  .catch((e) => console.error("读取配置失败", e))
  .then(() => Storage.getItem("dev.offscreen"))
  .then((offscreen) => {
    mount(() => {
      followTraySetting();
      return (
        <Window
          id="main"
          title="ShellRover"
          // No system frame: with one, Windows 10 draws a hard dark line along the
          // window's edges while it is not in front. The app draws its title bar
          // and caption buttons (Shell); the system still resizes it from its edges.
          frame="none"
          titleBar={{ style: "hidden", height: 40 }}
          // The system's shadow, as other apps have.
          shadow
          defaultSize={{ width: 1280, height: 800 }}
          minSize={{ width: 960, height: 640 }}
          defaultPosition={offscreen ? offscreenOrigin() : "center"}
          closeOnPress={!staysInTray()}
          onClosePress={hideToTray}
        >
          <App />
        </Window>
      );
    });
  });
