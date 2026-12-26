// famous-names.js — default name for the first persona on the empty-state screen (empty-state.js): a random well-known character
// instead of a fixed 「管家」, with 🎲 for another one (decided 2026-11-11, built 12-12).
// zh-CN / zh-TW: Three Kingdoms · Water Margin · Jin Yong · ja: Three Kingdoms in Japanese kanji · en: public-domain classic characters.
'use strict';

(() => {
  const ZH = '诸葛亮 赵云 关羽 张飞 刘备 曹操 周瑜 孙权 司马懿 陆逊 黄忠 马超 姜维 鲁肃 吕蒙 庞统 郭嘉 荀彧 甘宁 '
    + '宋江 林冲 武松 鲁智深 吴用 燕青 花荣 公孙胜 杨志 '
    + '郭靖 黄蓉 杨过 小龙女 令狐冲 张无忌 乔峰 段誉 虚竹 韦小宝 胡斐 袁承志';
  const TW = '諸葛亮 趙雲 關羽 張飛 劉備 曹操 周瑜 孫權 司馬懿 陸遜 黃忠 馬超 姜維 魯肅 呂蒙 龐統 郭嘉 荀彧 甘寧 '
    + '宋江 林沖 武松 魯智深 吳用 燕青 花榮 公孫勝 楊志 '
    + '郭靖 黃蓉 楊過 小龍女 令狐沖 張無忌 喬峰 段譽 虛竹 韋小寶 胡斐 袁承志';
  const JA = '孔明 趙雲 関羽 張飛 劉備 曹操 周瑜 孫権 司馬懿 陸遜 黄忠 馬超 姜維 魯粛 呂蒙 龐統 郭嘉 荀彧 甘寧 典韋 徐庶 太史慈';
  const EN = 'Sherlock Watson Merlin Robin Alice Lancelot Galahad Guinevere Hamlet Juliet Portia Ariel Prospero Puck '
    + 'Odysseus Athena Hercules Beowulf Aladdin Sinbad Dorothy Heidi Pinocchio Gulliver Crusoe Ivanhoe Nemo Quixote Darcy';
  const LISTS = { 'zh-CN': ZH.split(' '), 'zh-TW': TW.split(' '), ja: JA.split(' '), en: EN.split(' ') };

  // lang = UI locale id; avoid = the name shown now, so 🎲 always changes it
  function pick(lang, avoid) {
    const list = LISTS[lang] || LISTS[String(lang || '').startsWith('zh') ? 'zh-CN' : 'en'];
    const pool = list.filter((n) => n !== avoid);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  window.famousNames = { pick };
})();
