/**
 * ViGEm 虚拟 Xbox 360 手柄（纯 Node，无 Python 依赖）
 * 走 koffi 直接调 ViGEmClient.dll，进程内维护一个手柄槽位。
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));

export const BUTTONS = {
  up: 0x0001,
  down: 0x0002,
  left: 0x0004,
  right: 0x0008,
  start: 0x0010,
  back: 0x0020,
  ls: 0x0040,
  rs: 0x0080,
  lb: 0x0100,
  rb: 0x0200,
  guide: 0x0400,
  a: 0x1000,
  b: 0x2000,
  x: 0x4000,
  y: 0x8000,
};

export const BUTTON_NAMES = Object.keys(BUTTONS);

const VIGEM_OK = 0x20000000;

const KOFFI_CANDIDATES = () => [
  'koffi',
  join(process.env.COOPANION_APP_ROOT || '', 'node_modules', 'koffi'),
  'D:/DSH/DSH-QQ/Coopanion/resources/app/node_modules/koffi',
];

const DLL_CANDIDATES = () => [
  join(HERE, '..', 'dll', 'ViGEmClient.dll'),
  'C:/Users/DELL/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/Lib/site-packages/vgamepad/win/vigem/client/x64/ViGEmClient.dll',
];

function loadKoffi() {
  const tried = [];
  for (const p of KOFFI_CANDIDATES()) {
    if (!p) continue;
    try {
      return require(p);
    } catch (err) {
      tried.push(`${p}: ${err.message}`);
    }
  }
  throw new Error(`找不到 koffi（${tried.join(' | ')}）`);
}

function findDll() {
  for (const p of DLL_CANDIDATES()) {
    if (p && existsSync(p)) return p;
  }
  throw new Error('找不到 ViGEmClient.dll');
}

const ZERO = () => ({
  wButtons: 0,
  bLeftTrigger: 0,
  bRightTrigger: 0,
  sThumbLX: 0,
  sThumbLY: 0,
  sThumbRX: 0,
  sThumbRY: 0,
});

/** 把 -1..1 的浮点映射到 int16 */
function stick(v) {
  const n = Math.max(-1, Math.min(1, Number(v) || 0));
  return Math.round(n * 32767);
}

/** 只定位 ViGEmClient.dll，不连驱动；给状态行用。 */
export function driverDllPath() {
  try {
    return findDll();
  } catch {
    return null;
  }
}

export class Pad {
  #log;
  #koffi = null;
  #lib = null;
  #f = null;
  #client = null;
  #target = null;
  #state = ZERO();
  #connectedAt = 0;

  constructor({ log } = {}) {
    this.#log = log || (() => {});
  }

  get connected() {
    return Boolean(this.#client && this.#target);
  }

  get state() {
    return { ...this.#state, connected: this.connected, connectedAt: this.#connectedAt };
  }

  ensure() {
    if (this.connected) return this;
    const koffi = loadKoffi();
    const dll = findDll();
    const lib = koffi.load(dll);
    const XUSB_REPORT = koffi.struct('XUSB_REPORT', {
      wButtons: 'uint16',
      bLeftTrigger: 'uint8',
      bRightTrigger: 'uint8',
      sThumbLX: 'int16',
      sThumbLY: 'int16',
      sThumbRX: 'int16',
      sThumbRY: 'int16',
    });
    const f = {
      alloc: lib.func('void *vigem_alloc()'),
      connect: lib.func('int vigem_connect(void *c)'),
      targetAlloc: lib.func('void *vigem_target_x360_alloc()'),
      targetAdd: lib.func('int vigem_target_add(void *c, void *t)'),
      update: lib.func('int vigem_target_x360_update(void *c, void *t, XUSB_REPORT r)'),
      targetRemove: lib.func('void vigem_target_remove(void *c, void *t)'),
      targetFree: lib.func('void vigem_target_free(void *t)'),
      disconnect: lib.func('void vigem_disconnect(void *c)'),
      free: lib.func('void vigem_free(void *c)'),
    };

    const client = f.alloc();
    if (!client) throw new Error('viGEm_alloc 失败');
    const rc = f.connect(client);
    if (rc !== VIGEM_OK) {
      f.free(client);
      throw new Error(`连不上 ViGEmBus（错误码 0x${rc.toString(16)}），先确认 ViGEmBus 驱动已装且服务在跑`);
    }
    const target = f.targetAlloc();
    const rc2 = f.targetAdd(client, target);
    if (rc2 !== VIGEM_OK) {
      f.disconnect(client);
      f.free(client);
      throw new Error(`插不进虚拟手柄（错误码 0x${rc2.toString(16)}），可能是四个槽位都占满了`);
    }

    this.#koffi = koffi;
    this.#lib = lib;
    this.#f = f;
    this.#client = client;
    this.#target = target;
    this.#connectedAt = Date.now();
    this.#log(`虚拟手柄已连接（${dll}）`);
    this.update({});
    return this;
  }

  /** 局部更新：buttons 数字掩码；lt/rt 0..1；lx/ly/rx/ry -1..1 */
  update(patch = {}) {
    this.ensure();
    const next = { ...this.#state };
    if (patch.buttons != null) next.wButtons = patch.buttons & 0xffff;
    if (patch.lt != null) next.bLeftTrigger = Math.round(Math.max(0, Math.min(1, patch.lt)) * 255);
    if (patch.rt != null) next.bRightTrigger = Math.round(Math.max(0, Math.min(1, patch.rt)) * 255);
    if (patch.lx != null) next.sThumbLX = stick(patch.lx);
    if (patch.ly != null) next.sThumbLY = stick(patch.ly);
    if (patch.rx != null) next.sThumbRX = stick(patch.rx);
    if (patch.ry != null) next.sThumbRY = stick(patch.ry);
    const rc = this.#f.update(this.#client, this.#target, next);
    if (rc !== VIGEM_OK) throw new Error(`更新手柄状态失败（错误码 0x${rc.toString(16)}）`);
    this.#state = next;
    return this.state;
  }

  /** 在已有状态上叠加按键，不松开其它键 */
  press(mask) {
    return this.update({ buttons: this.#state.wButtons | mask });
  }

  releaseButton(mask) {
    return this.update({ buttons: this.#state.wButtons & ~mask });
  }

  release() {
    if (!this.connected) return this.state;
    this.#state = ZERO();
    this.#f.update(this.#client, this.#target, this.#state);
    return this.state;
  }

  close() {
    if (!this.connected) return;
    try { this.release(); } catch { /* 忽略 */ }
    try { this.#f.targetRemove(this.#client, this.#target); } catch { /* 忽略 */ }
    try { this.#f.targetFree(this.#target); } catch { /* 忽略 */ }
    try { this.#f.disconnect(this.#client); } catch { /* 忽略 */ }
    try { this.#f.free(this.#client); } catch { /* 忽略 */ }
    this.#client = null;
    this.#target = null;
    this.#f = null;
    this.#lib = null;
    this.#state = ZERO();
    this.#log('虚拟手柄已断开');
  }
}
