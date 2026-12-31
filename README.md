<div align="center">

<img src="src/assets/app-icon.png" width="128" alt="ShellRover 图标">

# ShellRover

**终端、文件传输、服务器监控，都在一个窗口里的 Windows SSH 客户端**

[![下载](https://img.shields.io/github/v/release/TyrayLabs/ShellRover?style=for-the-badge&label=%E4%B8%8B%E8%BD%BD&color=2997FF)](https://github.com/TyrayLabs/ShellRover/releases/latest)
![平台](https://img.shields.io/badge/平台-Windows-0078D4?style=for-the-badge)
![TypeScript](https://img.shields.io/badge/TypeScript-TSX-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2024-B7410E?style=for-the-badge&logo=rust&logoColor=white)
[![nsh](https://img.shields.io/badge/nsh-0.12-2997FF?style=for-the-badge)](https://nsh.dev/docs/)
[![许可证](https://img.shields.io/badge/许可证-Apache--2.0-2EA44F?style=for-the-badge)](LICENSE)

[✨ 功能](#features) ·
[🚀 快速开始](#quick-start) ·
[⌨️ 快捷键](#shortcuts) ·
[🧩 架构](#architecture) ·
[🛠️ 开发](#development)

</div>

---

<h2 id="features">✨ 功能</h2>

<table>
<tr>
<td width="420" valign="top">

### 🖥️ 终端

- 多标签、左右分屏
- 同一份输入同步到多个会话
- 常用命令存成片段，点一下发送
- 断线自动重连，保留已有输出
- 关闭窗口后留在系统托盘，会话继续运行
- 自选配色、字号和背景图片

</td>
<td width="420" valign="top">

### 📁 文件

- 上传、下载文件和整个文件夹
- 改名、改权限和所有者、打包压缩
- 重名时可以覆盖、跳过或都保留
- 文件面板跟随终端当前目录
- 把文件拖进终端，自动填入路径

</td>
</tr>
<tr>
<td width="420" valign="top">

### 📊 监控

- CPU、内存、网络和磁盘，每 3 秒刷新
- 进程可以搜索、按列排序
- 查看进程的工作目录和环境变量
- 右键结束进程，权限不够时可用 sudo

</td>
<td width="420" valign="top">

### 🔐 连接与安全

- 密码、私钥、SSH Agent、两步验证
- 通过跳板机连接
- 首次连接和指纹变更时默认先询问
- 密码存在 Windows 凭据管理器

</td>
</tr>
</table>

> [!NOTE]
> 监控数据读自服务器的 `/proc`，所以只支持 Linux 服务器。终端和文件传输没有这个限制。

<h2 id="quick-start">🚀 快速开始</h2>

到 [Releases](https://github.com/TyrayLabs/ShellRover/releases/latest) 下载最新版，任选一种：

- **安装版**（`setup.exe`）：只为当前用户安装，不需要管理员权限
- **免安装版**（`.zip`）：解压后运行 `ShellRover.exe`

需要 64 位的 Windows 10 1809 或更高版本。从 1.1.0 起，应用会提醒新版本，可以直接在应用里更新。

> [!TIP]
> 程序没有代码签名，第一次运行时 Windows 可能会弹出 SmartScreen 提示。每个版本的发布页都附有 SHA-256，可以用来核对文件。

打开后，点「新建主机」保存一台服务器；只想临时连一下，就按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd>，输入 `user@host:port`。

<h2 id="shortcuts">⌨️ 快捷键</h2>

| 快捷键 | 操作 | 快捷键 | 操作 |
| :-- | :-- | :-- | :-- |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | 命令面板 | <kbd>Ctrl</kbd> + <kbd>Tab</kbd> | 下一个标签 |
| <kbd>Ctrl</kbd> + <kbd>N</kbd> | 新建主机 | <kbd>Ctrl</kbd> + <kbd>W</kbd> | 关闭标签 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd> | 快速连接 | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> | 复制会话 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>D</kbd> | 左右分屏 | <kbd>Ctrl</kbd> + <kbd>J</kbd> | 显示或隐藏下方面板 |

都可以在「设置 › 快捷键」里改成自己习惯的组合。

<h2 id="architecture">🧩 架构</h2>

界面用 TSX 编写，由 [tyray-nsh-ui](https://github.com/TyrayLabs/tyray-nsh-ui) 组件搭成；SSH、SFTP 和凭据由 Rust 实现。

```mermaid
flowchart LR
    subgraph TSX
        UI["src/ui<br/>界面"] --> Store["src/store<br/>状态和操作"]
        Store --> Services["src/services<br/>配置和凭据读写"]
    end
    subgraph Rust["Rust · ext/shellrover-native"]
        SSH["SSH / SFTP"]
        Config["配置文件"]
        Cred["凭据"]
    end
    Store --> SSH
    Services --> Config
    Services --> Cred
    SSH <--> Server[("服务器")]
    Config <--> AppData[("%APPDATA%\ShellRover")]
    Cred <--> Vault[("Windows 凭据管理器")]
```

<details>
<summary><b>📂 目录结构</b></summary>

```text
App.tsx                    入口：窗口和页面切换
App.test.tsx               界面测试，用空白配置
src/
  model/                   数据类型和纯计算：主机、设置、快捷键、排序等
  services/                读写配置文件和系统凭据
  store/                   应用状态和操作：会话、文件、传输、监控、进程
  ui/                      界面
    Shell.tsx              窗口外壳：侧边栏、标题栏
    theme.ts               主题：深浅色、强调色、等宽字体
    pages/  settings/      主机、密钥、已知主机、连接记录、设置
    workspace/             会话：标签、终端、文件、命令片段、监控、进程、传输
    dialogs/               对话框
  assets/                  应用图标和 JetBrains Mono 字体
ext/shellrover-native/     Rust crate：SSH、SFTP、配置、凭据、系统对话框
release-notes/             每个版本的更新说明
scripts/release.ps1        发布脚本
```

</details>

<details>
<summary><b>💾 数据存放在哪里</b></summary>

| 内容 | 位置 |
| :-- | :-- |
| 主机、设置、命令片段、连接记录、密钥路径 | `%APPDATA%\ShellRover\*.json` |
| 信任的主机指纹 | `%APPDATA%\ShellRover\known_hosts`，不使用 `~/.ssh/known_hosts` |
| 密码和私钥密码 | Windows 凭据管理器，不写进配置文件 |

</details>

<h2 id="development">🛠️ 开发</h2>

先装好 [nsh](https://nsh.dev/docs/) 0.12.0 和 Rust（MSVC 工具链），然后从源码运行：

```sh
git clone https://github.com/TyrayLabs/ShellRover.git
cd ShellRover
nsh run
```

首次运行要编译 Rust 部分，需要等几分钟。

| 命令 | 作用 |
| :-- | :-- |
| `nsh run` | 打开开发版窗口。改 TSX 热更新，改 Rust 会重新构建并重启 |
| `nsh check` | `cargo check` 和 TypeScript 类型检查 |
| `nsh test` | Rust 单元测试、逻辑测试和界面测试（无头） |
| `nsh update tyray-nsh-ui` | 升级组件库，版本锁定在 `nsh.lock` |

Rust 导出给 TSX 的类型声明在首次构建后生成，位于 `.nsh/types/shellrover-native.d.ts`。

**约定**

- `src/model`、`src/services`、`src/store` 不引用 `src/ui`，换界面时不用改动它们。
- 界面统一用 tyray-nsh-ui 的组件和 Tailwind class。

> [!WARNING]
> 不要把服务器地址、密码或私钥写进代码和提交。

<details>
<summary><b>📦 发布新版本</b></summary>

1. 在 `nsh.json` 里改 `version`，并把 `build` 加 1
2. 写更新说明 `release-notes/<版本号>.md`，应用的更新窗口和发布页都会显示它
3. 提交并推送到 `main`，然后运行：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/release.ps1
```

脚本会依次运行测试、打包、给更新清单签名，确认后创建 GitHub Release。加上 `-DryRun` 可以只演练，不发布。

签名私钥不在仓库里，默认从 `~\.shellrover-keys\update.secret` 读取。没有它就不能发布在线更新。

</details>

## 💙 致谢

ShellRover 建立在这些开源项目之上：
[nsh](https://github.com/longbridge/nsh) ·
[tyray-nsh-ui](https://github.com/TyrayLabs/tyray-nsh-ui) ·
[russh](https://github.com/warp-tech/russh) ·
[russh-sftp](https://github.com/AspectUnk/russh-sftp) ·
[Lucide](https://github.com/lucide-icons/lucide) ·
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)（[SIL OFL 1.1](src/assets/fonts/OFL.txt)）

## 📄 许可证

Copyright 2026 TyrayLabs。本项目使用 [Apache License 2.0](LICENSE)。

内置的 JetBrains Mono 字体不在此范围内，使用 [SIL OFL 1.1](src/assets/fonts/OFL.txt)。
