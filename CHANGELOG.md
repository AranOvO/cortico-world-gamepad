# 更新日志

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
