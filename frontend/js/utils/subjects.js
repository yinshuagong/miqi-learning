/**
 * 科目表工具 subjects.js
 * 米奇学习大闯关
 *
 * 科目中文名的唯一来源是 GET /api/subjects（数据库 subjects 表）。
 * 此前 4 个页面各自硬编码科目名，与库里名称对不上（如库里「综合思维训练」被写成「常识」）。
 *
 * 约定：
 *   - subjectCatalog.load() 返回 [{ id, name, icon, sort_order }]，按 sort_order 排序
 *   - 同一页面多次调用只请求一次（结果缓存）；接口失败时回退到本地兜底表，
 *     兜底名与新库短名一致，页面不会因为接口抖动而空白
 */
(function (global) {
  'use strict';

  /** 兜底科目表：与 backend/db/seeds/01_subjects.sql 保持一致 */
  const FALLBACK = [
    { id: 1, name: '数学', icon: 'math', sort_order: 1 },
    { id: 2, name: '语文', icon: 'chinese', sort_order: 2 },
    { id: 3, name: '英语', icon: 'english', sort_order: 3 },
    { id: 4, name: '科学', icon: 'science', sort_order: 4 },
    { id: 5, name: '思维训练', icon: 'thinking', sort_order: 5 },
  ];

  let cache = null;
  let pending = null;

  /** 归一化并排序服务端返回的科目列表 */
  function normalize(list) {
    return list
      .map((s) => ({
        id: Number(s.id),
        name: String(s.name || '').trim(),
        icon: String(s.icon || ''),
        sort_order: Number(s.sort_order) || 0,
      }))
      .filter((s) => s.id > 0 && s.name)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  }

  /**
   * 加载科目表（缓存 + 并发去重）
   * @param {boolean} [force] - 忽略缓存重新请求
   * @returns {Promise<Array<{id:number,name:string,icon:string,sort_order:number}>>}
   */
  async function load(force) {
    if (cache && !force) return cache;
    if (pending && !force) return pending;

    pending = (async () => {
      try {
        if (global.api && typeof global.api.get === 'function') {
          const res = await global.api.get('/subjects');
          const raw = Array.isArray(res)
            ? res
            : (res && (res.subjects || (res.data && res.data.subjects))) || [];
          const list = normalize(Array.isArray(raw) ? raw : []);
          if (list.length) return list;
        }
      } catch (err) {
        // 接口失败不阻塞页面：用本地兜底名
        console.warn('加载科目表失败，使用本地兜底:', err && err.message ? err.message : err);
      }
      return FALLBACK.map((s) => ({ ...s }));
    })();

    try {
      const list = await pending;
      cache = list;
      return list;
    } finally {
      pending = null;
    }
  }

  /** id → 科目对象 的映射 */
  function toIdMap(list) {
    const map = {};
    (list || []).forEach((s) => { map[s.id] = s; });
    return map;
  }

  global.subjectCatalog = { load, toIdMap, FALLBACK };
})(window);
