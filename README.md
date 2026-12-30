[English](README.en.md) | **中文**

# StefMusic

StefMusic 是一个**本地优先**的桌面音乐播放器，界面是一台拟物黑胶唱机：唱盘、唱臂、点阵显示屏和扇形歌词视图。技术栈为 Tauri v2、一个轻量 Rust 音频引擎，以及零构建步骤的 HTML/CSS/ES 模块前端。界面以中文为主，内置中英切换。

本项目基于开源项目 [Stefaniio/StefMusic](https://github.com/Stefaniio/StefMusic) 修改而来，是它的**个人改进版**。上游那台唱机、那套播放器骨架、那些界面细节都出自原作者与上游贡献者之手，谨在此致谢。上游项目采用 MIT 许可，版权归原作者所有。

**本分支不提供任何二进制下载**——没有安装包，没有绿色版，也没有 Release 附件。它只作为作者个人的自用版本存在，发布形式仅有源码。要在本机使用，请按下面《从源码构建》一节自行编译。

<p align="center">
  <img src="app-icon.png" alt="StefMusic 应用图标" width="200">
</p>

## 应用图标

图标由本分支重制：哑光银灰金属质感，画面是一台黑胶唱机——黑色亮面唱片、纯红无字中心标签、镀铬唱臂与右上黑色转轴、左下扬声器开孔点阵。主图为 1024×1024，背景完全透明，主体铺满画布。

| 256 px | 128 px | 32 px |
|:---:|:---:|:---:|
| ![256](src-tauri/icons/128x128@2x.png) | ![128](src-tauri/icons/128x128.png) | ![32](src-tauri/icons/32x32.png) |

各尺寸独立渲染，小尺寸主动简化细节，避免由大图直接缩放导致的发糊。Windows 使用 `src-tauri/icons/icon.ico` 的 7 帧（16 / 24 / 32 / 48 / 64 / 128 / 256）。

## 本分支相对上游的改动

- **歌词修复**：逐字歌词的行内时间标签曾被当成正文渲染到界面；现改为在解析阶段统一剥离，并把逐字行合并为整句，`[mm:ss.xxx]` 与 `[mm:ss:xx]` 两种写法都兼容。
- **Windows 系统媒体控制**：接入 SMTC，系统音量弹窗、任务栏缩略图播放条和键盘媒体键都能控制播放，并显示标题、艺人、专辑、封面与播放进度。
- **播放时自动补全封面**：曲目缺少封面时，按当前歌词源（国内源优先）抓取并缓存到本地；**已有内嵌封面不会被覆盖**。
- **按专辑播放**：曲库载入后按专辑聚拢，专辑内按碟号、音轨号排序。未开启随机播放时，同一文件夹里的多张专辑不再交替跳播，「下一张 / 循环本专辑 / 播完停」三档也随之生效。
- **柜内顺序续播**：设置里新增「专辑播放范围」。同柜循环只在本柜子里按专辑顺序播，本柜播完回到本柜第一张，不会跳到别的柜子；跨柜顺序会一个柜子接着一个柜子，最后一柜播完回到第一柜；也可切回原来的全库顺序。空专辑（例如还没收藏歌曲的「我的喜欢」）自动跳过。
- **单曲 / 列表循环可选**：银色开关照旧只管「循环开 / 关」；开关左边那个循环箭头改成可点，在**单曲循环**和**列表循环**（本专辑内循环）之间切换，单曲时箭头右下角带一个小 `1` 角标。循环方式与列表界面的 U / C / P 保持同一个状态（点 C 等于「循环开 + 列表循环」），`stef.repeat` / `stef.repeatMode` / `stef.albumMode` 都会记住。
- **应用图标重制**：银灰金属质感、透明背景、主体铺满，详见上文。
- **Windows 打包工作流**：`.github/workflows/windows.yml` 用 Tauri 官方 CLI 产出 NSIS 安装包，无需在本地配置 Rust 与 Visual Studio 工具链。
- **媒体控制不再落盘日志**：SMTC 早期版本会写 `smtc.log` 诊断文件，现已移除。

## 界面预览

| 专辑柜 | 播放列表 |
|:---:|:---:|
| ![Cabinet](docs/screenshots/cabinet.png) | ![Playlist](docs/screenshots/list.png) |

![Fullscreen](docs/screenshots/fullscreen.png)

## 功能特性

- 转盘式播放：黑胶配色、唱臂、点阵显示屏和扇形歌词视图。
- 本地曲库扫描，支持多个音乐文件夹。
- 专辑柜：拖拽整理、排序、重命名、删除、多选，以及专门的整理模式。
- 播放列表视图：键盘导航、专辑封面和模糊专辑背景。
- 全局搜索：跨专辑柜曲目的检索，支持键盘导航。
- 收藏、播放统计、上次播放状态持久化，以及用户数据导入导出。
- 内置皮肤：深色、白色、胡桃木、银色。
- 中文 / 英文界面切换。
- 可选的在线歌词，来源为 LRCLIB、lyrics.ovh 和 vkeys。
- 可选的 GPU 加速设置：核显上 GPU 合成会占用可观的共享内存，关闭可降低占用。
- 关闭应用后窗口尺寸会被记住。

## 支持的音频格式

曲库扫描目前识别这些扩展名：

```text
mp3  flac  wav  ogg  m4a  aac  opus
```

实际解码支持要窄一些：

| 格式 | 状态 |
|---|---|
| MP3 | 支持 |
| FLAC | 支持 |
| WAV / PCM / ADPCM | 常见文件支持 |
| OGG Vorbis | 支持 |
| AAC（ADTS `.aac`） | 支持 |
| M4A | 仅扫描，MP4 demuxer 当前未启用 |
| Opus | 仅扫描，未内置 Opus 解码器 |

WAV / OGG 容器里的少见编码可能放不出来。文件出现在曲库里却无法播放，属于已知限制，不是界面故障。

## 从源码构建

### 前置条件

- Windows 10/11
- Rust stable，MSVC 工具链
- Visual Studio Build Tools / C++ 工作负载
- Node.js 18+ 与 pnpm
- WebView2 运行时

### 浏览器预览

```bash
node serve.mjs --port 4310
```

打开 `http://127.0.0.1:4310`。加 `?nofx` 关闭动画，加 `?skin=dark|white|walnut|silver` 预览皮肤。

### 桌面端开发

```bash
pnpm dlx @tauri-apps/cli@2 dev
```

### Windows 安装包

```bash
pnpm dlx @tauri-apps/cli@2 build --bundles nsis
```

安装包输出在：

```text
src-tauri/target/release/bundle/nsis/
```

NSIS 配置使用 `installMode: "perMachine"`，安装需要管理员授权（UAC）。

### macOS 构建

macOS 构建需在 Mac 或 macOS 的 GitHub Actions 运行器上进行，产出 Intel + Apple Silicon 通用 DMG：

```bash
npx --yes @tauri-apps/cli@2 build --bundles dmg --target universal-apple-darwin
```

仓库内含 macOS 构建工作流（`.github/workflows/macos.yml`），可从 Actions 页手动触发，并把 `.dmg` 作为 artifact 上传。

### Linux 构建

Linux 构建建议在 Linux（或 Ubuntu 的 GitHub Actions 运行器）上进行。先安装 WebKitGTK、libappindicator、librsvg、patchelf 和 ALSA 开发包，然后：

```bash
npx --yes @tauri-apps/cli@2 build --bundles deb,appimage
```

Linux 打包的验证程度低于 Windows 与 macOS。自行构建出的产物**默认没有代码签名**，Windows 可能在首次运行时弹出 SmartScreen 提示。

## 数据存放位置

安装目录对普通用户只读时，运行时数据存放在：

```text
%LOCALAPPDATA%\StefMusic
```

macOS 下存放在 `~/Library/Application Support/StefMusic`；Linux 下存放在 `$XDG_DATA_HOME/StefMusic` 或 `~/.local/share/StefMusic`。

## 隐私

StefMusic 没有任何遥测，也不会把音乐文件上传到任何地方。默认情况下，曲库路径、收藏、统计和偏好都留在你自己的电脑上。

可选的在线歌词会把当前曲目的标题与艺人发送给你选择的歌词服务商，细节见 [PRIVACY.md](PRIVACY.md)。

## 已知限制

- M4A 的解复用和 Opus 解码尚未完成，相关文件会被扫描到曲库里但可能放不出声。
- Linux 支持未经验证，仓库目前也不发布经过测试的 Linux 构建。
- 系统托盘最小化在 Windows 11 上仍是实验特性：新的托盘图标可能被放进任务栏隐藏图标区（`^`），而非可见的托盘区域。
- 应用是单窗口 Tauri 应用，`main.js` 体量偏大，欢迎进一步重构。
- 当前是早期的 `0.1.1` 版本，不是稳定的 1.x 发布。
- 本分支不提供二进制，因此也没有代码签名流程。

## 致谢

- 上游项目 [Stefaniio/StefMusic](https://github.com/Stefaniio/StefMusic) 及其作者与贡献者，本项目的一切基础都来自他们。
- Tauri、Symphonia、rodio、lofty、image、rfd 以及 Rust 生态。
- 演示音频与封面由 `tools/` 下的脚本生成。

## 许可

MIT，见 [LICENSE](LICENSE)。本项目保留上游的原始版权声明。

第三方依赖声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
