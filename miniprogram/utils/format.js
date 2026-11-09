// 日期与显示格式化 format.js
// 项目铁律：日期一律本地字符串 YYYY-MM-DD（后端 SQL 用 ::date 比对）

/** 本地日期 YYYY-MM-DD（不用 toISOString，避免时区偏移） */
function todayStr(date) {
  const d = date || new Date();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' + m : m}-${day < 10 ? '0' + day : day}`;
}

/** 日期字符串加/减 n 天 */
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
}

/** 最近 n 天日期数组（含今天，最早在前） */
function lastNDays(n) {
  const arr = [];
  for (let i = n - 1; i >= 0; i--) arr.push(addDays(todayStr(), -i));
  return arr;
}

/** MM-DD 短日期 */
function shortDate(dateStr) {
  return dateStr ? dateStr.slice(5).replace('-', '/') : '';
}

/** 时间戳 → YYYY-MM-DD HH:mm */
function dateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts).replace('T', ' ').slice(0, 16);
  return `${todayStr(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 取头像首字符 */
function avatarChar(user) {
  if (!user) return '?';
  return (user.nickname || user.username || '?').charAt(0).toUpperCase();
}

/** 星期几（中文） */
function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return '日一二三四五六'[new Date(y, m - 1, d).getDay()];
}

module.exports = { todayStr, addDays, lastNDays, shortDate, dateTime, avatarChar, weekday };
