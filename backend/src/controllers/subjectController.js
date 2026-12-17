// 科目控制器：科目列表（前端科目中文名的唯一来源）
// 之前前端在 4 个页面各自硬编码「数学/语文/英语/科学/常识」，与 subjects 表里的
// 「小学数学/科学启蒙/综合思维训练」对不上（id 5 语义都不一致）。
// 现在统一由本接口下发，显示名以数据库为准。

import { pool } from '../config/database.js';

/**
 * GET /api/subjects
 * 返回全部科目（按 sort_order 排序）
 * 响应: { success: true, data: { subjects: [{ id, name, icon, sort_order }] } }
 */
export const listSubjects = async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, name, icon, sort_order
       FROM subjects
       ORDER BY sort_order ASC, id ASC`
    );
    res.json({
      success: true,
      data: {
        subjects: result.rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

export default { listSubjects };
