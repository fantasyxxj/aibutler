// claude-login.js — Claude 订阅登录(claude auth login --claudeai)这个子进程: 起 · 等它自己退出再判成败 · 用户取消 · 重新打开登录页。
// 从 main.js 挪出来(它已超行数上限); 单飞和登完重建人格仍在 main.js 的 reloginAndRecover。
// 🔴 完成信号只能是【CLI 自己退出】+ 凭证指纹变了, 绝不能一看见指纹变就 kill。
// CLI 一启动就拿 refreshToken 自刷一次 token, 指纹立刻变(2026-08-26 日志: 打开浏览器 1.1 秒就判成功并 kill,
// CLI 起的 localhost 回调服务器随之死, 用户点完授权没人接)。前一代判据 isClaudeLoggedIn 也栽在同一件事上。
// 重新打开: CLI 打出来的备用链接走「把授权码贴回终端」, 我们的子进程没有输入口, 用不了 ——
// 所以是停掉这次、再起一次 CLI, 由它自己再弹一次浏览器。
'use strict';

const TIMEOUT_MS = 600000;

// deps: bin(claude 可执行文件) · readStamp()(凭证指纹) · log · spawn(测试替换)
function create({ bin, readStamp, log = (s) => console.log(s), spawn = require('child_process').spawn }) {
  let cur = null;   // 正在等的那次: { cancel, reopen }

  function run(timeoutMs = TIMEOUT_MS) {
    return new Promise((resolve) => {
      const before = readStamp();
      log(`[auth/relogin] 开始, 旧凭证指纹=${before}`);
      let done = false, child = null, to = null, tail = '';   // tail: CLI 最后吐的几百字, 失败时交给 call-errors.js 认原因(连不上 / 地区)
      const finish = (v) => {
        if (done) return; done = true; cur = null;
        clearTimeout(to);
        try { if (child) child.kill(); } catch (_) {}
        log(`[auth/relogin] 结束 ok=${v.ok} ${v.error || ''}`);
        resolve(v);
      };
      const start = () => {
        let me;
        try {
          me = child = spawn(bin, ['auth', 'login', '--claudeai'], { stdio: ['ignore', 'pipe', 'pipe'] });
          log(`[auth/relogin] child pid=${me.pid}`);
        } catch (e) {
          log(`[auth/relogin] spawn 失败: ${e && e.message}`);
          return finish({ ok: false, code: 'spawn', error: String(e && e.message) });
        }
        try {
          const keep = (d) => { if (me === child) tail = `${tail} ${String(d).trim()}`.slice(-600); };
          me.stdout.on('data', (d) => { keep(d); log(`[auth/relogin][out] ${String(d).trim().slice(0, 300)}`); });
          me.stderr.on('data', (d) => { keep(d); log(`[auth/relogin][err] ${String(d).trim().slice(0, 300)}`); });
        } catch (_) {}
        // 被「重新打开」换下来的旧进程: 它的退出不算数
        me.on('error', (e) => { if (me === child) finish({ ok: false, code: 'spawn', error: String(e && e.message) }); });
        // CLI 退出后再宽限一拍: 凭证落盘可能比进程退出稍晚
        me.on('exit', (code) => { if (me !== child) return; setTimeout(() => {
          const now = readStamp();
          finish(now && now !== before ? { ok: true } : { ok: false, code: 'incomplete', error: `登录未完成 (CLI exit ${code})`, detail: tail.trim() });
        }, 1200); });
      };
      to = setTimeout(() => finish({ ok: false, code: 'timeout', error: '登录超时(10 分钟)' }), timeoutMs);
      cur = {
        cancel: () => { log('[auth/relogin] 用户取消'); finish({ ok: false, error: 'cancelled' }); },
        reopen: () => {
          log('[auth/relogin] 重新打开登录页: 停掉这次, 再起一次');
          const old = child; child = null; tail = '';
          try { if (old) old.kill(); } catch (_) {}
          start();
        },
      };
      start();
    });
  }

  return {
    run,
    cancel: () => { if (!cur) return { ok: false }; cur.cancel(); return { ok: true }; },
    reopen: () => { if (!cur) return { ok: false }; cur.reopen(); return { ok: true }; },
    waiting: () => !!cur,
  };
}

module.exports = { create, TIMEOUT_MS };
