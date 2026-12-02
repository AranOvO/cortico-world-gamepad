# 手柄 · cortico-world-gamepad

给洛汐一个**虚拟 Xbox 360 手柄**。她能用它走位、转视角、按 A/B/X/Y 和扳机——在那些「只认真实手柄、屏蔽键鼠注入」的游戏里也能操作。

## 为什么要手柄

《明日方舟：终末地》这类游戏用 RawInput 读键鼠、还挂着 ACE。注入的 WASD 和裸鼠标移动会被丢弃（没有真实 HID 设备句柄），所以键鼠那套在游戏里几乎无效。
虚拟手柄走 ViGEmBus，系统当成真手柄交给游戏，游戏会切到手柄 UI——实测走位和视角都能用。

崩铁 PC 版不支持手柄、也不吃注入，所以这个 world 对它无效。

## 安装：有两步，缺一步就用不了

### 第一步：装 ViGEmBus 驱动（必须，且需要管理员权限 + 重启）

这是**额外依赖**，不是 npm 依赖，装扩展时不会自动装。没装驱动就没有虚拟手柄设备，`pad_status` 会报找不到 DLL 或连接失败。

- 本仓库已经带了安装包：[`driver/ViGEmBus_1.22.0_x64_x86_arm64.exe`](driver/ViGEmBus_1.22.0_x64_x86_arm64.exe)（6.0 MB，SHA-256 `89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a`）
- 双击运行 → 一路下一步 → **重启电脑**。
- 装没装成功：设备管理器里应出现 `Nefarius Virtual Gamepad Emulation Bus`；或者运行 `Get-PnpDevice -FriendlyName '*ViGEm*'`。
- 也可以去上游下最新版：<https://github.com/nefarius/ViGEmBus/releases>

Windows 10/11 x64 / x86 / ARM64 都支持。驱动是内核驱动，没签名的机器可能需要在测试模式下装。

### 第二步：装扩展本身

1. 把包放进扩展目录（或在 `extensions/package.json` 里用 `link:` 指过来）。
2. 在设置里启用「手柄」这个 World。
3. 第一次调用工具时会自动连上手柄槽位，面板里能看到 `已连上 ViGEmBus`。

包内自带 `dll/ViGEmClient.dll`，不用装 Python，也不依赖 vgamepad 的 Python 包。
2. 把包放进扩展目录（或用 link 挂进 `extensions/package.json`）。
3. 在设置里启用「手柄」这个 World。

包内自带 `dll/ViGEmClient.dll`，不用装 Python，也不依赖 vgamepad。

## 工具

| 工具 | 用途 |
| --- | --- |
| `pad_status` | 查看连接、当前按键、最近操作 |
| `pad_tap` | 轻按一个键（A 确认、B 返回…） |
| `pad_hold` | 按住一个键一段时间再松开 |
| `pad_move` | 左摇杆走位（y=1 向前） |
| `pad_look` | 右摇杆转视角（x=1 右转） |
| `pad_trigger` | 扣 LT/RT |
| `pad_combo` | 一次执行一串动作（最多 24 步） |
| `pad_release` | 全部松开，防卡键 |

## 配置

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | 关 | 启用后才有工具 |
| `maxHoldMs` | 15000 | 单键最长按住，超时自动松 |
| `tapMs` | 90 | 默认点按时长，游戏吃不到就调大 |
| `deadzone` | 0.08 | 摇杆死区，防漂移 |

## 已知限制

- 手柄需要占用一个 XInput 槽位；四个槽位都被占时会插不进去。
- 同一时间只能有一个进程持有这个虚拟手柄，请不要同时跑 `E:\虚拟手柄` 里的 Python 脚本。
- 工具都受「电脑操作」开关约束：设置里关掉电脑操作，这些工具会拒绝执行。
- 只支持 Windows。
