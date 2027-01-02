// 官网「北辰七星」: 星盘(北极星 + 北斗七星 + 真实记忆网) · 八星卡片 · 引擎五层剖面。
// 页面只需放 #astro / #stars / #stack 三个容器, 再引入 net-data.js(由 docs/pitch/gen_net_data.js 生成) 与本文件。
(function () {
  const EN = document.documentElement.lang.startsWith('en');
  const T = EN ? {
    core: 'MEMORY NEBULA', coreSub: '',
    legend: ['Rules & ways of working', 'Knowledge & facts', 'Work in progress'],
    stat: (n, e) => `Nebula taken from a real, running persona · ${n} memories · ${e} links`,
    up: '↑ where action happens',
  } : {
    core: '记忆星云', coreSub: 'MEMORY NEBULA',
    legend: ['规约与做法', '知识与事实', '进行中的事务'],
    stat: (n, e) => `星云取自一个真实运行的人格 · ${n} 个记忆节点 · ${e} 条关联`,
    up: '↑ 行为发生',
  };
  // 一核七星: [星名, 能力名, 学名, 优势, 宫徽序号(沿用原十二宫的色与徽)] · 两项能力用「 · 」并列
  const STARS = EN ? [
    ['Polaris', 'Born Ready · Clear-headed', 'Innate Knowledge · Working Memory', 'Skilled from day one, never overloaded', 0],
    ['Dubhe', 'Never Forgets', 'Episodic Memory', 'Every word kept, years later', 1],
    ['Merak', 'To the Point', 'Semantic Memory', 'Proposition-level index, one hit', 2],
    ['Phecda', 'Keeps Its Word', 'Procedural Memory', 'Rules arrive before the action', 3],
    ['Megrez', 'Knows Itself · Keep the Best', 'Metamemory · Adaptive Forgetting', 'Marks doubt; sinks when unused, never lost', 11],
    ['Alioth', 'One Thing Leads to Another · On Cue', 'Spreading Activation · Cue-dependent Retrieval', 'Three-way recall along real links', 5],
    ['Mizar', 'Ahead of Time', 'Prospective Memory', 'What it promised, it delivers', 7],
    ['Alkaid', 'Sleep on It · With the Times', 'Sleep Consolidation · Reconsolidation', 'Settles at night; new overrides old, every edit traced', 8],
  ] : [
    ['北极星', '与生俱来 · 了然于胸', '先天知识 · 工作记忆', '出厂即熟手，只载当下所需', 0],
    ['天枢', '过目不忘', '情景记忆', '原话全量留存，经年可溯', 1],
    ['天璇', '提纲挈领', '语义记忆', '命题级索引，一击即中', 2],
    ['天玑', '言出必行', '程序性记忆', '规约在动手前一刻到场', 3],
    ['天权', '自知之明 · 去芜存菁', '元记忆 · 适应性遗忘', '存疑必标，少用即沉而不丢', 11],
    ['玉衡', '触类旁通 · 一触即发', '扩散激活 · 线索提取', '三路召回，循真实关联联想', 5],
    ['开阳', '未雨绸缪', '前瞻记忆', '应允之事，到点必达', 7],
    ['摇光', '温故知新 · 与时俱进', '睡眠巩固 · 再巩固', '收工沉淀，新知覆盖旧见', 8],
  ];
  const EN_SCI = ['Innate Knowledge', 'Episodic Memory', 'Semantic Memory', 'Procedural Memory', 'Cue-dependent Retrieval', 'Spreading Activation', 'Working Memory', 'Prospective Memory', 'Sleep Consolidation', 'Reconsolidation', 'Adaptive Forgetting', 'Metamemory'];
  const GLYPH = [
    'M0 9V-1M0 3C-6 3-8-2-8-6C-3-6 0-3 0 3M0-1C5-1 8-5 8-8C3-8 0-5 0-1',
    'M-10 0Q0-9 10 0Q0 9-10 0ZM-3 0A3 3 0 1 0 3 0A3 3 0 1 0-3 0',
    'M0 0L0-9M0 0L8-4.5M0 0L8 4.5M0 0L0 9M0 0L-8 4.5M0 0L-8-4.5M-2.5 0A2.5 2.5 0 1 0 2.5 0A2.5 2.5 0 1 0-2.5 0',
    'M-9-6V6M-5 0H8M3-5L8 0L3 5',
    'M2-10L-5 1H0L-2 10L6-2H1Z',
    'M-9 7L-2 0L-9-7M-2 0H5M5 0L9-7M5 0L9 7',
    'M0 8C-9 2-9-6-4-7C-2-7.5-.5-6 0-4C.5-6 2-7.5 4-7C9-6 9 2 0 8Z',
    'M-9 0A9 9 0 0 1 9 0ZM0 0V7Q0 9-2.5 9',
    'M3-9A9 9 0 1 0 3 9A7 7 0 0 1 3-9Z',
    'M-6-9H6L-6 9H6Z',
    'M-8 8C-8-2-2-8 8-8C8 2 2 8-8 8ZM-8 8L4-4',
    'M-5-3A5 5 0 1 0 5-3A5 5 0 1 0-5-3M0 2V9M-3 9H3',
  ];
  const HUE = (n, l = 74) => `hsl(${(n * 30 + 200) % 360} 80% ${l}%)`;
  const glyph = (d, x, y, s, col) => `<path d="${d}" transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${col}" stroke-width="${1.3 / s}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const BG = '#0b1022';

  const css = document.createElement('style');
  css.textContent = `
  #astro{position:relative;width:100%;max-width:min(680px,78vh);margin:32px auto 0;aspect-ratio:1/1}
  @media (max-width:600px){#astro .ts-lb{display:none}}
  #astro canvas,#astro svg{position:absolute;inset:0;width:100%;height:100%}
  #astro svg{pointer-events:none;overflow:visible} #astro canvas{cursor:crosshair}
  .astro-legend{margin-top:10px;text-align:center} .astro-legend .lg-keys{display:flex;justify-content:center;gap:22px;flex-wrap:wrap;color:var(--mute);font-size:12.5px} .astro-legend .lg-stat{margin-top:14px;font-size:clamp(17px,2vw,21px);font-weight:600;color:var(--ink2);letter-spacing:.3px}
  @keyframes ts-spin{to{transform:rotate(360deg)}} @keyframes ts-spinr{to{transform:rotate(-360deg)}} @keyframes ts-br{0%,100%{opacity:.55}50%{opacity:1}}
  .ts-spin{transform-box:view-box;transform-origin:500px 500px;animation:ts-spin 60s linear infinite}
  .ts-spinr{transform-box:view-box;transform-origin:500px 500px;animation:ts-spinr 36s linear infinite}
  .ts-br{animation:ts-br 3.2s ease-in-out infinite}
  #stars{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-top:56px;text-align:left}
  #stars .st{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--h);border-radius:16px;padding:20px 18px}
  #stars .st svg{width:40px;height:40px}
  #stars .st h3{font-size:19px;color:var(--h);margin:10px 0 2px;letter-spacing:1px}
  #stars .st .sci{font-size:12px;color:var(--mute)} #stars .st .star{font-size:11.5px;color:var(--mute);letter-spacing:2px;margin-top:10px} #stars .st .star+h3{margin-top:2px} #stars .st .sub{font-size:12px;color:var(--ink2);margin-top:4px}
  #stars .st .adv{font-size:14.5px;color:var(--ink);font-weight:600;margin-top:10px}
  #stars .st p{font-size:13.5px;color:var(--ink2);margin-top:6px;line-height:1.65}
  #stack{display:block;width:100%;max-width:1000px;margin:40px auto 0}
  @media (max-width:900px){#stars{grid-template-columns:repeat(2,1fr)}}
  @media (max-width:520px){#stars{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  // 八星卡片: 北极星在前
  const cards = document.getElementById('stars');
  if (cards) cards.innerHTML = STARS.map(([star, name, sci, adv, n], k) =>
    `<div class="st${k ? '' : ' st-core'}" style="--h:${HUE(n)}"><svg viewBox="-16 -16 32 32"><circle r="14" fill="none" stroke="${HUE(n)}" stroke-opacity=".55"/>${glyph(GLYPH[n], 0, 0, .95, HUE(n))}</svg>
     <div class="star">${star}</div><h3>${name}</h3><div class="sci">${sci}</div><div class="adv">${adv}</div></div>`).join('');

  // 星盘
  const astro = document.getElementById('astro');
  if (astro) {
    astro.innerHTML = '<canvas></canvas><svg viewBox="0 0 1000 1000" font-family="-apple-system,PingFang SC,sans-serif"></svg>';
    const C = 500, R = 490, RS = 300, ring = astro.querySelector('svg');
    let s = `<defs>${STARS.map((_, n) => `<radialGradient id="tsg${n}"><stop offset="0" stop-color="${HUE(n, 85)}" stop-opacity=".85"/><stop offset=".45" stop-color="${HUE(n)}" stop-opacity=".3"/><stop offset="1" stop-color="${HUE(n)}" stop-opacity="0"/></radialGradient>`).join('')}
      <radialGradient id="tscore"><stop offset="0" stop-color="#fff4d6"/><stop offset=".25" stop-color="#f5b84b"/><stop offset=".6" stop-color="#7a5a2a" stop-opacity=".5"/><stop offset="1" stop-color="${BG}" stop-opacity="0"/></radialGradient>
      <radialGradient id="tshole"><stop offset="0" stop-color="#16204a"/><stop offset=".8" stop-color="#0e1430"/><stop offset="1" stop-color="${BG}"/></radialGradient></defs>`;
    // 北斗七星与北极星按真实星位投影(与白皮书图 2 同一套坐标, 画布 1000×1000, 星云圆盘在底层)
    const G = { 北极星: [802.5, 433.4, 2.0, 'b'], 天枢: [715.8, 643.3, 1.8, 'r'], 天璇: [667.7, 760.0, 2.4, 'b'], 天玑: [484.3, 724.0, 2.4, 'b'],
      天权: [478.1, 617.3, 3.3, 'l'], 玉衡: [373.2, 544.7, 1.8, 'l'], 开阳: [294.5, 478.3, 2.2, EN ? 'r' : 't'], 摇光: [135.1, 471.1, 1.9, 't'] };
    const ZH = ['北极星', '天枢', '天璇', '天玑', '天权', '玉衡', '开阳', '摇光'], xy = k => G[ZH[k]].slice(0, 2);
    s += `<radialGradient id="tshalo"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".3" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
    s += `<line x1="${xy(2)[0]}" y1="${xy(2)[1]}" x2="${xy(0)[0]}" y2="${xy(0)[1]}" stroke="#e6ecff" stroke-opacity=".45" stroke-width="1.3" stroke-dasharray="5 7"/>`;
    s += `<polyline points="${[1, 2, 3, 4, 1].map(k => xy(k).join(',')).join(' ')}" fill="none" stroke="#a9bbff" stroke-width="2.2" stroke-opacity=".85"/>`;
    s += `<polyline points="${[4, 5, 6, 7].map(k => xy(k).join(',')).join(' ')}" fill="none" stroke="#ffd58f" stroke-width="2.2" stroke-opacity=".85"/>`;
    STARS.forEach(([star, name, sci, , n], k) => {
      const [x, y, m, at] = G[ZH[k]], P = !k, r = +(8.5 - 1.6 * (m - 1.8)).toFixed(1);
      if (P) s += `<circle class="ts-br" cx="${x}" cy="${y}" r="70" fill="url(#tscore)"/><path d="M${x} ${y - 46}L${x + 3} ${y - 3}L${x + 46} ${y}L${x + 3} ${y + 3}L${x} ${y + 46}L${x - 3} ${y + 3}L${x - 46} ${y}L${x - 3} ${y - 3}Z" fill="#fff6d8" opacity=".9"/><path d="M${x - 20} ${y - 20}L${x + 1.5} ${y - 1.5}L${x + 20} ${y - 20}L${x + 1.5} ${y + 1.5}L${x + 20} ${y + 20}L${x - 1.5} ${y + 1.5}L${x - 20} ${y + 20}L${x - 1.5} ${y - 1.5}Z" fill="#fff6d8" opacity=".45"/>`;
      else s += `<circle cx="${x}" cy="${y}" r="${r * 4}" fill="url(#tshalo)" opacity=".8"/>`;
      s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${P ? '#ffe7a8' : HUE(n, 84)}"/>`;
      const lines = [[star, '#8c97c2', 14], [name, P ? '#ffd66b' : HUE(n, 82), EN ? 18 : 22, 700], [sci, '#b8c6ea', 14]];
      const an = at == 'r' ? 'start' : at == 'l' ? 'end' : 'middle', R2 = P ? 30 : r + 12, lx = x + (at == 'r' ? R2 : at == 'l' ? -R2 : 0);
      const ly = at == 'b' ? y + R2 + 16 : at == 't' ? y - R2 - 4 - (lines.length - 1) * 20 : y - 22;
      s += `<g class="ts-lb" text-anchor="${an}" paint-order="stroke" stroke="${BG}" stroke-width="6" stroke-linejoin="round">` +
        lines.map(([t, col, fs, fw], j) => `<text x="${lx}" y="${ly + j * 20}" fill="${col}" font-size="${fs}"${fw ? ` font-weight="${fw}"` : ''}>${t}</text>`).join('') + '</g>';
    });
    ring.innerHTML = s;

    const NET = window.NET;
    const lg = document.getElementById('astro-legend');
    if (lg) lg.innerHTML = `<div class="lg-keys"><span><b style="color:#d9b56a">●</b> ${T.legend[0]}</span><span><b style="color:#8fa3d9">●</b> ${T.legend[1]}</span><span><b style="color:#585d86">●</b> ${T.legend[2]}</span></div>` + (NET ? `<div class="lg-stat">${T.stat(NET.n.toLocaleString(), NET.e.toLocaleString())}</div>` : '');   // 第一行小字图例, 第二行大字讲这是真实人格
    if (NET && NET.n) {
      const cv = astro.querySelector('canvas'), dpr = window.devicePixelRatio || 1, W = 1000;
      cv.width = W * dpr; cv.height = W * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
      const X = i => C + NET.p[2 * i] * R, Y = i => C + NET.p[2 * i + 1] * R;
      const COL = ['#d9b56a', '#8fa3d9', '#585d86', '#585d86'];
      const adj = Array.from({ length: NET.n }, () => []);
      for (let j = 0; j < NET.l.length; j += 2) { adj[NET.l[j]].push(NET.l[j + 1]); adj[NET.l[j + 1]].push(NET.l[j]); }
      const base = document.createElement('canvas'); base.width = W * dpr; base.height = W * dpr; const b = base.getContext('2d'); b.scale(dpr, dpr);
      b.strokeStyle = 'rgba(170,190,225,.035)'; b.lineWidth = .5; b.beginPath();
      for (let j = 0; j < NET.l.length; j += 2) { b.moveTo(X(NET.l[j]), Y(NET.l[j])); b.lineTo(X(NET.l[j + 1]), Y(NET.l[j + 1])); } b.stroke();
      for (let i = 0; i < NET.n; i++) { b.fillStyle = COL[NET.t[i]]; b.globalAlpha = NET.t[i] == 0 ? .7 : .55; b.beginPath(); b.arc(X(i), Y(i), .7 + NET.u[i] * .25, 0, 7); b.fill(); }
      b.globalAlpha = 1;
      let pulses = [];
      const fire = src => { const lv = new Map([[src, 0]]); let fr = [src];
        for (let d = 1; d <= 3 && fr.length; d++) { const nx = []; for (const u of fr) for (const v of adj[u]) if (!lv.has(v) && lv.size < 260) { lv.set(v, d); nx.push(v); } fr = nx; }
        pulses.push({ lv, t0: performance.now() }); };
      const frame = now => { g.clearRect(0, 0, W, W); g.drawImage(base, 0, 0, W, W);
        pulses = pulses.filter(p => now - p.t0 < 3200);
        for (const p of pulses) { const el = now - p.t0; g.lineWidth = .9;
          for (const [u, d] of p.lv) { if (!d) continue; const st = d * 380; if (el < st) continue; const a = Math.max(0, 1 - (el - st) / 1800);
            for (const v of adj[u]) if (p.lv.get(v) === d - 1) { g.strokeStyle = `rgba(245,184,75,${.55 * a})`; g.beginPath(); g.moveTo(X(v), Y(v)); g.lineTo(X(u), Y(u)); g.stroke(); } }
          for (const [u, d] of p.lv) { const st = d * 380; if (el < st) continue; const a = Math.max(0, 1 - (el - st) / 1800);
            g.fillStyle = `rgba(255,233,184,${a})`; g.beginPath(); g.arc(X(u), Y(u), d ? 2.4 : 5, 0, 7); g.fill(); } }
        requestAnimationFrame(frame); };
      const hubs = []; for (let i = 0; i < NET.n; i++) if (adj[i].length >= 4) hubs.push(i);
      const rnd = () => fire(hubs[Math.floor(Math.random() * hubs.length)]);
      rnd(); setInterval(rnd, 2600);
      cv.addEventListener('click', e => { const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * W, my = (e.clientY - r.top) / r.height * W;
        let best = 0, bd = 1e9; for (let i = 0; i < NET.n; i++) { const d = (X(i) - mx) ** 2 + (Y(i) - my) ** 2; if (d < bd) { bd = d; best = i; } } fire(best); });
      requestAnimationFrame(frame);
    }
  }

  // 核心引擎五层剖面
  const stack = document.getElementById('stack');
  if (stack) {
    const L = EN ? [
      ['L1', 'Storage', 'STORAGE', 'Built-in embedded database|Single file · no external services|Runs on any home computer'],
      ['L2', 'Readable layer', 'READABLE', 'Identity and handoff notes in Markdown|Read and edit them directly'],
      ['L3', 'Proposition graph', 'PROPOSITION GRAPH', 'Statements as nodes, links as threads|Keyword, semantic and link recall'],
      ['L4', 'Rules', 'RULES', 'Everyday rules always at hand|Red lines never slip'],
      ['L5', 'Action gate', 'ACTION GATE', 'Every action passes this gate first|Red lines blocked, relevant rules delivered'],
    ] : [
      ['L1', '存储基座', 'STORAGE', '内置嵌入式数据库|单文件 · 零外部依赖|家用电脑即可运行'],
      ['L2', '可读层', 'READABLE', '身份与交接以 Markdown 呈现|人可直读、直改'],
      ['L3', '命题图谱', 'PROPOSITION GRAPH', '命题为节点，关联为经纬|字面、语义、关联三路召回'],
      ['L4', '规约层', 'RULES', '常用规约随手可取|关键红线永不失守'],
      ['L5', '行为闸门', 'ACTION GATE', '动手之前必经此闸|触红线即拦，相关规约即至'],
    ];
    const LH = ['#7c8cff', '#38d3e8', '#b49cff', '#f472b6', '#f5b84b'];
    const cx = 500, hw = 200, hh = 58, th = 12, gap = 96, y0 = 548;
    let s = `<defs><linearGradient id="tspl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d2752"/><stop offset="1" stop-color="#121a38"/></linearGradient>
      <linearGradient id="tsplg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a3a1e"/><stop offset="1" stop-color="#1a1d36"/></linearGradient></defs>`;
    s += `<line x1="${cx}" y1="${y0 + hh}" x2="${cx}" y2="${y0 - 4 * gap - hh - 30}" stroke="#cfd6f0" stroke-opacity=".2" stroke-width="2" stroke-dasharray="3 5"/>`;
    const motif = [
      y => { let m = ''; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const px = (a - b) * 16, py = (a + b) * 4.6; if (Math.abs(px) / 200 + Math.abs(py) / 58 < .7) m += `<rect x="${cx + px - 3}" y="${y + py - 1.6}" width="6" height="3.2" fill="#7c8cff" fill-opacity=".55"/>`; } return m; },
      y => [-16, -6, 4, 14].map((d, k) => `<line x1="${cx - 50 + k * 6}" y1="${y + d}" x2="${cx + 50 - k * 14}" y2="${y + d}" stroke="#38d3e8" stroke-opacity=".7" stroke-linecap="round" stroke-width="2"/>`).join(''),
      y => { const P = [[-70, 0], [-30, -22], [10, 8], [50, -14], [80, 10], [-20, 24], [30, 30]], E = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 2], [2, 6], [6, 4], [1, 3]];
        return E.map(([a, b]) => `<line x1="${cx + P[a][0]}" y1="${y + P[a][1] * .6}" x2="${cx + P[b][0]}" y2="${y + P[b][1] * .6}" stroke="#b49cff" stroke-opacity=".6"/>`).join('') + P.map(([x, yy]) => `<circle cx="${cx + x}" cy="${y + yy * .6}" r="3" fill="#b49cff"/>`).join(''); },
      y => `<path d="M${cx} ${y - 24}L${cx + 22} ${y - 14}V${y + 2}Q${cx + 22} ${y + 18} ${cx} ${y + 26}Q${cx - 22} ${y + 18} ${cx - 22} ${y + 2}V${y - 14}Z" fill="none" stroke="#f472b6" stroke-opacity=".85" stroke-width="1.5"/><path d="M${cx - 9} ${y + 1}L${cx - 2} ${y + 8}L${cx + 10} ${y - 6}" fill="none" stroke="#f472b6" stroke-width="1.5"/>`,
      y => `<path d="M${cx - 34} ${y + 20}V${y - 14}M${cx + 34} ${y + 20}V${y - 14}M${cx - 44} ${y - 14}H${cx + 44}" stroke="#ffe9b8" stroke-width="2.5" stroke-linecap="round"/><circle class="ts-br" cx="${cx}" cy="${y + 4}" r="8" fill="#f5b84b"/>`,
    ];
    L.forEach(([no, name, en, desc], k) => { const y = y0 - k * gap, top = k == 4;
      s += `<polygon points="${cx - hw},${y} ${cx},${y + hh} ${cx},${y + hh + th} ${cx - hw},${y + th}" fill="#0e1430" stroke="${LH[k]}" stroke-opacity=".35"/>`;
      s += `<polygon points="${cx + hw},${y} ${cx},${y + hh} ${cx},${y + hh + th} ${cx + hw},${y + th}" fill="#0a0f24" stroke="${LH[k]}" stroke-opacity=".35"/>`;
      s += `<polygon points="${cx - hw},${y} ${cx},${y - hh} ${cx + hw},${y} ${cx},${y + hh}" fill="url(#${top ? 'tsplg' : 'tspl'})" fill-opacity=".94" stroke="${LH[k]}" stroke-opacity="${top ? 1 : .6}" stroke-width="${top ? 1.6 : 1}"/>`;
      s += motif[k](y);
      s += `<line x1="${cx - hw}" y1="${y}" x2="${cx - hw - 46}" y2="${y}" stroke="#26305a"/><line x1="${cx + hw}" y1="${y}" x2="${cx + hw + 46}" y2="${y}" stroke="#26305a"/>`;
      s += `<text x="${cx - hw - 56}" y="${y - 6}" text-anchor="end" fill="${LH[k]}" font-size="${EN ? 17 : 20}" font-weight="700">${name}</text><text x="${cx - hw - 56}" y="${y + 14}" text-anchor="end" fill="#8c97c2" font-size="10" letter-spacing="2">${no} · ${en}</text>`;
      const parts = desc.split('|');
      s += `<text x="${cx + hw + 56}" y="${y - (parts.length - 1) * 9 + 4}" fill="#c3cbef" font-size="13">${parts.map((p, j) => `<tspan x="${cx + hw + 56}" dy="${j ? 18 : 0}">${p}</tspan>`).join('')}</text>`;
    });
    s += `<text x="${cx}" y="${y0 - 4 * gap - hh - 40}" text-anchor="middle" fill="#f5b84b" font-size="12" letter-spacing="3">${T.up}</text>`;
    stack.setAttribute('viewBox', '0 0 1000 640');
    stack.innerHTML = s;
  }
})();
