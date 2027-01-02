'use strict';
// 存档暂存 · 补存 (2026-12-31 作者定): 该存档的时候模型用不了(429 额度满 · key 失效 · 5xx · 断网),
// 存档那一轮做不成。以前的结局只有两种: 换接入方式被拦下(人格卡死在坏模型上), 或者清空照做、活白丢。
// 改成: 模型用不了 = 把上次存档以来的对话原话暂存进 <memoryDir>/pending_sediment.json, 放行切换/清空/退出;
// 之后任何一轮正常跑完(换好的新模型 · 恢复了的老模型 · 下次启动的唤醒轮), 闲下来就静默补存一次,
// 补成才删文件, 没补成就留着下次再试。
//
// 「模型用不了」只认结构信号: 接入故障挂起 _authBlocked(consume.js 定罪) 或本轮 is_error(_lastTurnError),
// 不看正文 —— 同 feedback 「判是不是出错只看错误标记」。
const fs = require('fs');
const path = require('path');
const { cfg } = require('../host');

const FILE = 'pending_sediment.json';
const MARK = 'pending_mark.json';   // 最近一次暂存的时刻, 下次暂存从这之后收
const MAX_TURNS = 60;              // 一次暂存最多收多少条原话
const MAX_TURN_CHARS = 4000;       // 单条超长只留头尾
const MAX_TOTAL_CHARS = 60000;     // 整个文件的原话总量上限, 超了先丢最早的
const RETRY_GAP_MS = 10 * 60 * 1000;   // 补存失败后隔多久再试, 免得每轮都去撞

const clip = (t) => (t.length > MAX_TURN_CHARS
  ? t.slice(0, 3000) + `\n…[trimmed for the archive · original length ${t.length}]…\n` + t.slice(-800)
  : t);

const ageLabel = (ms) => (ms < 3600_000 ? `${Math.max(1, Math.round(ms / 60000))} min ago` : `${Math.round(ms / 3600000)} h ago`);

class PendingSedimentMixin {
  _pendingPath() { return path.join(this.memoryDir, FILE); }

  // 上一次存档的时刻 = 那次 _captureRecentTurns 写 ctx_last 的时间。必须在本次 capture 之前读, 否则读到的是自己。
  // 暂存过的也算存过: 分界另记在 pending_mark.json, 不写 ctx_last —— 写了它新会话一开就走唤醒轮, 唤醒轮读到那条没答上的提问
  // 会顺手答掉, 随后重发又答一遍(12-31 dev 实测同一个问题答了两次)。
  _pendingSince() {
    const at = (f, k) => { try { return JSON.parse(fs.readFileSync(path.join(this.memoryDir, f), 'utf8'))[k] || 0; } catch (_) { return 0; } };
    return Math.max(at('ctx_last.json', 'captured_at'), at(MARK, 'at'));
  }

  _modelDown() { return !!(this._authBlocked || this._lastTurnError); }

  // 「同一个模型」按人格配置的接入点认(凭据 + 型号), 不认 this.model —— 那个是会话里存的、开流前可能还是上一个
  _accessKey() { return `${this.accessMode || ''}|${this.credentialId || ''}|${this.preferredModel || this.model || ''}`; }

  _readPending() {
    try { return JSON.parse(fs.readFileSync(this._pendingPath(), 'utf8')); } catch (_) { return null; }
  }

  // 把 since 之后的对话原话追加进暂存文件。返回 { stashed, turns }; 没有原话可存时 stashed=false。
  _stashPendingSediment(reason, since = this._pendingSince()) {
    try {
      const getRecent = this._cb && this._cb.getRecentTurns;
      const all = typeof getRecent === 'function' ? (getRecent(MAX_TURNS * 3) || []) : [];
      const turns = all
        .filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim())
        .filter((t) => !since || !t.ts || t.ts > since)
        .slice(-MAX_TURNS)
        .map((t) => ({ role: t.role, text: clip(t.text), ts: t.ts || 0 }));
      if (!turns.length) return { stashed: false, turns: 0 };
      const data = this._readPending() || { entries: [] };
      data.entries.push({ stashed_at: Date.now(), reason, model: this.model || '', error: String(this._lastTurnError || (this._authBlocked ? 'access blocked' : '')).slice(0, 200), turns });
      // 总量超限: 从最早那批的最早一条开始丢
      let total = data.entries.reduce((n, e) => n + e.turns.reduce((m, t) => m + t.text.length, 0), 0);
      while (total > MAX_TOTAL_CHARS && data.entries.length) {
        const first = data.entries[0];
        const t = first.turns.shift();
        if (t) total -= t.text.length;
        if (!first.turns.length) data.entries.shift();
      }
      data.last_try_at = 0;   // 新进来的活不受上次失败的冷却限制
      fs.writeFileSync(this._pendingPath(), JSON.stringify(data, null, 2));
      fs.writeFileSync(path.join(this.memoryDir, MARK), JSON.stringify({ at: Math.max(...turns.map((t) => t.ts || 0), Date.now()) }));
      console.log(`[pendingSediment] ${this.name} 模型用不了(${reason}) → 暂存 ${turns.length} 条原话, 等模型能用时补存`);
      return { stashed: true, turns: turns.length };
    } catch (e) {
      console.error(`[pendingSediment] ${this.name} 暂存失败: ${e && e.message}`);
      return { stashed: false, turns: 0, error: String(e && e.message || e) };
    }
  }

  // 切换接入方式时(main.js restart-persona): 旧接入挂起中, 最后一条真人消息撞上故障没得到回答 → 交给新会话重发。
  _unansweredAfterFault() { return this._authBlocked && this._lastSubmitPayload ? { ...this._lastSubmitPayload } : null; }

  // 新会话里重发那条没答上的消息: 等补存 · 唤醒 · 清空都过去再发, 补存要先把旧对话存进记忆, 重发的回答才接得上
  async _replayUnanswered(p) {
    // 🔴 不能只靠轮询「补存在不在跑」: 唤醒轮收尾到补存起跑之间有一个空档(kick 走 setTimeout), 轮询恰好落进去就抢先发了
    //    (12-31 dev 实测重发先于补存)。所以这里自己把补存做完: 有暂存就亲自 await 一次, 撞上别人在补就等它补完。
    const t0 = Date.now();
    const settle = async () => {
      while ((this._pendingFlushing || this._waking || this._clearing) && Date.now() - t0 < 15 * 60 * 1000) {
        await new Promise((r) => setTimeout(r, 500));
      }
    };
    await new Promise((r) => setTimeout(r, 2000));   // 让唤醒轮先起来(它挂 _waking)
    await settle();
    if (fs.existsSync(this._pendingPath()) && !this._authBlocked) { await this._flushPendingSediment(); await settle(); }
    if (this._authBlocked || this.shuttingDown) return { replayed: false };
    console.log(`[pendingSediment] ${this.name} 切换前那条没答上的消息 → 在新接入上重发`);
    await this.submit(p.text, p.attachments, p.opts || {});
    return { replayed: true };
  }

  // 一轮正常跑完时调(consume.js): 有暂存就排一次补存, 不阻塞当前收尾。
  _pendingSedimentKick() {
    if (this._pendingFlushing || this.shuttingDown) return;
    if (!fs.existsSync(this._pendingPath())) return;
    setTimeout(() => {
      this._flushPendingSediment().catch((e) => console.error(`[pendingSediment] ${this.name} 补存异常: ${e && e.message}`));
    }, 0);
  }

  async _flushPendingSediment() {
    if (this._pendingFlushing) return { ok: false, reason: 'busy' };
    const data = this._readPending();
    if (!data || !Array.isArray(data.entries) || !data.entries.length) return { ok: false, reason: 'none' };
    // 冷却只对同一个模型: 换了接入方式/型号就是新的机会, 不该还卡在上一个坏模型的冷却里
    if (data.last_try_at && (data.last_try_model || '') === this._accessKey() && Date.now() - data.last_try_at < RETRY_GAP_MS) return { ok: false, reason: 'cooldown' };
    this._pendingFlushing = true;
    try {
      // 等手上那轮、唤醒轮、清空都过去 —— 补存要单独成一轮, 不和别的合并
      while (this._waking || this._clearing) { try { await (this._waking || this._clearing); } catch (_) {} }
      await this._waitIdle(10 * 60 * 1000);
      if (this._authBlocked || this.shuttingDown || this._waking || this._clearing) return { ok: false, reason: 'not_ready' };
      data.last_try_at = Date.now();
      data.last_try_model = this._accessKey();
      data.tries = (data.tries || 0) + 1;
      fs.writeFileSync(this._pendingPath(), JSON.stringify(data, null, 2));
      const first = data.entries[0];
      const turnsBody = data.entries.map((e) => e.turns.map((t) => {
        const d = t.ts ? new Date(t.ts) : null;
        const time = d ? `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
        return `**[${t.role === 'user' ? 'them' : 'me'} · ${time}]**\n${t.text}`;
      }).join('\n\n---\n\n')).join('\n\n---\n\n');
      const body = cfg.render('main/pending_sediment', {
        reason: first.reason || '', ageLabel: ageLabel(Date.now() - first.stashed_at), model: first.model || '', turns: turnsBody,
      });
      const steps0 = this._apiSteps || 0;
      this._lastTurnError = null;
      console.log(`[pendingSediment] ${this.name} 开始补存 · 第 ${data.tries} 次 · ${data.entries.length} 批`);
      await this.runAlone(body, { _bypassClearGate: true, _mute: true }, '补存档');
      const ok = (this._apiSteps || 0) > steps0 && !this._modelDown();
      if (ok) {
        // 补存期间又进来的新暂存要留下: 只删这次念过的那几批
        const now = this._readPending();
        const rest = now && Array.isArray(now.entries) ? now.entries.slice(data.entries.length) : [];
        if (rest.length) fs.writeFileSync(this._pendingPath(), JSON.stringify({ entries: rest }, null, 2));
        else fs.unlinkSync(this._pendingPath());
        console.log(`[pendingSediment] ${this.name} 补存完成, 暂存文件${rest.length ? `剩 ${rest.length} 批` : '已删'}`);
      } else {
        console.error(`[pendingSediment] ${this.name} 补存没成(模型调用 ${(this._apiSteps || 0) - steps0} 次), 暂存留着下次再试`);
      }
      return { ok };
    } finally {
      this._pendingFlushing = false;
    }
  }
}

module.exports = PendingSedimentMixin;
