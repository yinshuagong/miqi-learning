"""E1 第二步：删除 base.css 里零引用的工具类。

每条都是「全项目 html/js 里零引用」，已人工复核（含 grep 反查）。
注意：@keyframes fadeIn / slideUp 必须保留——index.html 的内联样式直接用了这两个动画名。
"""
import io

PATH = 'frontend/css/base.css'
src = io.open(PATH, encoding='utf-8').read()

EDITS = [
    # 间距：gap-8 / gap-12 仍在用，只删其余三个
    ('.gap-4 { gap: 4px; }\n', ''),
    ('.gap-16 { gap: 16px; }\n', ''),
    ('.gap-24 { gap: 24px; }\n', ''),

    # 内边距：5 个全零引用，整块删（含注释）
    ('/* 内边距工具类 */\n.p-8 { padding: 8px; }\n.p-12 { padding: 12px; }\n.p-16 { padding: 16px; }\n.p-20 { padding: 20px; }\n.p-24 { padding: 24px; }\n\n', ''),

    # 外边距：mt-16 / mt-24 仍在用
    ('.mt-8 { margin-top: 8px; }\n', ''),
    ('.mt-12 { margin-top: 12px; }\n', ''),
    ('.mb-8 { margin-bottom: 8px; }\n', ''),
    ('.mb-12 { margin-bottom: 12px; }\n', ''),
    ('.mb-16 { margin-bottom: 16px; }\n', ''),
    ('.mb-24 { margin-bottom: 24px; }\n', ''),

    # 圆角：3 个全零引用
    ('/* 圆角工具类 */\n.rounded { border-radius: var(--radius-small); }\n.rounded-lg { border-radius: var(--radius-card); }\n.rounded-full { border-radius: 9999px; }\n\n', ''),

    # 阴影：.shadow 仍在用
    ('.shadow-lg { box-shadow: var(--shadow-hover); }\n', ''),

    # 响应式隐藏：两个都零引用；顺带把 min-width:769px 这个非标准断点一起消掉
    ('  /* 移动端隐藏元素 */\n  .hide-mobile {\n    display: none !important;\n  }\n}', '}'),
    ('@media (min-width: 769px) {\n  /* 桌面端隐藏元素 */\n  .hide-desktop {\n    display: none !important;\n  }\n}\n\n', ''),

    # 动画：bounce / wiggle / pulse 零引用；animate-* 5 个类也零引用
    ('/* ---------- 动画工具类 ---------- */\n', '/* ---------- 动画关键帧 ----------\n   只保留 index.html 内联样式实际用到的 fadeIn / slideUp；\n   原先配套的 .animate-* 工具类全项目零引用，一并删除。 */\n'),
    ('/* 弹跳动画 */\n@keyframes bounce {\n  0%, 100% { transform: translateY(0); }\n  50% { transform: translateY(-10px); }\n}\n\n', ''),
    ('/* 摇摆动画 */\n@keyframes wiggle {\n  0%, 100% { transform: rotate(0deg); }\n  25% { transform: rotate(-5deg); }\n  75% { transform: rotate(5deg); }\n}\n\n', ''),
    ('/* 脉冲动画 */\n@keyframes pulse {\n  0%, 100% { transform: scale(1); }\n  50% { transform: scale(1.05); }\n}\n\n', ''),
    ('.animate-fadeIn { animation: fadeIn 0.3s ease; }\n.animate-slideUp { animation: slideUp 0.4s ease; }\n.animate-bounce { animation: bounce 0.6s ease infinite; }\n.animate-wiggle { animation: wiggle 0.5s ease; }\n.animate-pulse { animation: pulse 2s ease infinite; }\n\n', ''),

    # 表格横向滚动容器：零引用
    ('\n  /* 表格横向滚动 */\n  .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }\n', '\n'),
]

for old, new in EDITS:
    assert src.count(old) == 1, f'匹配失败：{old.splitlines()[0]!r} 出现 {src.count(old)} 次'
    src = src.replace(old, new)

io.open(PATH, 'w', encoding='utf-8', newline='').write(src)
print('已删除', len(EDITS), '组规则')
print('剩余行数：', src.count('\n') + 1)
