import { GamepadWorld } from './world.js';

export const GAMEPAD = {
  id: 'gamepad',
  label: '手柄',
  defaults: () => ({
    enabled: false,
    maxHoldMs: 15_000,
    tapMs: 90,
    deadzone: 0.08,
  }),
  create: (ctx) => new GamepadWorld(ctx),
};

export default GAMEPAD;
