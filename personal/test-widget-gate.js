// test-widget-gate.js — the personal screen holds broken controls back and asks once for a rewrite;
// a question with nothing to tap asks for the buttons; either one reminds the next turns.
// 跑法: node personal/test-widget-gate.js
'use strict';
const assert = require('assert');
const host = require('./widget-gate-host');

let n = 0;
const ok = (label, fn) => { fn(); n++; console.log(`  ✓ ${label}`); };
const fakeButler = () => {
  const b = { name: 'T', submitted: [], lessons: [], _turnMetas: [] };
  b.submit = (text, _x, opts) => { b.submitted.push({ text, opts }); return Promise.resolve(); };
  b.noteWidgetMistake = (p, n) => b.lessons.push([p, n]);
  return b;
};
const render = (k, v) => `${k}::${JSON.stringify(v)}`;
// what the bubble ends up showing: chunks appended, the block's end swapped in from the first ⋯ (renderer.js onChunk)
const onScreen = (screen, h, from) => { const at = from ? screen.indexOf(from) : -1; return at >= 0 ? screen.slice(0, at) + h : screen + h; };
const stream = (g, chunks) => { const s = chunks.map((c) => g.text(c)).join(''); const h = g.blockDone(); return onScreen(s, h, g.replaceFrom()); };

ok('good buttons stream through; the turn result is kept as is', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const t = '好了。{{btn:继续}} {{btn:先这样}}';
  assert.strictEqual(stream(g, ['好了。{{bt', 'n:继续}} {{btn:先这样}}']), t);
  assert.strictEqual(g.settle(t, { screen: true }), t);
  assert.strictEqual(b.submitted.length, 0);
});

ok('a control mid-reply shows as ⋯ and the words after it keep streaming; the block end swaps the real controls in (作者 12-05)', () => {
  const b = fakeButler(), g = host.attach(b, render);
  let screen = g.text('**1.** 第一题\n{{pick:q1|甲,乙}}\n');
  assert.ok(screen.includes('第一题') && screen.includes('⋯') && !screen.includes('{{'), screen);
  screen += g.text('**2.** 第二题\n');
  assert.ok(screen.includes('第二题'), `words after the control must stream: ${screen}`);
  screen += g.text('{{pick:q2|丙,丁}}\n\n{{btn:提交}}');
  assert.ok(!screen.includes('{{'), screen);
  const h = g.blockDone();
  const t = '**1.** 第一题\n{{pick:q1|甲,乙}}\n**2.** 第二题\n{{pick:q2|丙,丁}}\n\n{{btn:提交}}';
  assert.strictEqual(onScreen(screen, h, g.replaceFrom()), t);
  assert.strictEqual(g.replaceFrom(), '\u2063⋯\u2063');
});

ok('a broken control mid-reply: its ⋯ goes, the words stay, nothing is doubled', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const shown = stream(g, ['说明。\n{{pick:x}}\n后面的话。\n', '{{btn:好}}']);
  assert.ok(!shown.includes('⋯') && !shown.includes('{{pick'), shown);
  assert.strictEqual(shown.split('后面的话。').length, 2, shown);
  assert.ok(shown.startsWith('说明。'), shown);
});

ok('a block with no control: nothing is swapped, a ⋯ the persona writes itself stays', () => {
  const b = fakeButler(), g = host.attach(b, render);
  assert.strictEqual(stream(g, ['等等⋯\n', '好的。']), '等等⋯\n好的。');
  assert.strictEqual(g.replaceFrom(), '');
});

ok('the four common errors: their controls stay off screen and out of history, the words show, one rewrite', () => {
  for (const bad of ['{{in:t|type=clock}} {{btn:好}}', '{{in:t|value=21:00}} {{btn:用 21:00 最后一单}}', '```buttons\n[甲] [乙]\n```', '```json\n{"type":"buttons","options":["甲","乙"]}\n```', '{"type":"buttons","options":["甲","乙"]}', '{{pick:x}} {{btn:好}}', '```html\n<form>\n  <button name="c" value="甲">甲</button>\n</form>\n```', '要吗？ {{btn:要}}\n\n还有一件事。 {{btn:好}}']) {
    const b = fakeButler(), g = host.attach(b, render);
    const shown = stream(g, ['说明。\n', bad]);
    const kept = g.settle('说明。\n' + bad, { screen: true });
    assert.strictEqual(shown.trim(), kept, bad);
    assert.ok(kept.startsWith('说明。') && !/\{\{|```|<form|"type"/.test(kept), bad);
    assert.strictEqual(b.submitted.length, 1);
    assert.ok(b.submitted[0].text.startsWith('main/widget_retry::'));
    assert.ok(b.submitted[0].opts.turnMeta.widgetRetry);
    assert.strictEqual(b.lessons.length, 1);
  }
  const b = fakeButler(), g = host.attach(b, render);   // only the controls go: both questions stay on screen
  assert.strictEqual(stream(g, ['要吗？ {{btn:要}}\n\n还有一件事。 {{btn:好}}']).trim(), '要吗？\n\n还有一件事。');
});

ok('a control talked about in code shows as written, no note; inbox turns are not checked at all', () => {
  const b = fakeButler(), g = host.attach(b, render);
  assert.strictEqual(stream(g, ['写法是 `{{btn:确认}}`']), '写法是 `{{btn:确认}}`');
  g.settle('写法是 `{{btn:确认}}` {{btn:好}}', { screen: true });
  assert.strictEqual(b.submitted.length + b.lessons.length, 0);
  const c = fakeButler(); c._turnSourceKind = 'inbox';
  const h = host.attach(c, render);
  assert.strictEqual(stream(h, ['要吗？', '{{pick:x}}']), '要吗？{{pick:x}}');
  h.settle('要吗？{{pick:x}}', { screen: false });
  assert.strictEqual(c.submitted.length + c.lessons.length, 0);
});

ok('a line of nothing but backticked buttons was meant to be tapped: unwrapped on screen and in history', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const t = '好。\n`{{btn:继续}}` `{{btn:先这样}}`';
  assert.strictEqual(stream(g, [t]), '好。\n{{btn:继续}} {{btn:先这样}}');
  assert.strictEqual(g.settle(t, { screen: true }), '好。\n{{btn:继续}} {{btn:先这样}}');
  assert.strictEqual(b.submitted.length + b.lessons.length, 0, 'no rewrite, no ask for buttons');
});

ok('a template variable named in backticks is not a control (a bare one is: {{…}} is reserved, 作者 12-11)', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const t = '末尾加一行「Reply in `{{langName}}`」。\n{{btn:好}}';
  assert.strictEqual(stream(g, [t]), t);
  g.settle(t, { screen: true });
  assert.strictEqual(b.submitted.length + b.lessons.length, 0);
});

ok('lines stream as they are written: code fences named for a language and inline code do not wait for the block end', () => {
  const b = fakeButler(), g = host.attach(b, render);
  assert.strictEqual(g.text('看 `a.js` 和 x<y 这行\n'), '看 `a.js` 和 x<y 这行\n');
  assert.strictEqual(g.text('```bash\nls {a,b}\n'), '```bash\nls {a,b}\n');
  assert.strictEqual(g.text('```\n下面是按钮\n'), '```\n下面是按钮\n');
  assert.strictEqual(g.text('{{btn:好}}'), '', 'a control waits for the block end');
  assert.strictEqual(g.blockDone(), '{{btn:好}}');
});

ok('a <quiet/> line (nothing to say on a self-started turn) is never shown and never kept', () => {
  for (const t of ['<quiet/>', '`<quiet/>`', '<quiet />\n']) {
    const b = fakeButler(), g = host.attach(b, render);
    assert.strictEqual(stream(g, [t.slice(0, 3), t.slice(3)]), '', t);
    assert.strictEqual(g.settle(t, { screen: false }), '', t);
    assert.strictEqual(b.submitted.length + b.lessons.length, 0);
  }
  const b = fakeButler(), g = host.attach(b, render);
  assert.strictEqual(stream(g, ['写 <quiet/> 就不显示']), '写 <quiet/> 就不显示', 'only a line of nothing else');
});

ok('a half line left by a cut stream is dropped at the next step start, so <quiet/> stays a line of its own (12-07)', () => {
  const b = fakeButler(), g = host.attach(b, render);
  g.text('Failed to authenticate: OAuth session expired');   // the stream dies here: no blockDone
  g.discardBlock();   // main.js onStepStart
  assert.strictEqual(stream(g, ['<quiet/>']), '');
});

ok('a form in a ```html fence beside real buttons is code being shown: hinted, not held; an svg fence is a picture', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const t = '例子:\n```html\n<button>保存</button>\n```\n{{btn:好}}';
  assert.strictEqual(stream(g, [t]), t);
  g.settle(t, { screen: true });
  assert.ok(!b.submitted.some((x) => x.text.startsWith('main/widget_retry::')), 'never a rewrite');
  assert.strictEqual(b.lessons[0][1], 1, 'a one-turn hint');
  const gate = require('../core/widget-gate');
  const kinds = ['in', 'sel', 'pick', 'picks', 'btn', 'cmd'];
  assert.deepStrictEqual(gate.check('```svg\n<svg><text>button</text></svg>\n```', { kinds }), []);
  assert.deepStrictEqual(gate.check('```html\n<div>hi</div>\n```', { kinds }), []);
});

ok('personal markers may not carry a `}` inside (md.js:333) — that one is malformed', () => {
  const b = fakeButler(), g = host.attach(b, render);
  assert.strictEqual(stream(g, ['{{btn:a}b}}']), '');
});

ok('{{…}} is reserved for controls: a whole sentence in braces is broken, the same in backticks is talk (作者 12-11)', () => {
  const gate = require('../core/widget-gate'), kinds = ['in', 'sel', 'pick', 'picks', 'btn', 'cmd'];
  const bad = gate.check('桌面上有 4 个文件。 {{4 个就按实数说，够了}} {{要连隐藏项一起看}}', { kinds });
  assert.strictEqual(bad[0] && bad[0].code, 'malformed');
  assert.deepStrictEqual(gate.check('模板里写 `{{name}}` 就会被替换。', { kinds }), []);
  assert.deepStrictEqual(gate.check('好的 {{btn:再查一批}} {{btn:就这些}}', { kinds }), []);
});

ok('a bare {{…}} with no colon is held while streaming and sent back at the end (1.2.8 dev: {{接着查别的}} reached the screen)', () => {
  const b = fakeButler(), g = host.attach(b, render);
  const shown = stream(g, ['三项都查完了。\n\n', '{{接着查别的}} {{把 .log 清一清}}']);
  assert.ok(!shown.includes('{{'), shown);
  g.settle('三项都查完了。\n\n{{接着查别的}} {{把 .log 清一清}}', { screen: true });
  assert.strictEqual(b.submitted.length, 1);
  assert.strictEqual(stream(host.attach(fakeButler(), render), ['模板里写 `{{name}}` 就会被替换。']), '模板里写 `{{name}}` 就会被替换。');
});

ok('the rewrite request spells out the right form: a bare {{text}} is shown as {{btn:text}} (作者 12-11)', () => {
  const b = fakeButler(), g = host.attach(b, (k, v) => v.problems);
  stream(g, ['好了。\n\n{{接着查别的}} {{就这些}}']);
  g.settle('好了。\n\n{{接着查别的}} {{就这些}}', { screen: true });
  const ask = b.submitted[0] && b.submitted[0].text;
  assert.ok(/\{\{btn:text\}\}/.test(ask) && ask.includes('`{{btn:接着查别的}} {{btn:就这些}}`'), ask);
  assert.ok(!/Controls section/.test(ask), ask);
});

ok('raw HTML and wrong parameters are told the shapes to write (作者 12-11: a rejection gives the right form)', () => {
  for (const bad of ['选一个：\n<button>好</button>', '选一个：\n{{sel:city|{"a":1}}}\n{{btn:好}}']) {
    const b = fakeButler(), g = host.attach(b, (k, v) => v.problems);
    stream(g, [bad]);
    g.settle(bad, { screen: true });
    const ask = (b.submitted[0] && b.submitted[0].text) || '';
    assert.ok(ask.includes('{{btn:text}}') && ask.includes('{{sel:key|A,B,C}}'), `${bad} → ${ask}`);
  }
});

ok('a reply with nothing to tap is left alone — whether to give buttons is the assistant\'s call (作者 12-11: 139 asks in 11 days, none for a question)', () => {
  const b = fakeButler(), g = host.attach(b, render);
  g.settle('要我现在改吗？', { screen: true });
  g.settle('这次结果已经更新进记忆。', { screen: true });
  assert.strictEqual(b.submitted.length, 0);
});

ok('the rewrite turn itself is never sent back again', () => {
  const b = fakeButler(); b._turnMetas = [{ widgetRetry: true }];
  const g = host.attach(b, render);
  stream(g, ['{{pick:x|a,b}}']);
  g.settle('{{pick:x|a,b}}', { screen: true });
  assert.strictEqual(b.submitted.length, 0);
});

ok('the controls resent by a retry turn join the last reply, not a bubble of their own (作者 12-03)', () => {
  const b = fakeButler(); b._turnSourceKind = 'auto'; b._turnMetas = [{ widgetRetry: true }];
  const g = host.attach(b, render), convo = [{ role: 'user', text: 'q' }, { role: 'assistant', text: '要我现在改吗？' }];
  assert.ok(g.isRetry());
  assert.strictEqual(g.merge(convo, '{{btn:改}}'), '要我现在改吗？\n\n{{btn:改}}');
  assert.strictEqual(convo.length, 2);
  // an owner line merged into the turn, or no reply to join → a normal turn
  const c = fakeButler(); c._turnSourceKind = 'user'; c._turnMetas = [{ widgetRetry: true }];
  assert.strictEqual(host.attach(c, render).merge([{ role: 'assistant', text: 'a' }], '{{btn:x}}'), '');
  assert.strictEqual(g.merge([{ role: 'assistant', text: 'a' }, { role: 'user', text: 'b' }], '{{btn:x}}'), '');
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  assert.ok(/s\.widgetGate\.merge\(convo/.test(main) && /merged \? '' : cleanText, merged/.test(main));
});

ok('a rewrite with nothing to join onto still reaches the screen as its own bubble (12-16 dev: first reply was only broken buttons, the fixed ones never showed)', () => {
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  const ren = require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'renderer.js'), 'utf8');
  assert.ok(/const alone = !merged && s\.widgetGate\.isRetry\(\)/.test(main) && /merged, alone,/.test(main));
  assert.ok(/else if \(alone && !tab\.activeBubble\) settleBubble\(tab, addMsgTo\(tab, 'assistant', ''\), finalText\)/.test(ren));
});

ok('main.js wires the gate into the stream, the text-done, the discard and the result', () => {
  const main = require('fs').readFileSync(require('path').join(__dirname, 'main.js'), 'utf8');
  assert.ok(/widgetGate\.text\(stripSsmlTagsInline\(s\.hiddenFilter\(t\)\)\)/.test(main));
  assert.ok(/s\.widgetGate\.blockDone\(\)/.test(main) && /s\.widgetGate\.discardBlock\(\)/.test(main));
  assert.ok(/s\.widgetGate\.settle\(/.test(main));
});

console.log(`\n✅ test-widget-gate: ${n} pass / 0 fail`);
