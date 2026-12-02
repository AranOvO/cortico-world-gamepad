import { GamepadWorld } from '../src/world.js';

const logs = [];
const world = new GamepadWorld({
  cfg: { enabled: true, maxHoldMs: 3000, tapMs: 80, deadzone: 0.1 },
  log: { info: (m) => logs.push(m) },
});

await world.start();
const tools = world.tools();
const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
console.log('tools:', tools.map((t) => t.name).join(', '));

const status = await byName.pad_status.handler({});
console.log('status:', String(status).split('\n')[0]);

const tap = await byName.pad_tap.handler({ button: 'a', holdMs: 60 }, undefined);
console.log('tap:', tap);

const move = await byName.pad_move.handler({ x: 0, y: 1, ms: 300 }, undefined);
console.log('move:', move);

const look = await byName.pad_look.handler({ x: 0.8, y: 0, ms: 300 }, undefined);
console.log('look:', look);

const combo = await byName.pad_combo.handler(
  { steps: [{ button: 'a' }, { waitMs: 150 }, { move: true, y: 1, ms: 250 }], gapMs: 80 },
  undefined,
);
console.log('combo:', combo);

const st = world.state();
console.log('state:', JSON.stringify({ connected: st.connected, mask: st.mask, requested: st.requested }));

console.log('release:', await byName.pad_release.handler({}));

// 面板
const ui = world.webUi('zh');
console.log('panel:', ui.panels.map((p) => p.id).join(','), '| config keys:', Object.keys(ui.config[0].schema.properties).length);
console.log('invoke state:', JSON.stringify(world.invoke('console', 'state', [])).slice(0, 120));

await world.stop();
console.log('stopped; log lines:', logs.length);
