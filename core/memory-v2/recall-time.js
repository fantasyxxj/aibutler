'use strict';
// 召回行带时间: 命中行后面带上这条的写入时间(最后一次改命题)和发生时间(happened)。
// 程序不判哪条算数, 只把时间摆出来给模型自己比先后。开关是调参表 recall_show_time(1 开 0 关)。
// 文案模板由调用方传进来(工具层从 main/memory_query_output.json 取), 引擎自己不读配置。
const { tune } = require('./tuning');

function writtenAt(g, id) {
  try {
    const h = (g && g.store && g.store.historyOf ? g.store.historyOf(id, 100) : []).find((x) => x.field === 'claim');
    if (h && h.at) return String(h.at).slice(0, 10);
    const m = g._activeIdx ? g._activeIdx().nodes[id] : null;
    return m && m.created ? String(m.created).slice(0, 10) : '';
  } catch (_) { return ''; }
}

// T = { time_mark: ' 🕒 {{parts}}', time_written: 'written {{d}}', time_happened: 'happened {{d}}', time_sep: ' · ' }
function recallTime(g, id, happened, T) {
  if (tune('recall_show_time') !== 1 || !T || !T.time_mark) return '';
  const fill = (t, v) => String(t || '').replace(/\{\{(\w+)\}\}/g, (_, k) => (v[k] != null ? v[k] : ''));
  const w = writtenAt(g, id);
  const parts = [w && fill(T.time_written, { d: w }), happened && fill(T.time_happened, { d: happened })].filter(Boolean);
  return parts.length ? fill(T.time_mark, { parts: parts.join(T.time_sep || ' · ') }) : '';
}
module.exports = { recallTime };
