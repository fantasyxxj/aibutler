// 官网「星云十二宫」: 星盘(核心引擎 + 十二宫 + 真实记忆网) · 十二星卡片 · 引擎五层剖面。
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
  // 成语 · 学名 · 英文 · 优势 · 说明 · 宫徽(以 0,0 为心, ±10 内的线稿)
  const STARS = EN ? [
    ['Born Ready', 'Innate Knowledge', 'Ships with a full set of instincts', 'Comes with built-in memory of how to use its tools, how to remember and how to look things up — skilled from day one.', 0],
    ['Never Forgets', 'Episodic Memory', 'Every word kept, years later', 'Every turn of every conversation is kept verbatim. Go back to any day and the original words are still there.', 1],
    ['To the Point', 'Semantic Memory', 'Proposition-level index, one hit', 'Each memory is a single statement that can be true or false, usable without its context — reached directly by index, not through layers of summaries.', 2],
    ['Keeps Its Word', 'Procedural Memory', 'Rules arrive before the action', 'Rules hang on actions: the moment it reaches for a tool, the relevant rule shows up; red lines are blocked by the program itself.', 3],
    ['On Cue', 'Cue-dependent Retrieval', 'Three-way recall, any language', 'Keywords, meaning and links are fused on every lookup; before it speaks, a one-line hint is already in front of it.', 4],
    ['One Thing Leads to Another', 'Spreading Activation', 'Associates by real links', 'Memories are joined by real links. Find one, and the related ones come along — by relationship, not by looking alike.', 5],
    ['Clear-headed', 'Working Memory', 'Holds only what matters now', 'The context carries only what this moment needs, the most-used rules stay at hand, everything else is fetched on demand.', 6],
    ['Ahead of Time', 'Prospective Memory', 'What it promised, it delivers', 'Things with a time become reminders; things without go on the to-do list and are crossed off when done.', 7],
    ['Sleep on It', 'Sleep Consolidation', 'Settles at night, resumes at dawn', 'At the end of a session the day’s conclusions are distilled into memory; on waking, a handoff note picks up where it left off.', 8],
    ['With the Times', 'Reconsolidation', 'New overrides old, every edit traced', 'A new conclusion replaces an old one only through arbitration, and every revision keeps its history — traceable and reversible.', 9],
    ['Keep the Best', 'Adaptive Forgetting', 'Sinks when unused, never lost', 'Memories that go unused sink out of the way and stop interrupting — but they are never thrown away.', 10],
    ['Knows Itself', 'Metamemory', 'Marks doubt, never passes a guess as fact', 'Unverified memories are marked provisional; regular check-ups find what is stale, contradictory or unconnected.', 11],
  ] : [
    ['与生俱来', '先天知识', '出厂即熟手，零起步', '出厂即带一整套关于工具、记录与检索的本能记忆，第一天就是熟手。', 0],
    ['过目不忘', '情景记忆', '原话全量留存，经年可溯', '每一轮对话原文完整留存，按时间回溯任意一天，原话不走样。', 1],
    ['提纲挈领', '语义记忆', '命题级索引，一击即中', '每条记忆是一句可判真伪的命题，脱离上下文亦可执行；索引直达，不经层层摘要。', 2],
    ['言出必行', '程序性记忆', '规约在动手前一刻到场', '规约挂在动作之前：伸手调用工具的那一刻，相关规矩自动到场；红线由程序直接拦截。', 3],
    ['一触即发', '线索提取', '三路融合召回，跨语言不失准', '字面、语义、关联三路融合召回；开口之前，一行轻量提示已递到眼前。', 4],
    ['触类旁通', '扩散激活', '循真实关联联想，而非字面相似', '记忆之间以真实关联相连，命中一条，顺着关联带出相关的一串。', 5],
    ['了然于胸', '工作记忆', '只载当下所需，从不过载', '上下文只放此刻需要的，最常用的规约常驻手边，其余随取随用。', 6],
    ['未雨绸缪', '前瞻记忆', '应允之事，到点必达', '有时间的到点提醒，没有时间的进入待办，完成即销账。', 7],
    ['温故知新', '睡眠巩固', '收工沉淀，醒来续接', '收工时把当天结论沉淀为命题，醒来凭一张交接清单接续昨天的工作。', 8],
    ['与时俱进', '再巩固', '新知覆盖旧见，修订全程留痕', '新结论取代旧结论须经仲裁，每一次修订都留有历史，可追溯、可撤销。', 9],
    ['去芜存菁', '适应性遗忘', '少用即沉，不扰亦不丢', '少用的记忆沉入底层、不再打扰，但从不丢弃。', 10],
    ['自知之明', '元记忆', '存疑必标，不以猜测充事实', '未经核实的记忆标为暂定；定期体检，找出过期、矛盾与孤立的条目。', 11],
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
  #stars .st .sci{font-size:12px;color:var(--mute)}
  #stars .st .adv{font-size:14.5px;color:var(--ink);font-weight:600;margin-top:10px}
  #stars .st p{font-size:13.5px;color:var(--ink2);margin-top:6px;line-height:1.65}
  #stack{display:block;width:100%;max-width:1000px;margin:40px auto 0}
  @media (max-width:900px){#stars{grid-template-columns:repeat(2,1fr)}}
  @media (max-width:520px){#stars{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  // 十二星卡片
  const cards = document.getElementById('stars');
  if (cards) cards.innerHTML = STARS.map(([name, sci, adv, desc, n]) =>
    `<div class="st" style="--h:${HUE(n)}"><svg viewBox="-16 -16 32 32"><circle r="14" fill="none" stroke="${HUE(n)}" stroke-opacity=".55"/>${glyph(GLYPH[n], 0, 0, .95, HUE(n))}</svg>
     <h3>${name}</h3><div class="sci">${EN ? sci : sci + ' · ' + EN_SCI[n]}</div><div class="adv">${adv}</div><p>${desc}</p></div>`).join('');

  // 星盘
  const astro = document.getElementById('astro');
  if (astro) {
    astro.innerHTML = '<canvas></canvas><svg viewBox="0 0 1000 1000" font-family="-apple-system,PingFang SC,sans-serif"></svg>';
    const C = 500, R = 490, RS = 300, ring = astro.querySelector('svg');
    let s = `<defs>${STARS.map((_, n) => `<radialGradient id="tsg${n}"><stop offset="0" stop-color="${HUE(n, 85)}" stop-opacity=".85"/><stop offset=".45" stop-color="${HUE(n)}" stop-opacity=".3"/><stop offset="1" stop-color="${HUE(n)}" stop-opacity="0"/></radialGradient>`).join('')}
      <radialGradient id="tscore"><stop offset="0" stop-color="#fff4d6"/><stop offset=".25" stop-color="#f5b84b"/><stop offset=".6" stop-color="#7a5a2a" stop-opacity=".5"/><stop offset="1" stop-color="${BG}" stop-opacity="0"/></radialGradient>
      <radialGradient id="tshole"><stop offset="0" stop-color="#16204a"/><stop offset=".8" stop-color="#0e1430"/><stop offset="1" stop-color="${BG}"/></radialGradient></defs>`;
    s += `<circle cx="${C}" cy="${C}" r="${RS}" fill="none" stroke="#cfd6f0" stroke-opacity=".22"/>`;
    s += `<circle cx="${C}" cy="${C}" r="${RS + 70}" fill="none" stroke="#cfd6f0" stroke-opacity=".1" stroke-dasharray="2 6"/>`;
    for (let n = 0; n < 12; n++) { const a = -Math.PI / 2 + (n + .5) * Math.PI / 6; s += `<line x1="${C + (RS - 34) * Math.cos(a)}" y1="${C + (RS - 34) * Math.sin(a)}" x2="${C + (RS + 34) * Math.cos(a)}" y2="${C + (RS + 34) * Math.sin(a)}" stroke="#cfd6f0" stroke-opacity=".14"/>`; }
    s += `<circle cx="${C}" cy="${C}" r="132" fill="url(#tshole)"/>`;
    let ticks = ''; for (let n = 0; n < 72; n++) { const a = n * Math.PI / 36, l = n % 6 ? 6 : 14; ticks += `<line x1="${C + 124 * Math.cos(a)}" y1="${C + 124 * Math.sin(a)}" x2="${C + (124 - l) * Math.cos(a)}" y2="${C + (124 - l) * Math.sin(a)}" stroke="#f5b84b" stroke-opacity="${n % 6 ? .35 : .8}"/>`; }
    s += `<g class="ts-spin"><circle cx="${C}" cy="${C}" r="126" fill="none" stroke="#f5b84b" stroke-opacity=".6"/>${ticks}<circle cx="${C}" cy="${C}" r="100" fill="none" stroke="#f5b84b" stroke-opacity=".25" stroke-dasharray="40 8 4 8"/></g>`;
    const hex = r => Array.from({ length: 6 }, (_, n) => { const a = Math.PI / 6 + n * Math.PI / 3; return `${C + r * Math.cos(a)},${C + r * Math.sin(a)}`; }).join(' ');
    s += `<g class="ts-spinr"><polygon points="${hex(78)}" fill="none" stroke="#f5b84b" stroke-opacity=".7" stroke-width="1.5"/><polygon points="${hex(60)}" fill="none" stroke="#f5b84b" stroke-opacity=".3"/>`;
    for (let n = 0; n < 6; n++) { const a = Math.PI / 6 + n * Math.PI / 3; s += `<line x1="${C + 60 * Math.cos(a)}" y1="${C + 60 * Math.sin(a)}" x2="${C + 78 * Math.cos(a)}" y2="${C + 78 * Math.sin(a)}" stroke="#f5b84b" stroke-opacity=".5"/><circle cx="${C + 78 * Math.cos(a)}" cy="${C + 78 * Math.sin(a)}" r="3" fill="#f5b84b"/>`; }
    s += `</g><circle class="ts-br" cx="${C}" cy="${C - 6}" r="46" fill="url(#tscore)"/><circle cx="${C}" cy="${C - 6}" r="9" fill="#fff4d6"/>`;
    s += `<text x="${C}" y="${C + 48}" text-anchor="middle" fill="#f5b84b" font-size="${EN ? 13 : 18}" font-weight="700" letter-spacing="${EN ? 3 : 6}">${T.core}</text>`;
    s += `<text x="${C}" y="${C + 66}" text-anchor="middle" fill="#8c97c2" font-size="9" letter-spacing="3">${T.coreSub}</text>`;
    STARS.forEach(([name, sci, , , n]) => {
      const a = -Math.PI / 2 + n * Math.PI / 6, ca = Math.cos(a), sa = Math.sin(a), x = C + RS * ca, y = C + RS * sa;
      s += `<circle cx="${x}" cy="${y}" r="46" fill="url(#tsg${n})"/><circle cx="${x}" cy="${y}" r="24" fill="${BG}" stroke="${HUE(n)}" stroke-opacity=".85"/>${glyph(GLYPH[n], x, y, 1.35, HUE(n, 82))}`;
      const an = ca > .3 ? 'start' : ca < -.3 ? 'end' : 'middle', lx = x + (an == 'middle' ? 0 : ca > 0 ? 36 : -36), ly = y + (an == 'middle' ? (sa < 0 ? -42 : 50) : 0);
      s += `<g class="ts-lb" text-anchor="${an}" paint-order="stroke" stroke="${BG}" stroke-width="6" stroke-linejoin="round"><text x="${lx}" y="${ly}" fill="${HUE(n, 80)}" font-size="${EN ? 17 : 20}" font-weight="700">${name}</text><text x="${lx}" y="${ly + 19}" fill="#8c97c2" font-size="12">${sci}</text></g>`;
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
