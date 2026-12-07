'use strict';
// api-fail-dump.js — Butler 引擎请求出错时, 把引擎交来的现场(agent-sdk failure-tap.ts)存成一个文件:
// 数据目录/logs/diag/api-fail-<时间>-<人格>.json。
//
// 为什么要有: 网关回 400 之类说「请求坏了」时, 只有当时发出去的完整请求体能告诉我们坏在哪;
// 会话历史只在内存, 事后重建不出来。key 引擎那边已打码; 文件只在用户本机, 要用户自己发来才看得到。
// 带图的请求能有几 MB, 所以只留最近 KEEP 个, 旧的随写随删。
const fs = require('fs');
const path = require('path');
const { paths } = require('../host');

const KEEP = 20;

function dir() { return path.join(paths.dataDir(), 'logs', 'diag'); }

function prune(d) {
  try {
    const old = fs.readdirSync(d).filter((f) => /^api-fail-.*\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP))) fs.unlinkSync(path.join(d, f));
  } catch (_) {}
}

// 给 query options.onRequestFailure 用; 写盘失败只打一行日志, 不影响对话
function sinkFor(persona, model) {
  return (rec) => {
    try {
      const d = dir();
      fs.mkdirSync(d, { recursive: true });
      const stamp = rec.at.replace(/[:.]/g, '-');
      const safe = String(persona || 'unknown').replace(/[\\/:*?"<>|\s]/g, '_');
      const file = path.join(d, `api-fail-${stamp}-${safe}.json`);
      fs.writeFileSync(file, JSON.stringify({ persona, model, ...rec }, null, 1));
      console.error(`[api-fail] ${persona} ${rec.reason} ${rec.status == null ? '' : rec.status} → ${file}`);
      prune(d);
    } catch (e) {
      console.error(`[api-fail] 存现场失败: ${e && e.message}`);
    }
  };
}

module.exports = { sinkFor, dir };
