// setup-token-tty.js — 给 `claude setup-token` 一个真终端。
// 它只有在终端里才肯输出: stdio 走管道时 0 字节、浏览器都不弹, 静静挂到超时(2026-09-18 实测)。
//   mac / Linux: 借系统 script 命令套伪终端(ptyWrap), 全自动
//   Windows:     没有 script, 不自动跑; 弹一个真的命令行窗口(openSetupTokenWindow), 用户把 token 贴回设置页
// 不引原生伪终端模块(node-pty): 作者 12-15 定, 原生依赖进安装包风险高, Windows 半自动就够。

// 借系统 script 命令套一个伪终端。mac/BSD: script -q <file> <cmd...> · Linux: script -qec "<cmd>" <file>
function ptyWrap(bin, args) {
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  if (process.platform === 'darwin') return ['script', ['-q', '/dev/null', bin, ...args]];
  if (process.platform === 'linux') return ['script', ['-qec', [bin, ...args].map(q).join(' '), '/dev/null']];
  return [bin, args];
}

// 起一个带伪终端的子进程, 返回统一的小接口: { pid, via, onData(fn), onExit(fn(code)), onError(fn), kill() }。
function spawnTty(bin, args) {
  const { spawn } = require('child_process');
  const [b, argv] = ptyWrap(bin, args);
  const child = spawn(b, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
  return {
    pid: child.pid, via: b,
    onData: (fn) => { child.stdout.on('data', fn); child.stderr.on('data', fn); },
    onExit: (fn) => child.on('exit', fn),
    onError: (fn) => child.on('error', fn),
    kill: () => { try { child.kill(); } catch (_) {} },
  };
}

// Windows: 开一个真的命令行窗口跑 setup-token, 用户从窗口里复制 token 贴回设置页。
function openSetupTokenWindow(bin) {
  if (process.platform !== 'win32') return { ok: false, error: 'only on Windows' };
  try {
    const { spawn } = require('child_process');
    // start 的第一个带引号参数是窗口标题; cmd /k 跑完不关窗, token 留在屏幕上供复制
    const child = spawn('cmd.exe', ['/c', 'start', 'claude setup-token', 'cmd', '/k', bin, 'setup-token'],
      { detached: true, stdio: 'ignore', windowsHide: false });
    // 起不来(找不到 cmd.exe 等)是异步报的, 不接住会掀翻主进程
    child.on('error', (e) => console.error(`[auth/setup-token] 命令行窗口没开起来: ${e && e.message}`));
    child.unref();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

module.exports = { ptyWrap, spawnTty, openSetupTokenWindow };
