# 更新日志

## 0.1.10

面板换成手柄形态。

- 试界面用 SVG 画成一张 Xbox 手柄轮廓（两侧握把、肩部隆起）：肩键 LB/RB、扳机 LT/RT、十字键、ABXY、中间三个小键，点哪个按哪个。
- 两个摇杆可以拖：左拖走位（pad_move）、右拖转视角（pad_look），松开自动回中。
- 真实按下状态会跟着按键掩码高亮。

## 0.1.3

补齐肩键与扳机。

- `pad_tap` / `pad_hold` 的按键参数现在也收 `lt` / `rt`：传扳机就按到底，和按别的键写法一致。
- `pad_trigger` 支持指定深度（0..1）与时长，适合油门、加速、瞄准。
- 面板试按键加了 LB / RB / LT / RT 四个按钮。
- 环境提示词补上肩键与扳机的用途。

## 0.1.2

- 环境提示词：删掉一条只对作者本机成立的说明（与本地 Python 脚本争手柄槽位），其余不变。

## 0.1.1

- 环境提示词：新增 `src/ENV_PROMPT.md` 与 `envPromptVars()`，把手柄用法、分寸、装不上时怎么办写进前缀，她不用猜工具怎么用。
- 驱动安装包随包发布：`driver/ViGEmBus_1.22.0_x64_x86_arm64.exe`（ViGEmBus v1.22.0，SHA-256 `89220a78…`）。
- README 重写安装章节：明确这是**两步安装**，驱动必须手动装并重启。
- 市场标签：`game`、`external-setup`（标明需要额外安装）。

## 0.1.0

- 首个版本：虚拟 Xbox 360 手柄（ViGEmBus + koffi，纯 Node）。
- 工具：pad_status / pad_tap / pad_hold / pad_move / pad_look / pad_trigger / pad_combo / pad_release。
- 面板：连接状态、按键掩码、摇杆读数、试按键、最近操作。
- 受「电脑操作」开关约束；结束或进程退出自动松开与断开。
