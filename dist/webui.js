/* 手柄面板：原生 DOM 画一个 Xbox 手柄，按钮可直接点，摇杆可拖 */
const CSS = `
.wgp-wrap{display:flex;flex-direction:column;gap:14px;font-size:13px}
.wgp-card{border:1px solid var(--line,#2b2b2b);border-radius:10px;padding:14px 16px;background:var(--card,#141414)}
.wgp-title{font-size:14px;font-weight:600;margin:0 0 10px}
.wgp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
.wgp-kv{display:flex;flex-direction:column;gap:2px}
.wgp-k{opacity:.6;font-size:12px}
.wgp-v{font-size:18px;font-variant-numeric:tabular-nums}
.wgp-log{font-family:ui-monospace,Consolas,monospace;font-size:12px;white-space:pre-wrap;opacity:.8;max-height:150px;overflow:auto}
.wgp-err{color:#e5534b}
.wgp-hint{opacity:.55;font-size:12px;margin-top:10px}

.wgp-pad{position:relative;width:560px;max-width:100%;height:352px;margin:2px auto 0;user-select:none;-webkit-user-select:none}
.wgp-body{position:absolute;left:0;top:0;width:560px;height:352px;z-index:1;pointer-events:none}
.wgp-body svg{display:block;width:100%;height:100%}

.wgp-key{position:absolute;display:flex;align-items:center;justify-content:center;cursor:pointer;
  color:#dfe3ea;font-size:13px;font-weight:600;transition:transform .06s ease, background .12s ease, box-shadow .12s ease;
  background:linear-gradient(180deg,#2b3039,#1e2229);border:1px solid #363b45;box-shadow:0 2px 0 #0c0e11}
.wgp-key:hover{background:linear-gradient(180deg,#333945,#22262d)}
.wgp-key:active,.wgp-lit{transform:translateY(1px);box-shadow:none;
  background:linear-gradient(180deg,#3f7bd8,#2f5fae);border-color:#5a94ef;color:#fff}
.wgp-key:disabled{opacity:.5;cursor:default}
.wgp-key,.wgp-stick,.wgp-dpad,.wgp-mid,.wgp-abxy{z-index:2}

.wgp-shoulder{border-radius:12px;height:26px}
.wgp-trigger{border-radius:10px 10px 12px 12px;height:30px;font-size:12px}

.wgp-face{border-radius:50%;width:46px;height:46px;font-size:15px}
.wgp-abxy{position:absolute;left:372px;top:88px;width:96px;height:96px}
.wgp-abxy .wgp-key{position:absolute;width:38px;height:38px;font-size:13px}
.wgp-abxy .y{left:29px;top:0}
.wgp-abxy .x{left:0;top:29px}
.wgp-abxy .b{left:58px;top:29px}
.wgp-abxy .a{left:29px;top:58px}

.wgp-dpad{position:absolute;left:111px;top:179px;width:78px;height:78px}
.wgp-dpad .wgp-key{position:absolute;width:26px;height:26px;border-radius:6px;font-size:11px}
.wgp-dpad .up{left:26px;top:0}
.wgp-dpad .left{left:0;top:26px}
.wgp-dpad .right{left:52px;top:26px}
.wgp-dpad .down{left:26px;top:52px}

.wgp-mid{position:absolute;left:246px;top:84px;display:flex;gap:10px;align-items:center}
.wgp-mid .wgp-key{position:static;width:34px;height:24px;border-radius:8px;font-size:11px}

.wgp-stick{position:absolute;width:70px;height:70px;border-radius:50%;cursor:grab;
  background:radial-gradient(circle at 50% 40%, #2c313a, #14171c 70%);border:1px solid #363b45;
  box-shadow:inset 0 2px 6px rgba(0,0,0,.6)}
.wgp-stick:active{cursor:grabbing}
.wgp-stick .knob{position:absolute;left:16px;top:16px;width:36px;height:36px;border-radius:50%;
  background:radial-gradient(circle at 50% 35%, #4a515e, #232830 72%);border:1px solid #4a515e;
  box-shadow:0 2px 6px rgba(0,0,0,.6);transition:transform .05s linear}
.wgp-stick .cap{position:absolute;left:0;right:0;bottom:-18px;text-align:center;font-size:11px;opacity:.5}
.wgp-stick.l .cap{top:-19px;bottom:auto}
.wgp-stick.l{left:100px;top:107px}
.wgp-stick.r{left:338px;top:172px}
`;

const STATE_BITS = [
  ['a', 0x1000], ['b', 0x2000], ['x', 0x4000], ['y', 0x8000],
  ['lb', 0x0100], ['rb', 0x0200], ['start', 0x0010], ['back', 0x0020], ['guide', 0x0400],
  ['up', 0x0001], ['down', 0x0002], ['left', 0x0004], ['right', 0x0008],
];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

export default {
  panels: {
    console: {
      mount(ctx) {
        const root = ctx?.root || document.body;
        if (!document.getElementById('wgp-style')) {
          const style = document.createElement('style');
          style.id = 'wgp-style';
          style.textContent = CSS;
          document.head.appendChild(style);
        }

        const wrap = el('div', 'wgp-wrap');

        /* 状态条 */
        const card = el('div', 'wgp-card');
        card.appendChild(el('h3', 'wgp-title', '虚拟手柄'));
        const grid = el('div', 'wgp-grid');
        const cells = {};
        for (const [key, label] of [['conn', '连接'], ['mask', '按键掩码'], ['stick', '左右摇杆'], ['ops', '累计按键']]) {
          const box = el('div', 'wgp-kv');
          box.appendChild(el('span', 'wgp-k', label));
          const v = el('span', 'wgp-v', '—');
          box.appendChild(v);
          cells[key] = v;
          grid.appendChild(box);
        }
        card.appendChild(grid);
        wrap.appendChild(card);

        /* 手柄形态 */
        const card2 = el('div', 'wgp-card');
        card2.appendChild(el('h3', 'wgp-title', '点按钮 / 拖摇杆'));
        const pad = el('div', 'wgp-pad');
        const body = el('div', 'wgp-body');
        body.innerHTML = "<svg viewBox=\"0 0 560 352\" xmlns=\"http://www.w3.org/2000/svg\"><defs><linearGradient id=\"wgpG\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#2d323b\"/><stop offset=\"0.55\" stop-color=\"#1c2026\"/><stop offset=\"1\" stop-color=\"#12151a\"/></linearGradient></defs><path d=\"M130 78 C88 78 58 102 56 148 C54 196 68 234 92 262 C112 286 142 296 168 274 C186 259 196 246 222 246 L338 246 C364 246 374 259 392 274 C418 296 448 286 468 262 C492 234 506 196 504 148 C502 102 472 78 430 78 Z\" fill=\"url(#wgpG)\" stroke=\"#3a3f49\" stroke-width=\"2\"/><path d=\"M130 78 C88 78 58 102 56 148 C54 196 68 234 92 262 C112 286 142 296 168 274 C186 259 196 246 222 246 L338 246 C364 246 374 259 392 274 C418 296 448 286 468 262 C492 234 506 196 504 148 C502 102 472 78 430 78 Z\" fill=\"none\" stroke=\"rgba(255,255,255,0.06)\" stroke-width=\"6\"/></svg>";
        pad.appendChild(body);

        const lit = new Map();
        const msg = el('div', 'wgp-log', '');

        /* 肩键与扳机 */
        const lt = el('button', 'wgp-key wgp-trigger', 'LT');
        const rt = el('button', 'wgp-key wgp-trigger', 'RT');
        const lb = el('button', 'wgp-key wgp-shoulder', 'LB');
        const rb = el('button', 'wgp-key wgp-shoulder', 'RB');
        for (const [node, button, label, left] of [
          [lt, 'lt', 'LT', 96], [lb, 'lb', 'LB', 170], [rt, 'rt', 'RT', 404], [rb, 'rb', 'RB', 300],
        ]) {
          node.style.left = left + 'px';
          node.style.width = button === 'lt' || button === 'rt' ? '62px' : '94px';
          node.style.top = button === 'lt' || button === 'rt' ? '16px' : '42px';
          node.onclick = async () => {
            node.disabled = true;
            try {
              if (button === 'lt' || button === 'rt') await ctx.invoke('trigger', [button, 1, 300]);
              else await ctx.invoke('tap', [button, 90]);
              msg.className = 'wgp-log';
              msg.textContent = `按了 ${label}`;
            } catch (err) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = String(err && err.message ? err.message : err);
            } finally {
              node.disabled = false;
              refresh();
            }
          };
          lit.set(button, node);
          pad.appendChild(node);
        }

        /* 十字键 */
        const dpad = el('div', 'wgp-dpad');
        for (const [dir, label, left, top] of [
          ['up', '▲', 29, 0], ['left', '◀', 0, 29], ['right', '▶', 58, 29], ['down', '▼', 29, 58],
        ]) {
          const b = el('button', 'wgp-key ' + dir, label);
          b.type = 'button';
          b.style.left = left + 'px';
          b.style.top = top + 'px';
          b.onclick = async () => {
            try {
              await ctx.invoke('tap', [dir, 90]);
              msg.className = 'wgp-log';
              msg.textContent = `按了 ${label}`;
            } catch (err) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = String(err && err.message ? err.message : err);
            } finally {
              refresh();
            }
          };
          lit.set(dir, b);
          dpad.appendChild(b);
        }
        pad.appendChild(dpad);

        /* ABXY */
        const abxy = el('div', 'wgp-abxy');
        for (const [button, label, cls, left, top] of [
          ['y', 'Y', 'y', 34, 0], ['x', 'X', 'x', 0, 34],
          ['b', 'B', 'b', 68, 34], ['a', 'A', 'a', 34, 68],
        ]) {
          const b = el('button', 'wgp-key ' + cls, label);
          b.type = 'button';
          b.style.left = left + 'px';
          b.style.top = top + 'px';
          b.onclick = async () => {
            try {
              await ctx.invoke('tap', [button, 90]);
              msg.className = 'wgp-log';
              msg.textContent = `按了 ${label}`;
            } catch (err) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = String(err && err.message ? err.message : err);
            } finally {
              refresh();
            }
          };
          lit.set(button, b);
          abxy.appendChild(b);
        }
        pad.appendChild(abxy);

        /* 中间三个小键 */
        const mid = el('div', 'wgp-mid');
        for (const [button, label] of [['back', '✕'], ['guide', '⊙'], ['start', '☰']]) {
          const b = el('button', 'wgp-key', label);
          b.type = 'button';
          b.onclick = async () => {
            try {
              await ctx.invoke('tap', [button, 90]);
              msg.className = 'wgp-log';
              msg.textContent = `按了 ${button}`;
            } catch (err) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = String(err && err.message ? err.message : err);
            } finally {
              refresh();
            }
          };
          lit.set(button, b);
          mid.appendChild(b);
        }
        pad.appendChild(mid);

        /* 摇杆：可拖 */
        function mkStick(side, label, left, top) {
          const box = el('div', 'wgp-stick ' + side);
          box.style.left = left + 'px';
          box.style.top = top + 'px';
          const knob = el('div', 'knob');
          box.appendChild(knob);
          box.appendChild(el('div', 'cap', label));
          let dragging = false;
          let last = 0;
          const send = (x, y) => {
            const now = Date.now();
            if (now - last < 160) return;
            last = now;
            const op = side === 'l' ? 'move' : 'look';
            ctx.invoke(op, [Number(x.toFixed(2)), Number(y.toFixed(2)), 220]).catch(() => {});
          };
          const pos = (ev) => {
            const r = box.getBoundingClientRect();
            const nx = ((ev.clientX - r.left) / r.width) * 2 - 1;
            const ny = ((ev.clientY - r.top) / r.height) * 2 - 1;
            return [Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, -ny))];
          };
          box.addEventListener('pointerdown', (ev) => {
            dragging = true;
            box.setPointerCapture(ev.pointerId);
            const [x, y] = pos(ev);
            knob.style.transform = `translate(${x * 17}px, ${-y * 17}px)`;
            send(x, y);
          });
          box.addEventListener('pointermove', (ev) => {
            if (!dragging) return;
            const [x, y] = pos(ev);
            knob.style.transform = `translate(${x * 17}px, ${-y * 17}px)`;
            send(x, y);
          });
          const up = () => {
            if (!dragging) return;
            dragging = false;
            knob.style.transform = 'translate(0,0)';
            const op = side === 'l' ? 'move' : 'look';
            ctx.invoke(op, [0, 0, 80]).catch(() => {});
          };
          box.addEventListener('pointerup', up);
          box.addEventListener('pointercancel', up);
          pad.appendChild(box);
          return { box, knob };
        }
        const lStick = mkStick('l', 'LS 走位', 96, 104);
        const rStick = mkStick('r', 'RS 视角', 338, 172);

        card2.appendChild(pad);
        card2.appendChild(msg);
        card2.appendChild(el('div', 'wgp-hint', '点按键＝按 90ms；拖摇杆＝持续推着，松开自动回中。LT / RT 是按到底。'));
        wrap.appendChild(card2);

        /* 最近操作 */
        const card3 = el('div', 'wgp-card');
        card3.appendChild(el('h3', 'wgp-title', '最近操作'));
        const log = el('div', 'wgp-log', '');
        card3.appendChild(log);
        wrap.appendChild(card3);

        root.appendChild(wrap);

        async function refresh() {
          try {
            const st = await ctx.invoke('state', []);
            cells.conn.textContent = st.connected ? '已连接' : (st.error ? '失败' : '未连接');
            cells.conn.style.color = st.connected ? '#3fb950' : (st.error ? '#e5534b' : '');
            cells.mask.textContent = st.connected ? `0x${Number(st.mask || 0).toString(16)}` : '—';
            cells.stick.textContent = st.connected ? `${st.lx},${st.ly} / ${st.rx},${st.ry}` : '—';
            cells.ops.textContent = String(st.requested || 0);
            log.textContent = (st.lastOps || []).slice(0, 8).join('\n') || '还没有操作';

            const mask = Number(st.mask || 0);
            for (const [button, bit] of STATE_BITS) {
              const node = lit.get(button);
              if (node) node.classList.toggle('wgp-lit', (mask & bit) !== 0);
            }
            if (st.connected) {
              lStick.knob.style.transform = `translate(${Number(st.lx || 0) * 17}px, ${-Number(st.ly || 0) * 17}px)`;
              rStick.knob.style.transform = `translate(${Number(st.rx || 0) * 17}px, ${-Number(st.ry || 0) * 17}px)`;
            }
            if (st.error) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = st.error;
            }
          } catch (err) {
            cells.conn.textContent = '读取失败';
            log.textContent = String(err && err.message ? err.message : err);
          }
        }

        refresh();
        const timer = setInterval(refresh, 5000);
        if (ctx?.signal) ctx.signal.addEventListener('abort', () => clearInterval(timer), { once: true });
        return () => clearInterval(timer);
      },
    },
  },
};
