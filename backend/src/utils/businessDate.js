export const BUSINESS_TIME_ZONE = 'Asia/Shanghai';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const formatBusinessDate = (date = new Date()) => {
  const parts = dateFormatter.formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};

/**
 * 计算当前自然周（周一至周日）的日期范围，用于习惯 / 任务卡片的周格子展示
 *
 * 以业务时区（Asia/Shanghai）的「今天」为基准，向前推到本周一。
 * 未来日期也会返回，由调用方标记 is_future 后留空不展示。
 *
 * @returns {{start: string, end: string, today: string, days: Array<{date: string, weekday: number}>}}
 */
export const getCurrentWeekRange = () => {
  const today = formatBusinessDate();
  // 以业务日期的 UTC 零点为基准做天数运算，避免服务器时区与业务时区不一致导致偏移
  const base = new Date(`${today}T00:00:00Z`);
  // getUTCDay(): 0=周日, 1=周一 ... 6=周六；统一换算成「距周一的天数」
  const offsetToMonday = (base.getUTCDay() + 6) % 7;
  const monday = new Date(base.getTime() - offsetToMonday * 86400000);

  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday.getTime() + i * 86400000);
    days.push({
      date: d.toISOString().slice(0, 10),
      weekday: i + 1, // 1=周一 ... 7=周日
    });
  }

  return {
    start: days[0].date,
    end: days[6].date,
    today,
    days,
  };
};
