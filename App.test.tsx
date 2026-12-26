// `nsh test` runs this headless, after the crate's `cargo test`: the app on
// an empty config of its own (`dev.ephemeral`: nothing is read or saved).
import { expect, open, test } from "nsh/test";

/** A desktop-sized window (tests open phone-sized by default). */
const DESKTOP = { width: 1280, height: 800, platform: "windows" } as const;

const fresh = () => open("./App.tsx", { storage: { "dev.ephemeral": "1" }, ...DESKTOP });
type App = Awaited<ReturnType<typeof fresh>>;

/** Goes to a page by its item in the sidebar. */
const nav = (app: App, name: string) => app.press(`role:navigation >> role:button[/^${name}/]`);
const shows = (app: App, text: string) => app.texts().some((t) => t.includes(text));

/** Quick connects to a port nothing listens on, so the session fails at once (no server needed). */
async function connectNowhere(app: App) {
  await app.keyboard.press("ctrl+shift+t");
  await app.type("连接到", "root@127.0.0.1:1");
  await app.submit("连接到");
  await app.waitUntil(() => app.texts().includes("连接失败"));
}

async function withSession() {
  const app = await fresh();
  await connectNowhere(app);
  return app;
}

/** A saved host of its own, named `name` (no password: SSH Agent). */
async function withHost(name = "test-box") {
  const app = await fresh();
  await app.press("role:button[新建主机]");
  await app.type("主机地址", "10.0.9.9");
  await app.type("用户名", "deploy");
  await app.type("显示名称", name);
  await app.press("SSH Agent");
  await app.press("role:switch");
  await app.press("role:button[保存]");
  return app;
}

test("opens on the welcome page, the window's own buttons at its top right", async () => {
  const app = await fresh();
  expect(app.texts()).toContain("连接你的每一台服务器");
  for (const label of ["最小化", "最大化", "关闭"]) expect(app.count(`label:${label}`)).toBe(1);
  const close = app.layout("label:关闭")!;
  expect(close.x + close.width).toBe(1280);
  expect(close.y).toBe(0);
});

test("quick connect explains an address it cannot read", async () => {
  const app = await fresh();
  await app.press("role:button[快速连接]");
  await app.type("连接到", "not-an-address");
  await app.submit("连接到");
  expect(app.texts()).toContain("格式是 user@host 或 user@host:端口");
});

test("a new host is checked, saved and listed in place of the welcome", async () => {
  const app = await fresh();
  await app.press("role:button[新建主机]");
  await app.press("保存并连接");
  expect(app.texts()).toContain("请填写主机地址");
  expect(app.texts()).toContain("请填写用户名");

  await app.type("主机地址", "10.0.9.9");
  await app.clear("端口");
  await app.type("端口", "70000");
  await app.type("用户名", "deploy");
  await app.type("显示名称", "test-box");
  await app.press("SSH Agent");
  await app.press("保存并连接");
  expect(app.texts()).toContain("端口在 1–65535 之间");

  await app.clear("端口");
  await app.type("端口", "2222");
  // Saved without connecting: the test has no server.
  await app.press("role:switch");
  await app.press("role:button[保存]");
  expect(app.texts()).not.toContain("连接你的每一台服务器");
  expect(app.count("id:host:test-box")).toBe(1);
  expect(app.count("id:sidebar-host:test-box")).toBe(1);
  expect(app.texts()).toContain("10.0.9.9:2222");
  expect(app.texts()).toContain("从未连接");

  await app.type("搜索主机", "nothing-like-it");
  expect(app.texts()).toContain("没有找到「nothing-like-it」");
  expect(app.count("id:host:test-box")).toBe(0);
});

test("a host's menu offers its actions, and moving it to a group", async () => {
  const app = await withHost();
  await app.rightClick("id:host:test-box");
  expect(shows(app, "复制 ssh 命令")).toBe(true);
  await app.press("移到分组");
  expect(shows(app, "不分组")).toBe(true);
});

test("deleting a host offers to undo it", async () => {
  const app = await withHost();
  await app.rightClick("id:host:test-box");
  await app.press("role:menuitem[删除]");
  expect(app.count("id:host:test-box")).toBe(0);
  expect(app.texts()).toContain("已删除 test-box");
  await app.press("撤销");
  expect(app.count("id:host:test-box")).toBe(1);
});

test("a session that fails says so over its terminal, which keeps what it showed while another page is open", async () => {
  const app = await withSession();
  const terminal = () => app.texts().filter((t) => t.includes("127.0.0.1:1"));
  const before = terminal();
  expect(before.length).toBeGreaterThan(0);
  await nav(app, "设置");
  await nav(app, "会话");
  expect(terminal()).toEqual(before);
  expect(app.texts()).toContain("连接失败");
  await app.press("查看日志");
  expect(app.texts()).toContain("127.0.0.1 的连接日志");
});

test("tabs are copied, renamed, dragged before another and closed with a middle click", async () => {
  const app = await withSession();
  await app.rightClick("id:tab:127.0.0.1");
  await app.press("复制会话");
  await app.waitUntil(() => app.count("id:tab:127.0.0.1") === 2);
  await app.rightClick("id:tab:127.0.0.1 >> nth=1");
  await app.press("重命名标签");
  await app.clear("名称");
  await app.type("名称", "second");
  await app.press("role:button[保存]");
  const x = (name: string) => app.layout(`id:tab:${name}`)!.x;
  expect(x("127.0.0.1")).toBeLessThan(x("second"));
  await app.drag("id:tab:second", "id:tab:127.0.0.1");
  expect(x("second")).toBeLessThan(x("127.0.0.1"));
  await app.press("id:tab:second", { button: "middle" });
  expect(app.count("id:tab:second")).toBe(0);
  expect(app.count("id:tab:127.0.0.1")).toBe(1);
  // The last one closed: back to the hosts.
  await app.press("label:关闭 127.0.0.1");
  expect(app.texts()).toContain("连接你的每一台服务器");
});

test("the panel under the terminal shows files or snippets, and folds", async () => {
  const app = await withSession();
  expect(app.texts()).toContain("还没有远程文件");
  await app.press("role:tab[命令片段]");
  await app.press("新建片段");
  await app.type("名称", "看负载");
  await app.type("命令", "uptime");
  await app.press("role:button[保存]");
  expect(app.texts()).toContain("看负载");
  const terminal = app.layout("label:终端区域")!.height;
  await app.press("label:收起下方面板");
  expect(app.texts()).not.toContain("看负载");
  expect(app.layout("label:终端区域")!.height).toBeGreaterThan(terminal);
  await app.press("role:button[命令片段]");
  expect(app.texts()).toContain("看负载");
});

test("the terminal finds text in its output, and Escape closes that", async () => {
  const app = await withSession();
  await app.press("label:127.0.0.1 的终端 >> nth=1");
  await app.keyboard.press("ctrl+shift+f");
  await app.type("在127.0.0.1 的终端查找", "127.0.0.1");
  await app.waitUntil(() => app.texts().some((t) => /^[1-9]\d* 处$/.test(t)));
  await app.keyboard.press("escape");
  expect(app.count("label:在127.0.0.1 的终端查找")).toBe(0);
});

test("the terminal's menu changes its scheme and size, which the settings then have", async () => {
  const app = await withSession();
  await app.rightClick("label:127.0.0.1 的终端 >> nth=1");
  for (const item of ["复制全部", "查找", "清空缓存", "字号", "配色", "设置背景图片"]) expect(shows(app, item)).toBe(true);
  await app.press("role:menuitem[/^配色/]");
  await app.press("role:menuitemradio[/Dracula/]");
  await app.press("label:127.0.0.1 的终端 >> nth=1");
  await app.keyboard.press("ctrl+=");
  await nav(app, "设置");
  expect(shows(app, "Dracula")).toBe(true);
  expect(app.texts()).toContain("15 px");
});

test("Ctrl+K opens the palette on every page; its commands run", async () => {
  const app = await fresh();
  for (const page of ["密钥", "已知主机", "连接记录", "设置", "主机"]) {
    await nav(app, page);
    await app.keyboard.press("ctrl+k");
    expect(shows(app, "切换到深色主题")).toBe(true);
    await app.keyboard.press("escape");
    expect(shows(app, "切换到深色主题")).toBe(false);
  }
  await app.keyboard.press("ctrl+k");
  await app.press("切换到深色主题");
  await app.keyboard.press("ctrl+k");
  expect(shows(app, "切换到浅色主题")).toBe(true);
});

test("the pages open: keys, known hosts and history, empty in a fresh app", async () => {
  const app = await fresh();
  await nav(app, "密钥");
  expect(app.texts()).toContain("应用里还没有密钥");
  await nav(app, "已知主机");
  expect(shows(app, "在本应用里确认过的服务器指纹")).toBe(true);
  await nav(app, "连接记录");
  expect(app.texts()).toContain("还没有连接过任何主机");
});

test("settings keep what is changed; the terminal's preview takes the scheme chosen", async () => {
  const app = await fresh();
  await nav(app, "设置");
  const background = () => app.viewStyle("id:terminal-preview-screen")?.backgroundColor;
  await app.waitUntil(() => shows(app, "个文件没有提交"));
  await app.press("label:配色");
  await app.press("Dracula");
  expect(background()).toBe("#282a36ff");
  await app.press("role:tab[终端]");
  await app.press("role:switch[粘贴多行文本前确认]");
  await app.press("role:tab[外观]");
  await app.press("role:tab[终端]");
  expect(app.accessibility("role:switch[粘贴多行文本前确认]")?.checked).toBe("false");
});

test("closing the window leaves the app in the tray, its session as it was; it comes back when started again", async () => {
  const app = await withSession();
  const visible = () => app.window("main").state()?.visible;
  expect(visible()).toBe(true);
  await app.window("main").pressClose();
  expect(app.quit()).toBe(false);
  expect(visible()).toBe(false);
  await app.reopen();
  expect(visible()).toBe(true);
  expect(app.texts()).toContain("连接失败");
  expect(app.count("id:tab:127.0.0.1")).toBe(1);
});

test("with the tray turned off, closing the window quits", async () => {
  const app = await fresh();
  await nav(app, "设置");
  await app.press("role:switch[关闭窗口后留在系统托盘]");
  await app.window("main").pressClose();
  expect(app.quit()).toBe(true);
});

test("the about page tells this build's facts and copies them", async () => {
  const app = await fresh();
  await nav(app, "设置");
  await app.press("role:tab[关于]");
  const texts = app.texts();
  expect(texts.some((t) => /^版本 \d+\.\d+\.\d+ · /.test(t))).toBe(true);
  expect(texts.some((t) => /^russh \d+\.\d+\.\d+/.test(t))).toBe(true);
  await app.press("复制版本信息");
  expect(app.texts()).toContain("已复制");
  expect(app.clipboard()).toContain("ShellRover 版本 ");
});

test("the about page offers updates, which a development build cannot take", async () => {
  const app = await fresh();
  await nav(app, "设置");
  await app.press("role:tab[关于]");
  expect(app.texts()).toContain("开发版不能在线更新。");
  expect(app.enabled("role:button[检查更新]")).toBe(false);
  await app.press("role:switch[自动检查更新]");
  expect(app.accessibility("role:switch[自动检查更新]")?.checked).toBe("false");
});

test("the transfers button opens its list", async () => {
  const app = await withSession();
  await app.press("label:传输");
  expect(shows(app, "没有传输。")).toBe(true);
});

// Every page fits the window at any size it can take: nothing pushes past
// its right or bottom edge.
const WINDOW_SIZES = [[960, 640], [1035, 640], [1280, 800], [1600, 900]] as const;

async function fitsAtEverySize(app: App, where: string) {
  for (const [w, h] of WINDOW_SIZES) {
    await app.setViewport(w, h);
    const close = app.layout("label:关闭")!;
    const bar = app.layout("label:主导航")!;
    expect(`${where} ${w}x${h}: ${close.x + close.width}x${bar.y + bar.height}`).toBe(`${where} ${w}x${h}: ${w}x${h}`);
  }
}

test("every page fits the window at every size", async () => {
  const app = await fresh();
  await fitsAtEverySize(app, "欢迎页");
  for (const page of ["密钥", "已知主机", "连接记录", "设置"]) {
    await nav(app, page);
    await fitsAtEverySize(app, page);
  }
  await fitsAtEverySize(await withHost(), "主机");
  await fitsAtEverySize(await withSession(), "会话");
});
