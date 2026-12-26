// update-banner.js — when a new version exists, a line hangs at the top of the window: "New version vX (current vY) · Download · Dismiss this version".
// Only downloads once clicked (the author decided this on 11-10); clicking "Download" has the main process download it inside the app (1.3), and this line follows along: Downloading 37% · Cancel → Verifying →
// Downloaded · Open installer · Show in folder; failure offers "Retry · Download in browser · Mirror". Downloading, verifying, and recording dismissals all live in the main process personal/update-check.js.
// 文案四语与样式自带(同 reminder-banner.js)。依赖 renderer.js 的顶层: curLocale。
(function () {
  const L = {
    'zh-CN': { msg: '有新版本 v{v}(当前 v{c})', dl: '下载', mirror: '备用镜像', ignore: '忽略这版',
      going: '正在下载 v{v} … {p}', viaMirror: '(备用镜像)', cancel: '取消', verifying: '正在核对安装包…',
      done: 'v{v} 已下载到「下载」文件夹', unverified: '(没有可核对的校验值)', open: '打开安装包', reveal: '在文件夹中显示',
      failed: '没下载成功', retry: '重试', browser: '用浏览器下载',
      e_checksum_mismatch: '下载的文件校验不对, 已删掉', e_no_checksum: '原址下不下来, 备用镜像的包没法核对, 请用浏览器下载' },
    'zh-TW': { msg: '有新版本 v{v}(目前 v{c})', dl: '下載', mirror: '備用鏡像', ignore: '略過這版',
      going: '正在下載 v{v} … {p}', viaMirror: '(備用鏡像)', cancel: '取消', verifying: '正在核對安裝檔…',
      done: 'v{v} 已下載到「下載」資料夾', unverified: '(沒有可核對的校驗值)', open: '開啟安裝檔', reveal: '在資料夾中顯示',
      failed: '沒有下載成功', retry: '重試', browser: '用瀏覽器下載',
      e_checksum_mismatch: '下載的檔案校驗不符, 已刪除', e_no_checksum: '原址下載失敗, 備用鏡像的檔案無法核對, 請用瀏覽器下載' },
    ja: { msg: '新しいバージョン v{v} があります(現在 v{c})', dl: 'ダウンロード', mirror: 'ミラー', ignore: 'この版をスキップ',
      going: 'v{v} をダウンロード中 … {p}', viaMirror: '(ミラー)', cancel: 'キャンセル', verifying: 'インストーラを確認中…',
      done: 'v{v} を「ダウンロード」フォルダに保存しました', unverified: '(照合できるチェックサムなし)', open: 'インストーラを開く', reveal: 'フォルダで表示',
      failed: 'ダウンロードできませんでした', retry: '再試行', browser: 'ブラウザでダウンロード',
      e_checksum_mismatch: 'ファイルのチェックサムが一致しないため削除しました', e_no_checksum: '公式から取得できず、ミラーのファイルは照合できません。ブラウザでダウンロードしてください' },
    en: { msg: 'New version v{v} is available (you have v{c})', dl: 'Download', mirror: 'Mirror', ignore: 'Skip this version',
      going: 'Downloading v{v} … {p}', viaMirror: ' (mirror)', cancel: 'Cancel', verifying: 'Checking the installer…',
      done: 'v{v} is in your Downloads folder', unverified: ' (no checksum to compare)', open: 'Open installer', reveal: 'Show in folder',
      failed: 'The download did not finish', retry: 'Retry', browser: 'Download in browser',
      e_checksum_mismatch: 'The file did not match its checksum and was deleted', e_no_checksum: 'GitHub could not be reached and the mirror copy cannot be checked; download it in your browser' },
  };
  const s = () => L[curLocale] || L[String(curLocale || '').slice(0, 2)] || L.en;

  const css = document.createElement('style');
  css.textContent = '#updateBar{display:flex;align-items:center;gap:8px;padding:5px 14px;border-bottom:1px solid var(--line);border-left:3px solid var(--accent);background:var(--panel);color:var(--text);font-size:12px}'
    + '#updateBar[hidden]{display:none}'
    + '#updateBar .ub-text{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '#updateBar button{flex:0 0 auto;padding:2px 10px;font-size:12px;border-radius:4px;border:1px solid var(--line);background:var(--panel-2);color:var(--text);cursor:pointer}'
    + '#updateBar button.ub-go{background:var(--accent);border-color:var(--accent);color:#1e1e28}';
  document.head.appendChild(css);

  const bar = document.createElement('div');
  bar.id = 'updateBar';
  bar.hidden = true;
  const anchor = document.getElementById('authBanner');
  anchor.parentNode.insertBefore(bar, anchor.nextSibling);

  let info = { latest: null };
  const btn = (cls, text, action) => {
    const b = document.createElement('button');
    b.className = cls; b.textContent = text;
    b.onclick = () => window.butler.updateAct({ action });
    return b;
  };

  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  function paint() {
    bar.textContent = '';
    bar.hidden = !info.latest;
    if (!info.latest) return;
    const S = s(), d = info.dl || { state: 'idle' }, v = info.latest;
    const t = document.createElement('span');
    t.className = 'ub-text';
    const add = (...bs) => bs.forEach((b) => bar.appendChild(b));
    bar.appendChild(t);
    if (d.state === 'downloading') {
      const p = d.pct != null ? `${d.pct}%` : mb(d.got || 0);
      t.textContent = `⬇️ ${S.going.replace('{v}', v).replace('{p}', p)}${d.mirror ? S.viaMirror : ''}`;
      add(btn('ub-ign', S.cancel, 'cancel'));
    } else if (d.state === 'verifying') {
      t.textContent = `🔍 ${S.verifying}`;
    } else if (d.state === 'done') {
      t.textContent = `✅ ${S.done.replace('{v}', v)}${d.verified ? '' : S.unverified}`;
      add(btn('ub-go', S.open, 'open'), btn('ub-ign', S.reveal, 'reveal'));
    } else if (d.state === 'failed') {
      t.textContent = `⚠️ ${S[`e_${d.error}`] || `${S.failed}(${d.error || ''})`}`;
      add(btn('ub-go', S.retry, 'download'), btn('ub-ign', S.browser, 'browser'), btn('ub-ign', S.mirror, 'mirror'));
    } else {
      t.textContent = `⬆️ ${S.msg.replace('{v}', v).replace('{c}', info.current)}`;
      add(btn('ub-go', S.dl, 'download'), btn('ub-ign', S.ignore, 'ignore'));
    }
  }

  window.butler.onUpdate((d) => { info = d || { latest: null }; paint(); });
  window.butler.onUpdateProgress((d) => { info = { ...info, dl: d }; paint(); });
  window.butler.updateGet().then((d) => { info = d || { latest: null }; paint(); }).catch(() => {});
  document.getElementById('lang').addEventListener('change', () => setTimeout(paint, 300));
})();
