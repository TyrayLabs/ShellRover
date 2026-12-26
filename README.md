# ShellRover

桌面 SSH 客户端：终端、文件传输、服务器监控。基于 [nsh](https://nsh.dev/docs/) 0.11，界面是 TSX，用 [tyray-nsh-ui](https://github.com/TyrayLabs/tyray-nsh-ui) 组件库搭成；底层能力放在 Rust 里（`ext/shellrover-native`）。

```text
App.tsx                      入口：窗口和页面切换
App.test.tsx                 界面测试（无头，用空白配置）
src/model/                   数据类型和纯计算：主机、设置、快捷键、排序等
src/services/                读写配置文件和 Windows 凭据
src/store/                   应用状态和操作：会话、文件、传输、监控、进程
src/ui/                      界面，全部用 tyray-nsh-ui 的组件和 Tailwind class
  theme.ts                   主题（深浅色、强调色、等宽字体）
  Shell.tsx                  窗口外壳：侧边栏、标题栏
  pages/ settings/           主机、密钥、已知主机、连接记录、设置
  workspace/                 会话：标签、终端、文件、命令片段、监控、进程、传输
  dialogs/                   对话框
src/assets/                  应用图标和 JetBrains Mono（SIL OFL 1.1，许可证见 OFL.txt）
ext/shellrover-native/       Rust crate：SSH、SFTP、配置、凭据、系统对话框
.server-tests/               要开真实窗口或连真实服务器的测试，不随 nsh test 运行
```

`src/store`、`src/model`、`src/services` 不引用 `src/ui`，换界面时不用动。

## 开发

需要 nsh 0.11、Rust（MSVC 工具链），推荐 [huacnlee/cargo](https://github.com/huacnlee/cargo)。

```sh
nsh run       # 开发版窗口，TSX 热更新；改 Rust 会重新构建并重启
nsh check     # cargo check + TypeScript 类型检查
nsh test      # Rust 单元测试 + 逻辑测试 + 界面测试（无头）
```

- 升级组件库：`nsh update tyray-nsh-ui`。版本锁定在 `nsh.lock`。
- 首次构建后，Rust 导出的类型声明在 `.nsh/types/shellrover-native.d.ts`。
- 各页面截图：`nsh test --target windows --headless .server-tests/pages.test.tsx`，图片在 `.shots/new`。
- 连真实服务器检查（只读，用最近连接过的已保存主机）：`nsh test --target windows --headless .server-tests/real-server.test.tsx`。
- 不要把服务器地址、密码或私钥写进代码和提交。
