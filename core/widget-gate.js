// widget-gate.js — a reply's controls are checked before they reach the screen; a broken one is held
// back and the assistant is asked once to send that part again, written right.
//
// Why code and not the prompt: both editions teach the control syntax and both still get it wrong.
// 作者 11-15 named the four that keep coming back — controls wrapped in code, wrong params, buttons
// in more than one group, choices offered with no button — plus the older ones: a field without a
// button (industry 10-29), ```buttons / JSON "widget" blocks drawn as dead code (personal 11-08/09, 11-22).
// A wrong control format is something the program can see: catch it and send it back.
//
// Per text block (a block ends at each tool call and at the end of the turn), line by line (12-02):
//   - a line with no control in it goes on as it is written; inside a line only from a `{` `<` or
//     backtick on does it wait for the line's end (a `{{word}}` template variable is not a control)
//   - a line with a control, and everything after it in the block, is held to the block's end;
//     a ```json / ```html / unnamed fence is held to its closing ``` and judged alone
//   - opts.placeholder (personal 12-05): a held control line shows as that mark instead and the lines after
//     it keep streaming; at the block's end the host swaps everything from the first mark on for the
//     checked text (replacing() says so) — 作者 12-05: a control mid-reply froze the words after it
//   - a line that is nothing but backticked controls was meant to be tapped: the backticks come off
//   - held part broken → its controls (and only those) stay off the screen, the words around them show;
//     at the turn's end the host asks once for the controls again (main/widget_retry)
// Choices asked in plain words with no button at all are only visible once the reply is complete:
// finalProblems() looks at the whole answer and the host asks for the buttons (main/widget_buttons_retry).
'use strict';

const FIELD = /\{\{(?:in|sel|pick|picks):/;
const BUTTON = /\{\{(?:btn|cmd):/;
// Fenced blocks dressed up as controls: drawn as code, nothing in them is clickable.
const FAKE_FENCE = /^```[ \t]*(widgets?|buttons?|form|controls?|choices?|options?)\b/im;
// JSON objects describing controls, fenced or bare (personal 11-22: {"type":"buttons","options":[…]} in ```json).
const JSON_CONTROL = /\{\s*"(?:type|kind|widget)"\s*:\s*"(?:widgets?|buttons?|form|controls?|choices?|options?|select|input)"/i;
// Hand-written HTML controls are escaped by the renderer into one line of source.
const RAW_HTML = /<(input|button|select|textarea|form)\b/i;
// The same tags in a ```html / ```xml / bare fence: the renderer draws such a fence only when it is an
// <svg>, so a form in it shows as code (personal 11-23, three times in a day). Held back when the block
// has no real button beside it — that is the ask itself; next to real buttons it is probably code being shown.
const HTML_FENCE = /^```[ \t]*(?:html?|xml|svg)?[ \t]*\n([\s\S]*?)^```[ \t]*$/gim;
const fenceControls = (s) => {
  for (const m of String(s).matchAll(HTML_FENCE)) {
    if (!/^\s*<svg\b/i.test(m[1]) && RAW_HTML.test(m[1])) return m[1].match(RAW_HTML)[0];
  }
  return '';
};
const IN_TYPES = new Set(['text', 'number', 'tel', 'date', 'time', 'email', 'password', 'range', 'area']);
const FENCE = /^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm;
const INLINE = /`[^`\n]*`/g;

const stripCode = (s) => String(s).replace(FENCE, '').replace(INLINE, '');

const KINDS = ['in', 'sel', 'pick', 'picks', 'btn', 'cmd', 'ui', 'pin', 'mark'];
// A {{…}} that tries to be a control: a word and a colon, or a control kind's name. A template variable
// named in the text ({{ + one word + }}) is neither and stays plain text (12-02: it held back half a reply).
const CONTROLISH = new RegExp(`\\{\\{\\s*(?:[A-Za-z_-]+\\s*:|(?:${KINDS.join('|')})\\b)`);
// A line that is nothing but backticked controls was meant to be tapped (作者 12-02: real buttons often come
// wrapped in code) — take the backticks off. Words around a backticked control mean it is being talked about.
const tapLines = (kinds) => new RegExp(`^[ \\t]*(?:\`\\{\\{(?:${kinds.join('|')}):[^\`\\n]*?\\}\\}\`[ \\t·|/、,，]*)+$`, 'gm');
function unwrapTaps(text, kinds = KINDS) {
  return String(text || '').replace(tapLines(kinds), (l) => l.replace(/`(\{\{[^`\n]*?\}\})`/g, '$1'));
}
// The pieces to keep off the screen when a held part is broken: every control in it (a half-right group
// is no use), the garbled markers, and the fences / JSON / HTML that pose as controls. The words stay.
function cutsOf(raw, opts = {}) {
  const s = String(raw), cuts = [];
  for (const m of s.matchAll(FENCE)) if (FAKE_FENCE.test(m[0]) || JSON_CONTROL.test(m[0]) || fenceControls(m[0])) cuts.push(m[0]);
  const outside = s.replace(FENCE, '');
  const j = JSON_CONTROL.exec(stripCode(s));
  if (j) {
    const at = s.indexOf(j[0]);
    let d = 0, k = at;
    for (; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) break; }
    if (at >= 0) cuts.push(s.slice(at, k + 1));
  }
  for (const l of outside.split('\n')) if (/<\/?(?:input|button|select|textarea|form|option|label)\b/i.test(l.replace(INLINE, ''))) cuts.push(l);
  const bare = stripCode(s);
  const good = new RegExp(`\\{\\{(?:${(opts.kinds || KINDS).join('|')}):${opts.spec || '[^\\n]*?'}\\}\\}`, 'g');
  cuts.push(...(bare.match(good) || []));
  for (const m of bare.replace(good, '').matchAll(new RegExp(CONTROLISH.source + '[^\\n]*?(?:\\}\\}|$)', 'gm'))) cuts.push(m[0]);
  return [...new Set(cuts.filter(Boolean))];
}
// A line that is only <quiet/> means "nothing to say" on a turn the persona opened itself (daily note,
// checkup): an empty reply makes the Claude Code engine prompt "no visible output" and the persona then
// says something anyway (12-02). Never shown, never kept.
const QUIET = /^[ \t]*`?<quiet\s*\/>`?[ \t]*(?:\n|$)/;
const QUIET_ALL = new RegExp(QUIET.source, 'gm');
/** A finished reply as it is kept: the quiet line gone, backticked buttons unwrapped. */
const forHistory = (text, kinds = KINDS) => unwrapTaps(String(text || '').replace(QUIET_ALL, ''), kinds);
const cut = (text, cuts) => cuts.reduce((t, c) => t.split(c).join(''), String(text || ''))
  .replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');

function parseMarker(kind, spec) {
  const parts = String(spec).split('|').map((x) => x.trim());
  const head = parts.shift() || '';
  const kv = {}, plain = [];
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq > 0 && /^[\w.-]+$/.test(p.slice(0, eq).trim())) kv[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
    else if (p) plain.push(p);
  }
  return { kind, head, kv, plain };
}

function paramProblem(m, opts) {
  const all = [m.head, ...m.plain, ...Object.values(m.kv)].join(' ');
  if (/[{}[\]]/.test(all)) return 'brackets or JSON inside a marker';
  if (['in', 'sel', 'pick', 'picks', 'btn'].includes(m.kind) && !m.head) return 'empty name';
  if (m.kind === 'in' && m.kv.type && !IN_TYPES.has(m.kv.type)) return `unknown input type "${m.kv.type}"`;
  if (['sel', 'pick', 'picks'].includes(m.kind) && !m.plain.length && !m.kv.src) return 'a choice with no options';
  if (m.kind === 'cmd' && typeof opts.commands === 'function') {
    const known = opts.commands();
    if (known && known.length && !known.includes(m.head)) return `unknown command "${m.head}"`;
  }
  // wf_go / wf_finish name a procedure; a made-up one passes the name check and fails only when pressed (11-20 dev: wf=store_setup)
  if (m.kind === 'cmd' && /^wf_(go|finish)$/.test(m.head) && typeof opts.workflows === 'function') {
    const wfs = opts.workflows();
    if (wfs && !wfs.includes(m.kv.wf)) return `unknown procedure "${m.kv.wf || ''}"`;
  }
  return '';
}

/**
 * Problems in a piece of reply text, [] when it is fine.
 * @param opts.kinds     marker kinds this edition draws
 * @param opts.spec      what may stand between `kind:` and `}}` (default: no newline; personal also no `}`)
 * @param opts.commands  optional () → command names a {{cmd:}} may run
 * @param opts.workflows optional () → procedure ids a {{cmd:wf_go|wf=…}} may name
 */
function check(text, opts = {}) {
  const out = [];
  const raw = unwrapTaps(text, opts.kinds || KINDS);
  const fake = FAKE_FENCE.exec(raw);
  if (fake) out.push({ code: 'fake_fence', sample: fake[0].trim() });
  const json = !fake && JSON_CONTROL.exec(raw);
  if (json) out.push({ code: 'json_control', sample: json[0] });
  // a control left in code (not a whole line of them — those were unwrapped above) is being talked about: no note (12-02)
  const s = stripCode(raw);
  if (RAW_HTML.test(s)) out.push({ code: 'raw_html', sample: (s.match(RAW_HTML) || [''])[0] });
  const fenced = fenceControls(raw);
  if (fenced) out.push({ code: BUTTON.test(s) ? 'html_fence_hint' : 'html_fence', sample: fenced });

  const good = new RegExp(`\\{\\{(${(opts.kinds || []).join('|')}):(${opts.spec || '[^\\n]*?'})\\}\\}`, 'g');
  const marks = [];
  let m;
  while ((m = good.exec(s))) marks.push({ at: m.index, end: m.index + m[0].length, text: m[0], ...parseMarker(m[1], m[2]) });
  const rest = s.replace(good, ''), lo = CONTROLISH.exec(rest);
  if (lo) out.push({ code: 'malformed', sample: rest.slice(lo.index).split('\n')[0].slice(0, 60) });
  for (const k of marks) {
    const why = paramProblem(k, opts);
    if (why) { out.push({ code: /^unknown command/.test(why) ? 'unknown_command' : /^unknown procedure/.test(why) ? 'unknown_workflow' : 'bad_params', sample: `${k.text}  (${why})` }); break; }
  }

  // Buttons belong together at the end: words between two buttons mean a second group.
  const btns = marks.filter((k) => k.kind === 'btn' || k.kind === 'cmd');
  for (let i = 1; i < btns.length; i++) {
    const between = s.slice(btns[i - 1].end, btns[i].at).replace(new RegExp(good.source, 'g'), '');
    if (between.replace(/[\s·|/、,，;；:：.。>\-–—*_]+/g, '')) {
      out.push({ code: 'button_groups', sample: `${btns[i - 1].text} … ${btns[i].text}` });
      break;
    }
  }
  if (marks.some((k) => FIELD.test(k.text)) && !btns.length) out.push({ code: 'no_button', sample: (s.match(FIELD) || [''])[0] });
  // A field next to a button that already names one of its values: change the field and the button
  // still says the old one — is it asking or not? (作者 11-16: {{in:time|value=21:00}} + 「用 21:00 最后一单」)
  const values = marks.filter((k) => FIELD.test(k.text))
    .flatMap((k) => [k.kv.value, k.kv.placeholder, ...(k.kind === 'in' ? [] : k.plain.join(',').split(/[,，](?![^(（]*[)）])/))])
    .map((v) => String(v || '').trim()).filter((v) => v.length >= 2);
  const fixed = btns.find((b) => values.some((v) => (b.kind === 'cmd' ? b.kv.label || '' : b.head).includes(v)));
  if (fixed) out.push({ code: 'button_fixes_value', sample: fixed.text });
  return out;
}

/**
 * The whole reply offers nothing to tap. 作者 11-15: almost every reply should end with controls —
 * so on a turn the person started, a reply without a single button or field asks for its next-step
 * buttons; the sample is the question in its last lines when there is one (the choices it lists sit
 * below it), else its last line.
 */
function finalProblems(text) {
  const s = stripCode(unwrapTaps(text)).trim();
  if (!s || BUTTON.test(s) || FIELD.test(s) || /\{\{(?:ui|pin):/.test(s)) return [];
  const tail = s.split('\n').map((l) => l.trim()).filter(Boolean).slice(-6);
  const q = tail.filter((l) => /[?？]/.test(l)).pop();
  return [{ code: q ? 'no_buttons_for_question' : 'no_buttons', sample: (q || tail[tail.length - 1] || '').slice(-80) }];
}

// What the assistant is told about each problem — English, the retry note is not shown to the person.
const HOW = {
  fake_fence: 'a code block used as controls — write controls as {{…}} markers in the text, never inside ```',
  in_code: 'a control marker inside code formatting (backticks or a fence) shows as plain text — if you meant it to be tapped, write it bare; if you were showing how it is written, that is fine',
  json_control: 'controls written as JSON — they show as source text; write one {{btn:…}} per button, bare in the text',
  raw_html: 'HTML form tags — they show as source text; use {{…}} markers',
  html_fence: 'a form or button inside a ```html block — a fence is drawn only when it holds an <svg>, so this shows as code; write one {{btn:…}} per button, bare in the text',
  html_fence_hint: 'a form or button inside a ```html block shows as code — if you meant it to be tapped, write {{btn:…}} bare; if you were showing HTML code, that is fine',
  malformed: 'a {{…}} marker the screen cannot draw — use only the kinds and the shape the Controls section gives',
  bad_params: 'a marker with wrong parameters — `name|A,B,C|key=value`, plain values, no JSON or brackets',
  unknown_command: 'a {{cmd:}} naming a command that does not exist — to open a panel call the plugin_open tool (it draws the panel itself, no button needed); {{cmd:}} only takes the `write:` line of a plugin_find entry',
  unknown_workflow: 'a {{cmd:wf_go}} naming a procedure that does not exist — wf_go only pages through a procedure whose button plugin_open already placed; a one-page panel (e.g. store-setup) opens with the plugin_open tool and the id plugin_find gives',
  button_groups: 'buttons in more than one group — put all buttons together once, at the end of the reply',
  button_fixes_value: 'a button that names a value the field beside it lets them change — to ask for a value keep the field and name the action on the button ("OK", "Save"); to offer a few values drop the field and give one button per value',
  no_button: 'a field with no button — fields never send by themselves; end with one button that sends them',
  no_buttons_for_question: 'a question with nothing to tap — every choice or answer gets buttons',
  buttons_in_panel_turn: 'buttons in a turn that opened a panel — the panel is the reply; they act in it and press its own Save, so write no buttons and no question beside it',
  no_buttons: 'a reply with nothing to tap — end every reply with buttons for the likely next steps',
};
// buttons and commands other than plugin_open (an open-panel button is the panel's own entry)
const TAP = /\{\{(?:btn:[^\n]*?|cmd:(?!plugin_open\b)[^\n]*?)\}\}/;
const TAP_ALL = new RegExp(TAP.source, 'g');
// Only a hint, never held back: the assistant may be talking about how controls are written (作者 11-15).
const SOFT = new Set(['in_code', 'html_fence_hint']);
const describe = (problems) => problems.map((p) => `- ${HOW[p.code] || p.code}: \`${p.sample}\``).join('\n');

function create(opts = {}) {
  const kinds = opts.kinds || KINDS;
  let line = '', sent = 0;   // the line being written, and how much of it is already on screen
  let fence = null;          // inside a ``` fence: { hold, text } — a held one is judged when it closes
  let held = '', holding = false;   // from the first line with a control to the block's end
  const PH = opts.placeholder ? `${opts.placeholder}\n` : '';   // shown where a held line sits (opts.placeholder)
  let swap = false;          // the last blockDone() text replaces the block from the first mark on
  let cuts = [];             // pieces kept off the screen this turn
  let problems = [];
  let soft = [];             // hints only (SOFT): shown as written, the next turn gets one line about it
  let redo = false;          // something kept off still has to reach them (see needsRedo)
  let panel = false;         // plugin_open ran this turn: the panel is the reply, so no buttons (作者 11-20)
  const tapLine = new RegExp(tapLines(kinds).source);

  const controlLine = (l) => {
    const bare = l.replace(INLINE, '');
    return tapLine.test(l.replace(/\n$/, '')) || CONTROLISH.test(bare) || RAW_HTML.test(bare)
      || /^\s*\{\s*$/.test(l) || JSON_CONTROL.test(bare);
  };
  // How much of an unfinished line may go now: up to a `{` `<` or a code span that may hold one.
  const safeEnd = (l, from) => {
    if (/^\s*(``|`?$)/.test(l)) return from;   // may still turn into a fence
    let i = from;
    while (i < l.length) {
      const c = l[i];
      if (c === '{' || c === '<') return i;
      if (c === '`') {
        const close = l.indexOf('`', i + 1);
        if (close < 0 || /[{<]/.test(l.slice(i, close + 1))) return i;
        i = close + 1; continue;
      }
      i++;
    }
    return i;
  };
  const keepOff = (text, hard) => {
    let c = cutsOf(text, opts);
    if (!c.length) c = [text];
    cuts = cuts.concat(c); problems = problems.concat(hard);
    // a block that was nothing but a call to a command that does not exist (11-15 dev: the panel was
    // already opened by plugin_open, then {{cmd:plugin_open}} written beside it) — dropping it loses nothing
    const onlyDeadCmd = hard.every((x) => x.code === 'unknown_command') && !text.replace(/\{\{cmd:[^\n]*?\}\}/g, '').trim();
    if (!onlyDeadCmd) redo = true;
    let shown = cut(text, c);
    if (c.some((x) => text.startsWith(x))) shown = shown.replace(/^[ \t]*\n+/, '');   // the line it led with is gone, so is its break
    return shown.trim() ? shown : '';
  };
  const judgeFence = (f) => {
    const p = check(f, opts), hard = p.filter((x) => !SOFT.has(x.code));
    if (!hard.length) { soft = soft.concat(p); return f; }
    // a form in a ```html fence: beside a real button it is code being shown — the block's end decides
    if (hard.every((x) => x.code === 'html_fence')) { holding = true; held = f; return PH; }
    return keepOff(f, hard);
  };
  // A whole line (with its \n) → what may go on now.
  const onLine = (l) => {
    const rest = l.slice(sent); sent = 0;
    if (fence) {
      fence.text += l;
      const closes = /^[ \t]*```[ \t]*\n?$/.test(l);
      if (!fence.hold) { if (closes) fence = null; return rest; }
      if (!closes) return '';
      const f = fence.text; fence = null;
      return holding ? PH : judgeFence(f);   // past the first mark the block's end judges it with the rest
    }
    if (QUIET.test(l)) return '';
    const open = /^[ \t]*```[ \t]*([^\s`]*)/.exec(l);
    if (open) {
      // a fence named for a language streams; unnamed / json / html / "buttons" ones may pose as controls
      const plain = /^[\w+#.-]+$/.test(open[1]) && !/^(widgets?|buttons?|form|controls?|choices?|options?|json|html?|xml|svg)$/i.test(open[1]);
      fence = { hold: !plain, text: l };
      return plain ? rest : '';
    }
    if (controlLine(l)) { if (!holding) { holding = true; held = rest; } return PH; }
    return rest;
  };
  const endBlock = () => { line = ''; sent = 0; fence = null; held = ''; holding = false; };

  return {
    /** A text chunk on its way to the screen → what may go on now. */
    text(chunk) {
      if (holding && !PH) { held += chunk; return ''; }
      let out = '', c = String(chunk), kept = holding;   // kept: this chunk is already in held
      if (kept) held += c;
      for (let nl = c.indexOf('\n'); nl >= 0; nl = c.indexOf('\n')) {
        line += c.slice(0, nl + 1); c = c.slice(nl + 1);
        const l = line; line = '';
        out += onLine(l);
        if (holding && !kept) { held += c; kept = true; if (!PH) return out; }
      }
      line += c;
      if (fence && fence.hold) return out;
      const e = fence ? line.length : safeEnd(line, sent);
      out += line.slice(sent, e); sent = e;
      return out;
    },
    /** The block ended → the rest of it, with any broken controls taken out. */
    blockDone() {
      let out = '';
      const shown = holding && !!PH;   // a mark is already on screen to swap from
      swap = false;
      if (line && !holding) { const l = line; line = ''; out += onLine(l); }
      if (fence && fence.hold && !holding) { const f = fence.text; fence = null; out += judgeFence(f); }
      if (!shown && PH) out = out.split(PH).join('');   // the hold began just now: no mark ever reached the screen
      if (!holding) { endBlock(); return out; }
      let h = unwrapTaps(held, kinds);
      endBlock();
      swap = shown;
      // the panel is what they act on next; a button beside it competes with its own Save (11-20 dev: 「已经填好了」)
      if (panel && TAP.test(h)) {
        soft.push({ code: 'buttons_in_panel_turn', sample: (h.match(TAP) || [''])[0] });
        h = h.replace(TAP_ALL, '').replace(/[ \t]+\n/g, '\n');
        if (!h.trim()) return out;
      }
      const p = check(h, opts), hard = p.filter((x) => !SOFT.has(x.code));
      soft = soft.concat(p.filter((x) => SOFT.has(x.code)));
      return out + (hard.length ? keepOff(h, hard) : h);
    },
    /** The last blockDone() text replaces what is on screen from the first placeholder on (opts.placeholder). */
    replacing() { return swap; },
    /** What was kept off the screen this turn ('' if nothing) and what was wrong with it. */
    bad() { return cuts.join('\n'); },
    cuts() { return cuts.slice(); },
    /** The turn's text for history: backticked buttons unwrapped, the pieces kept off taken out. */
    scrub(text) { return cut(forHistory(text, kinds), cuts).trim(); },
    problems() { return describe(problems); },
    /** Whether the kept-off part has to be sent again (false: it was only a dead command — just drop it). */
    needsRedo() { return redo; },
    /** Hints from this turn ('' if none) — for a one-turn reminder, nothing is held. */
    hints() { return describe(soft); },
    /** The engine resends this step (cut stream): forget the block it was streaming. */
    discardBlock() { endBlock(); },
    /** Next turn. */
    reset() { endBlock(); cuts = []; problems = []; soft = []; redo = false; panel = false; },
    /** plugin_open ran in this turn: from here on buttons are taken off, and the turn is not asked for any. */
    panelOpened() { panel = true; },
    opened() { return panel; },
  };
}

/** The line already on their screen right above a held part — named in the rewrite request, because
 *  "the sentences before it are on screen" alone got the question written twice (11-16 dev). */
function shownBefore(finalText, held) {
  const t = String(finalText || ''), h = String(held || '').trim();
  const at = h ? t.indexOf(h) : -1;
  const line = (at > 0 ? t.slice(0, at) : '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
  return line ? `"${line.slice(-120)}"` : 'the sentences before it';
}

module.exports = { create, check, finalProblems, describe, shownBefore, unwrapTaps, forHistory, SOFT, FIELD, BUTTON };
