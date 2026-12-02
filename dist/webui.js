/* 手柄面板：只用原生 DOM，避免依赖 ctx.ui 的具体形状 */
const CSS = `
.wgp-wrap{display:flex;flex-direction:column;gap:14px;font-size:13px}
.wgp-card{border:1px solid var(--line,#2b2b2b);border-radius:10px;padding:14px 16px;background:var(--card,#141414)}
.wgp-title{font-size:14px;font-weight:600;margin:0 0 10px}
.wgp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
.wgp-kv{display:flex;flex-direction:column;gap:2px}
.wgp-k{opacity:.6;font-size:12px}
.wgp-v{font-size:18px;font-variant-numeric:tabular-nums}
.wgp-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.wgp-btn{padding:6px 12px;border-radius:8px;border:1px solid var(--line,#2b2b2b);background:var(--btn,#1d1d1d);color:inherit;cursor:pointer;font-size:13px}
.wgp-btn:hover{background:var(--btn-hover,#262626)}
.wgp-btn:disabled{opacity:.45;cursor:default}
.wgp-log{font-family:ui-monospace,Consolas,monospace;font-size:12px;white-space:pre-wrap;opacity:.8;max-height:180px;overflow:auto}
.wgp-err{color:#e5534b}
`;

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

        const card = el('div', 'wgp-card');
        card.appendChild(el('h3', 'wgp-title', '虚拟手柄'));
        const grid = el('div', 'wgp-grid');
        const cells = {};
        for (const [key, label] of [
          ['conn', '连接'],
          ['mask', '按键掩码'],
          ['stick', '左右摇杆'],
          ['ops', '累计按键'],
        ]) {
          const box = el('div', 'wgp-kv');
          box.appendChild(el('span', 'wgp-k', label));
          const v = el('span', 'wgp-v', '—');
          box.appendChild(v);
          cells[key] = v;
          grid.appendChild(box);
        }
        card.appendChild(grid);
        wrap.appendChild(card);

        const card2 = el('div', 'wgp-card');
        card2.appendChild(el('h3', 'wgp-title', '试一下'));
        const row = el('div', 'wgp-row');
        const btn = (label, fn) => {
          const b = el('button', 'wgp-btn', label);
          b.type = 'button';
          b.onclick = async () => {
            b.disabled = true;
            try {
              await fn();
            } catch (err) {
              msg.className = 'wgp-log wgp-err';
              msg.textContent = String(err && err.message ? err.message : err);
            } finally {
              b.disabled = false;
              refresh();
            }
          };
          row.appendChild(b);
          return b;
        };
        btn('A', () => ctx.invoke('tap', ['a', 90]));
        btn('B', () => ctx.invoke('tap', ['b', 90]));
        btn('X', () => ctx.invoke('tap', ['x', 90]));
        btn('Y', () => ctx.invoke('tap', ['y', 90]));
        btn('前进 1 秒', () => ctx.invoke('move', [0, 1, 1000]));
        btn('右转 0.6 秒', () => ctx.invoke('look', [0.8, 0, 600]));
        btn('全部松开', () => ctx.invoke('release', []));
        card2.appendChild(row);
        const msg = el('div', 'wgp-log', '');
        card2.appendChild(msg);
        wrap.appendChild(card2);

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
            cells.mask.textContent = st.connected ? `0x${Number(st.mask).toString(16)}` : '—';
            cells.stick.textContent = st.connected ? `${st.lx},${st.ly} / ${st.rx},${st.ry}` : '—';
            cells.ops.textContent = String(st.requested);
            log.textContent = (st.lastOps || []).slice(0, 8).join('\n') || '还没有操作';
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
