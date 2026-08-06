// 艾宾浩斯遗忘曲线复习提醒服务
// 根据艾宾浩斯遗忘曲线，为错题安排科学的复习间隔
// 核心理念：在记忆即将衰退的临界点安排复习，以最少次数达到长期记忆
//
// 复习间隔（天）：[1, 2, 4, 7, 15, 30]
//   第 1 次复习：错题生成后 1 天
//   第 2 次复习：第 1 次复习后 2 天
//   第 3 次复习：第 2 次复习后 4 天
//   第 4 次复习：第 3 次复习后 7 天
//   第 5 次复习：第 4 次复习后 15 天
//   第 6 次复习：第 5 次复习后 30 天（完成后视为掌握）

import { pool } from '../config/database.js';

// 艾宾浩斯复习间隔表（单位：天）
// review_count 对应已完成的复习次数，数组下标即下一次复习应等待的天数
const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30];

// 最高掌握等级：完成全部 6 次复习后达到掌握
const MAX_MASTERY_LEVEL = REVIEW_INTERVALS.length; // 6

/**
 * 工具函数：将 Date 对象格式化为 YYYY-MM-DD 字符串
 *
 * @param {Date} date - 日期对象
 * @returns {string} YYYY-MM-DD 格式日期
 */
const formatDate = (date) => date.toISOString().slice(0, 10);

/**
 * 工具函数：在指定日期上增加若干天，返回 YYYY-MM-DD 格式字符串
 *
 * @param {Date} baseDate - 基准日期
 * @param {number} days - 增加的天数
 * @returns {string} 计算后的 YYYY-MM-DD 日期
 */
const addDays = (baseDate, days) => {
  const result = new Date(baseDate);
  result.setDate(result.getDate() + days);
  return formatDate(result);
};

/**
 * 根据当前复习次数计算下次复习日期
 *
 * 复习次数从 0 开始（0 表示尚未复习，刚加入错题本）：
 *   reviewCount=0 → 1 天后复习
 *   reviewCount=1 → 2 天后复习
 *   ...
 *   reviewCount=5 → 30 天后复习（最后一次）
 *   reviewCount>=6 → 已掌握，返回 null（不再需要复习）
 *
 * @param {number} reviewCount - 当前已完成的复习次数
 * @returns {string|null} 下次复习日期（YYYY-MM-DD），已掌握时返回 null
 */
export const calculateNextReview = (reviewCount) => {
  // 已完成全部复习轮次，标记为掌握
  if (reviewCount >= MAX_MASTERY_LEVEL) {
    return null;
  }

  // 取对应间隔天数，默认取最后一个（防止数组越界）
  const intervalDays = REVIEW_INTERVALS[reviewCount] ?? REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1];
  return addDays(new Date(), intervalDays);
};

/**
 * 获取下次复习的间隔天数（供调试或前端展示用）
 *
 * @param {number} reviewCount - 当前已完成的复习次数
 * @returns {number|null} 间隔天数，已掌握时返回 null
 */
export const getNextInterval = (reviewCount) => {
  if (reviewCount >= MAX_MASTERY_LEVEL) {
    return null;
  }
  return REVIEW_INTERVALS[reviewCount] ?? REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1];
};

/**
 * 查询某儿童所有到期需要复习的错题
 *
 * 筛选条件：
 *   1. 属于该儿童
 *   2. 未掌握（is_mastered = false）
 *   3. 下次复习日期 <= 今天（next_review_date <= CURRENT_DATE）
 *
 * 结果按到期日期升序排列（最该复习的排最前）
 *
 * @param {number} childId - 儿童用户 ID
 * @returns {Promise<Array>} 到期错题列表，包含题目详情
 */
export const getDueReviews = async (childId) => {
  const result = await pool.query(
    `SELECT
       wq.*,
       q.content       AS question_content,
       q.answer        AS question_answer,
       q.explanation   AS question_explanation,
       q.type          AS question_type,
       q.subject_id    AS subject_id,
       q.topic_id      AS topic_id,
       s.name          AS subject_name,
       s.icon          AS subject_icon
     FROM wrong_questions wq
     INNER JOIN questions q ON q.id = wq.question_id
     LEFT JOIN subjects s ON s.id = q.subject_id
     WHERE wq.child_id = $1
       AND wq.is_mastered = false
       AND wq.next_review_date <= CURRENT_DATE
     ORDER BY wq.next_review_date ASC`,
    [childId]
  );

  return result.rows;
};

/**
 * 判断某条错题是否已到期需要复习
 *
 * 满足以下条件即视为到期：
 *   1. 未掌握
 *   2. next_review_date 不为空且 <= 今天
 *
 * @param {Object} wrongQuestion - 错题记录对象
 * @returns {boolean} 是否到期需要复习
 */
export const isDueForReview = (wrongQuestion) => {
  if (!wrongQuestion) {
    return false;
  }

  // 已掌握的错题不再需要复习
  if (wrongQuestion.is_mastered) {
    return false;
  }

  // 没有安排复习日期，视为需要立即复习
  if (!wrongQuestion.next_review_date) {
    return true;
  }

  const today = formatDate(new Date());
  const nextReview = typeof wrongQuestion.next_review_date === 'string'
    ? wrongQuestion.next_review_date
    : formatDate(new Date(wrongQuestion.next_review_date));

  return nextReview <= today;
};

/**
 * 判断某复习次数是否已达最高掌握等级
 *
 * @param {number} reviewCount - 当前已完成的复习次数
 * @returns {boolean} 是否已掌握
 */
export const isMastered = (reviewCount) => reviewCount >= MAX_MASTERY_LEVEL;

/**
 * 获取最高掌握等级（共 6 级）
 *
 * @returns {number} 最高掌握等级
 */
export const getMaxMasteryLevel = () => MAX_MASTERY_LEVEL;

export default {
  REVIEW_INTERVALS,
  calculateNextReview,
  getNextInterval,
  getDueReviews,
  isDueForReview,
  isMastered,
  getMaxMasteryLevel,
};
