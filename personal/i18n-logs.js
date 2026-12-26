// i18n-logs.js — the two record windows opened from a persona card (personal/log-windows.js, 1.3): menu items (logwin_*) ·
// MCP log window (mcplog_*, renderer/mcp-log.js) · chat log window (chatlog_*, renderer/chat-log.js). Kept in its own file: i18n.js is past 500 lines.
module.exports = (UI) => {
  const add = (loc, s) => { if (UI[loc]) Object.assign(UI[loc], s); };
  add('zh-CN', {
    logwin_mcp: 'MCP 记录', logwin_mcp_hint: '外部程序问过什么、人格是怎么答的', logwin_chat: '聊天记录', logwin_chat_hint: '这个人格的全部对话，清空过的也在',
    mcplog_title: 'MCP 记录 · {name}', mcplog_all_from: '全部程序', mcplog_all_status: '全部', mcplog_answered: '已回答', mcplog_pending: '还没回答',
    mcplog_search_ph: '搜问题或回答', mcplog_clear: '清除筛选', mcplog_empty: '没有符合的记录。', mcplog_more: '加载更多', mcplog_keep: '记录保留 {n} 天。',
    mcplog_q: '问', mcplog_a: '答', mcplog_anon: '外部程序',
    chatlog_title: '聊天记录 · {name}', chatlog_search_ph: '搜关键词，回车', chatlog_older: '加载更早的', chatlog_empty: '还没有聊天记录。',
    chatlog_hits: '找到 {n} 条', chatlog_hits_trunc: '找到 {n} 条，显示最新 {m} 条', chatlog_latest: '回到最新', chatlog_nohit: '没找到。',
    chatlog_you: '你', chatlog_system: '系统',
  });
  add('zh-TW', {
    logwin_mcp: 'MCP 紀錄', logwin_mcp_hint: '外部程式問過什麼、人格是怎麼答的', logwin_chat: '聊天紀錄', logwin_chat_hint: '這個人格的全部對話，清空過的也在',
    mcplog_title: 'MCP 紀錄 · {name}', mcplog_all_from: '全部程式', mcplog_all_status: '全部', mcplog_answered: '已回答', mcplog_pending: '還沒回答',
    mcplog_search_ph: '搜問題或回答', mcplog_clear: '清除篩選', mcplog_empty: '沒有符合的紀錄。', mcplog_more: '載入更多', mcplog_keep: '紀錄保留 {n} 天。',
    mcplog_q: '問', mcplog_a: '答', mcplog_anon: '外部程式',
    chatlog_title: '聊天紀錄 · {name}', chatlog_search_ph: '搜關鍵字，按 Enter', chatlog_older: '載入更早的', chatlog_empty: '還沒有聊天紀錄。',
    chatlog_hits: '找到 {n} 則', chatlog_hits_trunc: '找到 {n} 則，顯示最新 {m} 則', chatlog_latest: '回到最新', chatlog_nohit: '沒找到。',
    chatlog_you: '你', chatlog_system: '系統',
  });
  add('en', {
    logwin_mcp: 'MCP log', logwin_mcp_hint: 'What external apps asked and how the persona answered', logwin_chat: 'Chat log', logwin_chat_hint: 'Every conversation with this persona, including cleared ones',
    mcplog_title: 'MCP log · {name}', mcplog_all_from: 'All apps', mcplog_all_status: 'All', mcplog_answered: 'Answered', mcplog_pending: 'Not answered yet',
    mcplog_search_ph: 'Search questions or answers', mcplog_clear: 'Clear filters', mcplog_empty: 'Nothing matches.', mcplog_more: 'Load more', mcplog_keep: 'Records are kept for {n} days.',
    mcplog_q: 'Q', mcplog_a: 'A', mcplog_anon: 'An app',
    chatlog_title: 'Chat log · {name}', chatlog_search_ph: 'Search, then press Enter', chatlog_older: 'Load earlier', chatlog_empty: 'No conversation yet.',
    chatlog_hits: '{n} found', chatlog_hits_trunc: '{n} found, showing the newest {m}', chatlog_latest: 'Back to latest', chatlog_nohit: 'Nothing found.',
    chatlog_you: 'You', chatlog_system: 'System',
  });
  add('ja', {
    logwin_mcp: 'MCP 記録', logwin_mcp_hint: '外部アプリが何を聞き、人格がどう答えたか', logwin_chat: '会話記録', logwin_chat_hint: 'この人格との会話すべて（クリアした分も含む）',
    mcplog_title: 'MCP 記録 · {name}', mcplog_all_from: 'すべてのアプリ', mcplog_all_status: 'すべて', mcplog_answered: '回答済み', mcplog_pending: '未回答',
    mcplog_search_ph: '質問や回答を検索', mcplog_clear: '絞り込みを解除', mcplog_empty: '該当する記録はありません。', mcplog_more: 'さらに読み込む', mcplog_keep: '記録は {n} 日間保存されます。',
    mcplog_q: '問', mcplog_a: '答', mcplog_anon: '外部アプリ',
    chatlog_title: '会話記録 · {name}', chatlog_search_ph: 'キーワードを入れて Enter', chatlog_older: 'さらに前を読み込む', chatlog_empty: 'まだ会話はありません。',
    chatlog_hits: '{n} 件', chatlog_hits_trunc: '{n} 件中、新しい {m} 件を表示', chatlog_latest: '最新に戻る', chatlog_nohit: '見つかりませんでした。',
    chatlog_you: 'あなた', chatlog_system: 'システム',
  });
};
