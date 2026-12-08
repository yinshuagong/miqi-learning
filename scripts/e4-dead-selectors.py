"""E4：删掉主题里永不匹配的选择器，并把被内联样式压住的主题色交还给 CSS。

三处：
1. .review-tab.active —— review.js 用的是 aria-pressed，从不加 .active
2. .bar-item.today / .bar-fill.is-today —— parent-dashboard.js 生成的 bar-item 从不带 today
3. .chip.active —— 生产页面里没有这个组合（只有 demo.html 用过）
另外 .subject-bar-fill 的 background 被 JS 内联样式覆盖，主题色永远不生效，
改为内联只提供 --bar-color，颜色由 CSS 决定。
"""
import io

EDITS = {
    'frontend/css/theme-flat.css': [
        # 1. review-tab.active：改为与 aria-pressed 对齐，保留主题想要的配色
        ("""html.theme-flat .review-tab.active {
  background: var(--color-bg-blue);
  color: var(--f-indigo);
  box-shadow: none;
}""",
         """/* review 页的选中态用 aria-pressed 表达（review.js 不加 .active），
   原先写成 .active 导致这条规则从未生效 */
html.theme-flat .review-tab[aria-pressed="true"] {
  background: var(--color-bg-blue);
  color: var(--f-indigo);
  box-shadow: none;
}"""),
        # 2. 柱状图 today 高亮：生成端从不加 today，删除死规则
        ("""html.theme-flat .bar-item.today .bar-fill,
html.theme-flat .bar-fill.is-today {
  background: var(--f-teal);
}

""", ''),
        # 3. chip.active 从选择器组里摘掉（另外两个仍在用）
        ("""html.theme-flat .chip.active,
html.theme-flat .category-chip.active,
html.theme-flat .category-tab.active {""",
         """html.theme-flat .category-chip.active,
html.theme-flat .category-tab.active {"""),
        # 4. 科目错题条：颜色交给 --bar-color
        ("""html.theme-flat .subject-bar-fill {
  background: var(--f-indigo);""",
         """html.theme-flat .subject-bar-fill {
  background: var(--bar-color, var(--f-indigo));"""),
    ],
    'frontend/css/theme-quest.css': [
        ("""html.theme-quest .chip.active,
html.theme-quest .category-chip.active {""",
         """html.theme-quest .category-chip.active {"""),
    ],
    'frontend/css/parent-dashboard.css': [
        (""".subject-bar-fill { display: flex; align-items: center; justify-content: flex-end; height: 100%; min-width: 24px; padding-right: var(--space-2); border-radius: var(--radius-pill); color: var(--color-white); font-size: var(--font-xs); font-weight: 700; }""",
         """/* 颜色由 JS 通过 --bar-color 传入（学科色来自设计令牌），
   这样主题仍能决定缺省色，而不是被内联 background 永久压住 */
.subject-bar-fill { display: flex; align-items: center; justify-content: flex-end; height: 100%; min-width: 24px; padding-right: var(--space-2); border-radius: var(--radius-pill); background: var(--bar-color, var(--color-primary-blue)); color: var(--color-white); font-size: var(--font-xs); font-weight: 700; }"""),
    ],
    'frontend/js/pages/parent-dashboard.js': [
        ("""<div class="subject-bar-fill" style="width:${pct}%;background:${info.color};">${val}</div>""",
         """<div class="subject-bar-fill" style="width:${pct}%;--bar-color:${info.color};">${val}</div>"""),
    ],
}

for path, pairs in EDITS.items():
    src = io.open(path, encoding='utf-8').read()
    for old, new in pairs:
        assert src.count(old) == 1, f'{path}: 匹配 {src.count(old)} 次 -> {old.splitlines()[0][:50]}'
        src = src.replace(old, new)
    io.open(path, 'w', encoding='utf-8', newline='').write(src)
    print('OK', path, len(pairs), '处')
