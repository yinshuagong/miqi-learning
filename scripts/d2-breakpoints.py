"""D2 断点统一：把非标准断点归并到 360 / 768 / 1024 三档。

只改 @media 的数值，不移动规则块——同文件内块的先后顺序不变，
所以声明之间的优先级关系与改造前完全一致。
"""
import io
import re
import glob

FILES = sorted(glob.glob('css/*.css')) + sorted(glob.glob('pages/*.html')) + ['index.html']
MAP = {
    '340': '360',   # 极窄兜底：更窄的手机本来就该吃 360 的规则
    '400': '768',   # 手机紧凑规则：归到唯一移动断点（归 360 会让 390 失去这些规则）
    '480': '768',
    '600': '768',
    '640': '768',
    '900': '1024',  # 平板/窄桌面：归到宽屏断点
}
PATTERN = re.compile(r'@media\s*\(max-width:\s*(\d+)px')

total = 0
detail = {}

for path in FILES:
    src = io.open(path, encoding='utf-8').read()

    def repl(match):
        global total
        value = match.group(1)
        if value not in MAP:
            return match.group(0)
        total += 1
        detail.setdefault(path, []).append(f'{value}->{MAP[value]}')
        return f'@media (max-width: {MAP[value]}px'

    out = PATTERN.sub(repl, src)
    if out != src:
        io.open(path, 'w', encoding='utf-8', newline='').write(out)

for path, items in detail.items():
    print(f'{path}: {", ".join(items)}')
print(f'\n共改写 {total} 处断点')
