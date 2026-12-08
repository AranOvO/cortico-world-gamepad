/**
 * Gamepad — a Coopanion World that gives the pet a real Xbox 360 pad.
 *
 * Why a pad instead of keyboard/mouse: games that read raw HID input (or run an
 * anti-cheat) drop injected keyboard/mouse events, but accept a virtual pad.
 * The pad is created through ViGEmBus, so the game sees a genuine controller.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUTTONS, BUTTON_NAMES, Pad, driverDllPath } from './vigem.js';

const ID = 'gamepad';
const DEFAULT_MAX_HOLD_MS = 15_000;
const MIN_MAX_HOLD_MS = 500;
const MAX_MAX_HOLD_MS = 60_000;
const CALL_MAX_MS = 10_000;
const MAX_STEPS = 24;

/** 模板走绝对路径：前缀组装直接读它。 */
const ENV_PROMPT_FILE = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));

const TOOL_NAMES = [
  'pad_status',
  'pad_tap',
  'pad_hold',
  'pad_move',
  'pad_look',
  'pad_trigger',
  'pad_combo',
  'pad_release',
];

const BUTTON_ENUM = [...BUTTON_NAMES];
// 扳机不是按键，但让 pad_tap / pad_hold 也能直接收 lt/rt，写起来和别的键一样。
const TRIGGER_ENUM = ['lt', 'rt'];
const ACTION_ENUM = [...BUTTON_NAMES, ...TRIGGER_ENUM];
const BUTTON_DOC = '"a","b","x","y","lb","rb","start","back","ls","rs","up","down","left","right","guide"';

function pause(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

function clamp(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, v));
}

export class GamepadWorld {
  constructor(ctx) {
    this.id = ID;
    this.ctx = ctx;
    this.cfg = ctx?.cfg ?? {};
    this.pad = null;
    this.lastOps = [];
    this.lastError = null;
    this.requested = 0;
    this.released = 0;
    this.exitHook = false;
  }

  /* ---------- lifecycle ---------- */

  async start() {
    this.installExitHook();
  }

  async stop() {
    try {
      this.pad?.close();
    } catch {
      // 进程要走，能做的只有这么多
    }
    this.pad = null;
  }

  envPromptVars() {
    const status = this.#padStatusLine();
    return {
      'gamepad.status': status,
      'gamepad.maxHoldSec': String(Math.round(this.maxHoldMs() / 1000)),
      'gamepad.tapMs': String(Math.round(this.tapMs())),
      'gamepad.deadzone': String(this.deadzone()),
    };
  }

  /** 环境提示词里那一行状态：连没连、驱动在哪、配置多少。 */
  #padStatusLine() {
    const hold = Math.round(this.maxHoldMs() / 1000);
    const tap = Math.round(this.tapMs());
    const dz = this.deadzone();
    const base = `点按时长 ${tap}ms，最长按住 ${hold} 秒，摇杆死区 ${dz}。`;
    const dll = driverDllPath();
    if (!dll) {
      return `状态：找不到 ViGEmClient.dll，手柄用不了。让用户装 ViGEmBus 驱动（安装包在本包 driver/ 里），装完重启电脑。${base}`;
    }
    const connected = this.pad?.connected ? '已连接' : '未连接（第一次动手柄时自动连）';
    return `状态：${connected}，驱动 ${dll}。${base}`;
  }

  #log(kind, message) {
    const line = `[${new Date().toISOString()}] ${kind} ${message}`;
    this.lastOps.unshift(line);
    if (this.lastOps.length > 40) this.lastOps.length = 40;
    try {
      this.ctx?.log?.info?.(`gamepad: ${message}`);
    } catch {
      // 日志失败不影响动作
    }
  }

  installExitHook() {
    if (this.exitHook) return;
    this.exitHook = true;
    process.once('exit', () => {
      try {
        this.pad?.close();
      } catch {
        // 最后一刻，忽略
      }
    });
  }

  /* ---------- config ---------- */

  maxHoldMs() {
    return clamp(this.cfg?.maxHoldMs, MIN_MAX_HOLD_MS, MAX_MAX_HOLD_MS, DEFAULT_MAX_HOLD_MS);
  }

  tapMs() {
    return clamp(this.cfg?.tapMs, 20, 800, 90);
  }

  deadzone() {
    return clamp(this.cfg?.deadzone, 0, 0.9, 0.08);
  }

  /** 与 keyhold 同一道闸：电脑操作关着就不动 */
  permissionProblem() {
    try {
      const botDir = this.ctx?.botDir;
      if (!botDir) return null;
      const config = JSON.parse(readFileSync(join(botDir, 'config.json'), 'utf8'));
      const cua = config?.worlds?.['desktop-pet']?.cua;
      if (!cua) return null;
      if (cua.enabled !== true) {
        return '电脑操作现在是关闭的：先在设置里打开「电脑操作」，再让我动手柄。';
      }
      if (cua.control === false) {
        return '电脑操作现在只允许看屏幕、不允许操作：先在设置里允许操作，再让我动手柄。';
      }
      return null;
    } catch {
      return null;
    }
  }

  ensurePad() {
    if (!this.pad) this.pad = new Pad({ log: (m) => this.#log('pad', m) });
    this.pad.ensure();
    return this.pad;
  }

  #maskOf(button) {
    if (!button) return 0;
    const name = String(button).toLowerCase();
    const mask = BUTTONS[name];
    if (!mask) throw new Error(`没有这个键：${button}（可用：${BUTTON_ENUM.join('/')}）`);
    return mask;
  }

  /** 左右摇杆的一次连续推动，结束后回中 */
  async #stick(which, x, y, ms, signal) {
    const pad = this.ensurePad();
    const patch = which === 'right' ? { rx: x, ry: y } : { lx: x, ly: y };
    pad.update(patch);
    await pause(ms, signal);
    pad.update(which === 'right' ? { rx: 0, ry: 0 } : { lx: 0, ly: 0 });
  }

  /* ---------- operations ---------- */

  async tap(button, holdMs, signal) {
    if (TRIGGER_ENUM.includes(button)) {
      const r = await this.trigger(button, 1, holdMs, signal);
      return { button, ms: r.ms, trigger: true };
    }
    const pad = this.ensurePad();
    const mask = this.#maskOf(button);
    const ms = clamp(holdMs, 20, CALL_MAX_MS, this.tapMs());
    pad.press(mask);
    await pause(ms, signal);
    pad.releaseButton(mask);
    this.requested += 1;
    this.#log('tap', `${button} ${ms}ms`);
    return { button, ms };
  }

  async hold(button, ms, signal) {
    if (TRIGGER_ENUM.includes(button)) {
      const dur = clamp(ms, 20, this.maxHoldMs(), 800);
      const r = await this.trigger(button, 1, dur, signal);
      return { button, ms: r.ms, capped: dur < ms, trigger: true };
    }
    const pad = this.ensurePad();
    const mask = this.#maskOf(button);
    const cap = this.maxHoldMs();
    const dur = clamp(ms, 20, cap, 800);
    pad.press(mask);
    this.requested += 1;
    this.#log('hold', `${button} ${dur}ms`);
    await pause(dur, signal);
    pad.releaseButton(mask);
    this.#log('release', `${button}`);
    return { button, ms: dur, capped: dur < ms };
  }

  async stick(which, x, y, ms, signal) {
    const dz = this.deadzone();
    const nx = Math.abs(x) < dz ? 0 : x;
    const ny = Math.abs(y) < dz ? 0 : y;
    const dur = clamp(ms, 50, CALL_MAX_MS, 500);
    this.requested += 1;
    this.#log(which === 'right' ? 'look' : 'move', `x=${nx.toFixed(2)} y=${ny.toFixed(2)} ${dur}ms`);
    await this.#stick(which, nx, ny, dur, signal);
    return { which, x: nx, y: ny, ms: dur };
  }

  async trigger(side, value, ms, signal) {
    const pad = this.ensurePad();
    const key = side === 'rt' ? 'rt' : 'lt';
    const v = clamp(value, 0, 1, 1);
    const dur = clamp(ms, 20, CALL_MAX_MS, 300);
    pad.update({ [key]: v });
    await pause(dur, signal);
    pad.update({ [key]: 0 });
    this.requested += 1;
    this.#log('trigger', `${key} ${v} ${dur}ms`);
    return { side: key, value: v, ms: dur };
  }

  /** steps: [{button?, holdMs?, waitMs?, move?/look?, x?, y?, ms?, trigger?, value?}] */
  async combo(steps, gapMs, signal) {
    const list = Array.isArray(steps) ? steps.slice(0, MAX_STEPS) : [];
    if (!list.length) throw new Error('combo 至少要一步');
    const done = [];
    for (const step of list) {
      if (signal?.aborted) break;
      if (step?.button) {
        const ms = clamp(step.holdMs, 20, CALL_MAX_MS, this.tapMs());
        await this.tap(step.button, ms, signal);
        done.push(`${step.button}:${ms}ms`);
      } else if (step?.move || step?.look) {
        const which = step.look ? 'right' : 'left';
        const ms = clamp(step.ms, 50, CALL_MAX_MS, 400);
        await this.stick(which, clamp(step.x, -1, 1, 0), clamp(step.y, -1, 1, 0), ms, signal);
        done.push(`${which}:${ms}ms`);
      } else if (step?.trigger) {
        const ms = clamp(step.ms, 20, CALL_MAX_MS, 300);
        await this.trigger(step.trigger, clamp(step.value, 0, 1, 1), ms, signal);
        done.push(`${step.trigger}:${ms}ms`);
      }
      const wait = clamp(step?.waitMs, 0, CALL_MAX_MS, gapMs == null ? 120 : gapMs);
      if (wait > 0) await pause(wait, signal);
    }
    return done;
  }

  release() {
    const pad = this.ensurePad();
    pad.release();
    this.released += 1;
    this.#log('release-all', '');
    return pad.state;
  }

  tools() {
    const gate = () => this.permissionProblem();
    const fail = (text) => ({ text, failed: true });

    return [
      {
        name: 'pad_status',
        description:
          'Check whether the virtual gamepad is connected, which buttons are down now, and what the last few pad operations were. Costs nothing; call it before playing a game if unsure.',
        tags: ['read'],
        parameters: { type: 'object', properties: {} },
        handler: async () => {
          let st = null;
          let err = null;
          try {
            st = this.ensurePad().state;
          } catch (error) {
            err = error instanceof Error ? error.message : String(error);
          }
          const lines = [
            st ? `手柄：已连接（槽位在 ${new Date(st.connectedAt).toLocaleTimeString('zh-CN')} 建立）` : `手柄：未连接${err ? `（${err}）` : ''}`,
            st ? `当前按键掩码：0x${st.wButtons.toString(16)}，左摇杆 ${st.sThumbLX},${st.sThumbLY}，右摇杆 ${st.sThumbRX},${st.sThumbRY}` : '',
            `本世界累计：按下 ${this.requested} 次、松开全部 ${this.released} 次`,
            this.lastOps.length ? `最近：${this.lastOps.slice(0, 3).join(' / ')}` : '最近：还没有操作',
          ].filter(Boolean);
          return lines.join('\n');
        },
      },
      {
        name: 'pad_tap',
        description: `Press one gamepad button briefly and let go: A confirm, B back, X/Y actions, LB/RB, Start menu, D-pad. Buttons: ${BUTTON_DOC}. Use it to interact with game UI; it does not touch the keyboard or mouse.`,
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            button: { type: 'string', enum: ACTION_ENUM, description: '要按的键；肩键 lb/rb 也是按键，扳机 lt/rt 会按到底' },
            holdMs: { type: 'integer', minimum: 20, maximum: 10000, description: '按住多久，默认 90ms；菜单里的长按用 pad_hold' },
          },
          required: ['button'],
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const r = await this.tap(args?.button, args?.holdMs, signal);
            return r.trigger ? `${r.button.toUpperCase()} 按到底 ${r.ms}ms。` : `按了 ${r.button}（${r.ms}ms）。`;
          } catch (error) {
            return fail(`按键失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_hold',
        description: `Hold one button down for a while, then release it automatically: running, charging, holding a menu entry. Max ${Math.round(DEFAULT_MAX_HOLD_MS / 1000)}s by default. For continuous walking use pad_move instead.`,
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            button: { type: 'string', enum: ACTION_ENUM, description: '要按住的键；lb/rb 肩键、lt/rt 扳机都可以' },
            ms: { type: 'integer', minimum: 20, maximum: 60000, description: '按住时长，默认 800ms' },
          },
          required: ['button'],
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const r = await this.hold(args?.button, args?.ms, signal);
            return r.trigger
              ? `${r.button.toUpperCase()} 按到底 ${r.ms}ms 后松开${r.capped ? '（超过上限，已截断）' : ''}。`
              : `按住 ${r.button} ${r.ms}ms 后松开${r.capped ? `（超过上限，已截断）` : ''}。`;
          } catch (error) {
            return fail(`按住失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_move',
        description:
          'Push the left stick for a while to walk: y=1 forward, y=-1 back, x=1 right, x=-1 left. The stick returns to centre when the call ends. Typical call: {"x":0,"y":1,"ms":1200} walks forward 1.2s.',
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            x: { type: 'number', minimum: -1, maximum: 1, description: '左右，-1..1' },
            y: { type: 'number', minimum: -1, maximum: 1, description: '前后，-1..1' },
            ms: { type: 'integer', minimum: 50, maximum: 10000, description: '推多久，默认 500ms' },
          },
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const r = await this.stick('left', clamp(args?.x, -1, 1, 0), clamp(args?.y, -1, 1, 0), args?.ms, signal);
            return `左摇杆 (${r.x}, ${r.y}) 推了 ${r.ms}ms。`;
          } catch (error) {
            return fail(`移动失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_look',
        description:
          'Push the right stick for a while to turn the camera: x=1 turns right, x=-1 left, y=1 looks down, y=-1 up. The stick returns to centre when the call ends.',
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            x: { type: 'number', minimum: -1, maximum: 1, description: '水平，-1..1，正为右转' },
            y: { type: 'number', minimum: -1, maximum: 1, description: '垂直，-1..1，正为下转' },
            ms: { type: 'integer', minimum: 50, maximum: 10000, description: '推多久，默认 400ms' },
          },
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const r = await this.stick('right', clamp(args?.x, -1, 1, 0), clamp(args?.y, -1, 1, 0), args?.ms, signal);
            return `右摇杆 (${r.x}, ${r.y}) 推了 ${r.ms}ms。`;
          } catch (error) {
            return fail(`转视角失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_trigger',
        description: 'Pull the left or right trigger (LT/RT) to a given depth for a while: drive, sprint, aim, or the trigger shortcuts some games use. Use 1 for a full pull; pad_tap/pad_hold also accept "lt"/"rt".',
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            side: { type: 'string', enum: ['lt', 'rt'], description: '扳机' },
            value: { type: 'number', minimum: 0, maximum: 1, description: '按到多深，默认 1' },
            ms: { type: 'integer', minimum: 20, maximum: 10000, description: '按多久，默认 300ms' },
          },
          required: ['side'],
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const r = await this.trigger(args?.side, args?.value, args?.ms, signal);
            return `${r.side.toUpperCase()} 按到 ${Math.round(r.value * 100)}%，${r.ms}ms。`;
          } catch (error) {
            return fail(`扳机失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_combo',
        description: `Run several pad steps in one call, so a short sequence does not need five round trips. Each step is one of: {"button":"a","holdMs":90}, {"move":true,"x":0,"y":1,"ms":1200}, {"look":true,"x":0.6,"y":0,"ms":300}, {"trigger":"rt","value":1,"ms":250}; optional {"waitMs":200} between steps. Max ${MAX_STEPS} steps.`,
        tags: ['act'],
        parameters: {
          type: 'object',
          properties: {
            steps: {
              type: 'array',
              maxItems: MAX_STEPS,
              items: {
                type: 'object',
                properties: {
                  button: { type: 'string', enum: BUTTON_ENUM },
                  holdMs: { type: 'integer', minimum: 20, maximum: 10000 },
                  move: { type: 'boolean', description: '用左摇杆（走路）' },
                  look: { type: 'boolean', description: '用右摇杆（转视角）' },
                  x: { type: 'number', minimum: -1, maximum: 1 },
                  y: { type: 'number', minimum: -1, maximum: 1 },
                  ms: { type: 'integer', minimum: 20, maximum: 10000 },
                  trigger: { type: 'string', enum: ['lt', 'rt'] },
                  value: { type: 'number', minimum: 0, maximum: 1 },
                  waitMs: { type: 'integer', minimum: 0, maximum: 10000 },
                },
                additionalProperties: false,
              },
              description: '按顺序执行的步骤',
            },
            gapMs: { type: 'integer', minimum: 0, maximum: 2000, description: '每步之间默认停顿，默认 120ms' },
          },
          required: ['steps'],
        },
        handler: async (args, signal) => {
          const why = gate();
          if (why) return fail(why);
          try {
            const done = await this.combo(args?.steps, args?.gapMs, signal);
            return done.length ? `做完 ${done.length} 步：${done.join(' → ')}。` : '没有执行任何步骤。';
          } catch (error) {
            return fail(`组合失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
      {
        name: 'pad_release',
        description: 'Let go of everything the virtual pad is holding. Use it as the panic button when a key seems stuck.',
        tags: ['act'],
        parameters: { type: 'object', properties: {} },
        handler: async () => {
          try {
            this.release();
            return '手柄所有键已松开，摇杆回中。';
          } catch (error) {
            return fail(`松开失败：${error instanceof Error ? error.message : String(error)}`);
          }
        },
      },
    ];
  }

  /* ---------- web UI ---------- */

  webUi(language = 'zh') {
    const en = language === 'en';
    const connected = Boolean(this.pad?.connected);
    return {
      label: en ? 'Gamepad' : '手柄',
      lamps: [
        {
          label: en ? 'Pad' : '手柄',
          state: connected ? 'online' : 'offline',
          hint: connected ? (en ? 'connected' : '已连上 ViGEmBus') : (en ? 'not connected yet' : '还没连，第一次动手柄时自动连'),
        },
      ],
      badges: [
        { label: en ? 'Tools' : '工具', value: String(TOOL_NAMES.length), tone: 'off' },
        { label: en ? 'Holds' : '按键', value: String(this.requested), tone: connected ? 'on' : 'off' },
      ],
      panels: [{ id: 'console', title: en ? 'Virtual pad' : '虚拟手柄', description: en ? 'Test buttons here.' : '在这里试按键。', getMethods: ['state'] }],
      promptDocs: [
        {
          key: `worlds.${ID}.envPrompt`,
          title: en ? 'Environment prompt' : '环境提示词',
          description: en ? 'How the pad tools work and when not to use them.' : '手柄工具怎么用、什么时候别用。',
          path: ENV_PROMPT_FILE,
          role: 'envPrompt',
          vars: [
            { name: 'gamepad.status', description: en ? 'Connection and limits' : '连接状态与限制' },
            { name: 'gamepad.maxHoldSec', description: en ? 'Longest hold in seconds' : '最长按住秒数' },
            { name: 'gamepad.tapMs', description: en ? 'Default tap length' : '默认点按时长' },
            { name: 'gamepad.deadzone', description: en ? 'Stick deadzone' : '摇杆死区' },
          ],
        },
      ],
      config: [this.#configGroup(language)],
      invoke: (panel, method, args) => this.invoke(panel, method, args),
    };
  }

  #configGroup(language) {
    const en = language === 'en';
    return {
      id: `world:${ID}`,
      owner: `world:${ID}`,
      schema: {
        type: 'object',
        title: en ? 'Gamepad' : '手柄',
        properties: {
          [`worlds.${ID}.enabled`]: {
            type: 'boolean',
            title: en ? 'Enable' : '启用',
            description: en ? 'Give the pet the pad tools.' : '把虚拟手柄工具交给桌宠。',
            'x-hot': true,
          },
          [`worlds.${ID}.maxHoldMs`]: {
            type: 'integer',
            title: en ? 'Max hold' : '最长按住',
            minimum: MIN_MAX_HOLD_MS,
            maximum: MAX_MAX_HOLD_MS,
            'x-suffix': 'ms',
            'x-hot': true,
            description: en ? 'A held button releases itself after this long.' : '单个键最长按住多久，超时自动松开。',
          },
          [`worlds.${ID}.tapMs`]: {
            type: 'integer',
            title: en ? 'Tap length' : '点按时长',
            minimum: 20,
            maximum: 800,
            'x-suffix': 'ms',
            description: en ? 'How long a tap is held by default.' : '默认点按按多久，游戏吃不到就调大。',
          },
          [`worlds.${ID}.deadzone`]: {
            type: 'number',
            title: en ? 'Deadzone' : '死区',
            minimum: 0,
            maximum: 0.9,
            'x-scale': 100,
            description: en ? 'Stick values below this count as zero.' : '摇杆小于这个值当作 0，防漂移。',
          },
        },
      },
    };
  }

  async invoke(panel, method, args) {
    if (panel !== 'console') throw new Error(`没有这个面板：${panel}`);
    if (method === 'state') return this.state();
    if (method === 'tap') return this.tap(args?.[0], args?.[1]);
    if (method === 'move') return this.stick('left', Number(args?.[0]) || 0, Number(args?.[1]) || 0, Number(args?.[2]) || 500);
    if (method === 'look') return this.stick('right', Number(args?.[0]) || 0, Number(args?.[1]) || 0, Number(args?.[2]) || 400);
    if (method === 'release') return this.release();
    throw new Error(`没有这个方法：${method}`);
  }

  state() {
    let st = null;
    let err = null;
    try {
      st = this.ensurePad().state;
    } catch (error) {
      err = error instanceof Error ? error.message : String(error);
    }
    return {
      connected: Boolean(st),
      error: err,
      mask: st ? st.wButtons : 0,
      lx: st ? st.sThumbLX : 0,
      ly: st ? st.sThumbLY : 0,
      rx: st ? st.sThumbRX : 0,
      ry: st ? st.sThumbRY : 0,
      requested: this.requested,
      lastOps: this.lastOps.slice(0, 12),
      maxHoldMs: this.maxHoldMs(),
      tapMs: this.tapMs(),
      deadzone: this.deadzone(),
    };
  }
}
