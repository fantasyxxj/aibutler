// i18n-callerr.js — call-errors.js 拼的失败原因四语文案: Claude 订阅登录(ce_cl_*) · API key「测试」(ce_key_*) · 拉模型清单(ce_ml_*) · 选档短原因 tier_why_region(其余 tier_why_* 在 i18n.js)。
// 连不上 / 地区被拒后面那句代理状态用 i18n-chatgpt.js 的 cg_err_px_*, 不另写一份。单独成文件同 i18n-chatgpt.js(i18n.js 已过 500 行)。
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };

  add('zh-CN', {
    ce_host_fallback: '服务商的接口',
    tier_why_region: '不对你所在的地区开放',
    ce_cl_region: '没登录成功: Claude 不支持你现在网络所在的地区。',
    ce_cl_network: '没登录成功: 管家连不上 Claude。',
    ce_cl_timeout: '没登录成功: 10 分钟内没在浏览器里完成登录, 再点一次登录。',
    ce_cl_incomplete: '没登录成功: 浏览器里没有完成授权(页面被关掉, 或授权页报了错)。再点一次登录, 在浏览器里点同意授权。',
    ce_cl_spawn: '没登录成功: Claude 登录程序启动不了({err})。重启管家再试, 还不行把这句截图发给我们。',
    ce_cl_other: '没登录成功: {err}',
    ce_key_region: '{host} 不对你现在网络所在的地区开放。',
    ce_key_network: '连不上 {host}。',
    ce_key_auth: 'key 被拒: 填错了、已经删掉, 或者没开通这项服务。到服务商后台核对后重新粘贴。',
    ce_key_quota: 'key 是对的, 但账户没余额或额度用完了。到服务商后台充值, 或换一把 key。',
    ce_key_rate: '请求太频繁, 被服务商限流了。等一两分钟再点「测试」。',
    ce_key_upstream: '{host} 那边出错了({status}), 不是 key 的问题, 过一会儿再试。',
    ce_ml_region: '没拉到模型清单: {host} 不对你现在网络所在的地区开放。',
    ce_ml_network: '没拉到模型清单: 连不上 {host}。',
    ce_ml_auth: '没拉到模型清单: key 被拒({status})。到 系统设置 → 模型服务 里点这把 key 的「测试」看看。',
    ce_ml_status: '没拉到模型清单: {host} 回了 {status}。可以选「其它」手填模型名。',
  });

  add('zh-TW', {
    ce_host_fallback: '服務商的介面',
    tier_why_region: '不對你所在的地區開放',
    ce_cl_region: '沒有登入成功: Claude 不支援你目前網路所在的地區。',
    ce_cl_network: '沒有登入成功: 管家連不上 Claude。',
    ce_cl_timeout: '沒有登入成功: 10 分鐘內沒有在瀏覽器裡完成登入, 再點一次登入。',
    ce_cl_incomplete: '沒有登入成功: 瀏覽器裡沒有完成授權(頁面被關掉, 或授權頁報了錯)。再點一次登入, 在瀏覽器裡點同意授權。',
    ce_cl_spawn: '沒有登入成功: Claude 登入程式無法啟動({err})。重新啟動管家再試, 還是不行請把這句截圖傳給我們。',
    ce_cl_other: '沒有登入成功: {err}',
    ce_key_region: '{host} 不對你目前網路所在的地區開放。',
    ce_key_network: '連不上 {host}。',
    ce_key_auth: 'key 被拒: 填錯了、已經刪掉, 或者沒有開通這項服務。到服務商後台核對後重新貼上。',
    ce_key_quota: 'key 是對的, 但帳戶沒有餘額或額度用完了。到服務商後台儲值, 或換一把 key。',
    ce_key_rate: '請求太頻繁, 被服務商限流了。等一兩分鐘再點「測試」。',
    ce_key_upstream: '{host} 那邊出錯了({status}), 不是 key 的問題, 過一會兒再試。',
    ce_ml_region: '沒有取得模型清單: {host} 不對你目前網路所在的地區開放。',
    ce_ml_network: '沒有取得模型清單: 連不上 {host}。',
    ce_ml_auth: '沒有取得模型清單: key 被拒({status})。到 系統設定 → 模型服務 裡點這把 key 的「測試」看看。',
    ce_ml_status: '沒有取得模型清單: {host} 回了 {status}。可以選「其它」手動填模型名稱。',
  });

  add('en', {
    ce_host_fallback: 'the provider\'s API',
    tier_why_region: 'not available in your region',
    ce_cl_region: 'Login failed: Claude is not available in the region your network is in.',
    ce_cl_network: 'Login failed: aibutler cannot reach Claude.',
    ce_cl_timeout: 'Login failed: it was not finished in the browser within 10 minutes. Click log in again.',
    ce_cl_incomplete: 'Login failed: access was not granted in the browser (the page was closed, or it showed an error). Click log in again and allow access in the browser.',
    ce_cl_spawn: 'Login failed: the Claude login program could not start ({err}). Restart aibutler and try again; if it still fails, send us a screenshot of this line.',
    ce_cl_other: 'Login failed: {err}',
    ce_key_region: '{host} is not available in the region your network is in.',
    ce_key_network: 'Cannot reach {host}.',
    ce_key_auth: 'Key rejected: it is mistyped, was deleted, or this service is not enabled for it. Check it on the provider\'s site and paste it again.',
    ce_key_quota: 'The key is fine, but the account has no balance or its quota is used up. Top up on the provider\'s site, or use another key.',
    ce_key_rate: 'Too many requests, the provider is rate limiting. Wait a minute or two and click "Test" again.',
    ce_key_upstream: '{host} returned an error ({status}). This is not a problem with the key; try again in a while.',
    ce_ml_region: 'Could not load the model list: {host} is not available in the region your network is in.',
    ce_ml_network: 'Could not load the model list: cannot reach {host}.',
    ce_ml_auth: 'Could not load the model list: the key was rejected ({status}). Click "Test" on this key in Settings → Model providers.',
    ce_ml_status: 'Could not load the model list: {host} returned {status}. You can pick "Other" and type the model name.',
  });

  add('ja', {
    ce_host_fallback: 'サービスの API',
    tier_why_region: 'この地域では利用できない',
    ce_cl_region: 'ログインできませんでした: 今のネットワークの地域では Claude を利用できません。',
    ce_cl_network: 'ログインできませんでした: 万能執事から Claude につながりません。',
    ce_cl_timeout: 'ログインできませんでした: 10 分以内にブラウザでのログインが終わりませんでした。もう一度ログインを押してください。',
    ce_cl_incomplete: 'ログインできませんでした: ブラウザで許可が完了していません(ページが閉じられたか、エラーが出ました)。もう一度ログインを押し、ブラウザで許可してください。',
    ce_cl_spawn: 'ログインできませんでした: Claude のログイン用プログラムを起動できません({err})。万能執事を再起動してお試しください。それでもだめならこの行のスクリーンショットを送ってください。',
    ce_cl_other: 'ログインできませんでした: {err}',
    ce_key_region: '今のネットワークの地域では {host} を利用できません。',
    ce_key_network: '{host} につながりません。',
    ce_key_auth: 'キーが拒否されました: 入力ミス、削除済み、またはこのサービスが有効になっていません。サービスの管理画面で確認して貼り直してください。',
    ce_key_quota: 'キーは正しいですが、残高がないか利用枠を使い切っています。サービスの管理画面でチャージするか、別のキーを使ってください。',
    ce_key_rate: 'リクエストが多すぎて制限されています。1〜2 分待ってから「テスト」を押してください。',
    ce_key_upstream: '{host} 側でエラーが出ています({status})。キーの問題ではないので、しばらくしてからお試しください。',
    ce_ml_region: 'モデル一覧を取得できませんでした: 今のネットワークの地域では {host} を利用できません。',
    ce_ml_network: 'モデル一覧を取得できませんでした: {host} につながりません。',
    ce_ml_auth: 'モデル一覧を取得できませんでした: キーが拒否されました({status})。システム設定 → モデル でこのキーの「テスト」を押してみてください。',
    ce_ml_status: 'モデル一覧を取得できませんでした: {host} が {status} を返しました。「その他」を選んでモデル名を入力できます。',
  });
};
