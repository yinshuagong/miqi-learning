// 插入人教版一年级单元结构（数学/语文 上下册）— 生成 SQL 文件后管道导入
import { writeFileSync, unlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';

// subject_id: 1=小学数学 2=小学语文
const units = [
  [1, 1, 1, '准备课（数一数、比多少）'],
  [1, 1, 2, '位置（上下前后左右）'],
  [1, 1, 3, '1~5的认识和加减法'],
  [1, 1, 4, '认识图形（一）：立体图形'],
  [1, 1, 5, '6~10的认识和加减法'],
  [1, 1, 6, '11~20各数的认识'],
  [1, 1, 7, '认识钟表'],
  [1, 1, 8, '20以内的进位加法'],
  [1, 2, 1, '认识图形（二）：平面图形'],
  [1, 2, 2, '20以内的退位减法'],
  [1, 2, 3, '分类与整理'],
  [1, 2, 4, '100以内数的认识'],
  [1, 2, 5, '认识人民币'],
  [1, 2, 6, '100以内的加法和减法（一）'],
  [1, 2, 7, '找规律'],
  [2, 1, 1, '识字（一）：天地人、金木水火土、口耳目、日月水火'],
  [2, 1, 2, '汉语拼音（单韵母、声母、复韵母）'],
  [2, 1, 3, '课文（一）：秋天、小小的船、江南、四季'],
  [2, 1, 4, '识字（二）：画、大小多少、小书包、日月明'],
  [2, 1, 5, '课文（二）：影子、比尾巴、青蛙写诗、雨点儿'],
  [2, 1, 6, '课文（三）：明天要远足、大还是小、项链'],
  [2, 1, 7, '课文（四）：雪地里的小画家、乌鸦喝水、小蜗牛'],
  [2, 2, 1, '识字（一）：春夏秋冬、姓氏歌、小青蛙、猜字谜'],
  [2, 2, 2, '课文（一）：吃水不忘挖井人、我多想去看看、四个太阳'],
  [2, 2, 3, '课文（二）：小公鸡和小鸭子、树和喜鹊、怎么都快乐'],
  [2, 2, 4, '识字（二）：动物儿歌、古对今、操场上、人之初'],
  [2, 2, 5, '课文（三）：静夜思、夜色、端午粽、彩虹'],
  [2, 2, 6, '课文（四）：古诗二首、荷叶圆圆、要下雨了'],
  [2, 2, 7, '课文（五）：文具的家、一分钟、动物王国开大会、小猴子下山'],
];

const rows = units.map(([subjectId, semester, unitNo, name]) =>
  `(${subjectId}, ${semester}, ${unitNo}, '${name.replace(/'/g, "''")}', 1, NOW(), NOW())`
).join(',\n');

const sql = `INSERT INTO topics (subject_id, semester, unit_no, name, grade_level, created_at, updated_at)
VALUES ${rows}
ON CONFLICT DO NOTHING;\n`;

const tmp = 'D:/miqi/backend/scripts/_units.sql';
writeFileSync(tmp, sql);
try {
  const out = execSync('docker exec -i starbean-postgres psql -U miqi -d miqi_learning', { input: sql, encoding: 'utf8' });
  console.log(out.trim().split('\n').slice(-2).join('\n'));
} finally {
  unlinkSync(tmp);
}
// 导出 SQL 文件（供服务器部署使用）
writeFileSync('D:/miqi/backend/scripts/units-grade1.sql', sql);
console.log('已导出 units-grade1.sql');
