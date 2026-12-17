// 家庭访问控制：多家长共管同一孩子时的统一归属口径
//
// 一个「家庭」= 通过 parent_children 与我共享至少一个孩子的全部家长（含我自己）。
// 列表查询按这个口径放开可见范围；改 / 删 / 审核等写操作必须用同一口径，
// 否则会出现「列表里看得到、一点就 404」的多家长共管问题。

/**
 * 「与 $N 这位家长同属一个家庭的全部家长 id」子查询 SQL 片段。
 * 用法：`WHERE h.parent_id IN (${familyParentIdsSubquery('$1')})`
 *
 * @param {string} placeholder 占位符（如 '$1'），只能传代码里的字面量，不可传用户输入
 * @returns {string}
 */
export const familyParentIdsSubquery = (placeholder = '$1') => `(
  SELECT fp.parent_id FROM parent_children fp
  WHERE fp.child_id IN (
    SELECT cp.child_id FROM parent_children cp WHERE cp.parent_id = ${placeholder}
  )
)`;

export default { familyParentIdsSubquery };
