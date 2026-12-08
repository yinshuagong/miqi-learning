"""E2：把页面内联 <style> 抽成独立 CSS 文件。

为什么要做：内联样式不在 SW 预缓存清单里、无法被版本号管理，也无法被工具链处理。

关键约束：抽出的 <link> 必须放在原来 <style> 的**同一位置**，
这样层叠顺序（同优先级后写者胜）与改造前完全一致，视觉才可能零变化。
"""
import io
import re
import sys

PAGES = {
    'review': 'review.css',
    'question-manage': 'question-manage.css',
    'points': 'points.css',
    'points-deduct': 'points-deduct.css',
}

HEADER = """/* {title} 页专属样式
 *
 * 原先写在该页 <head> 的 <style> 里。抽出来的原因：
 * 内联样式不进 SW 预缓存清单、无法被 ?v= 版本号管理，也无法被任何工具处理。
 * 页面里的 <link> 保持原先 <style> 的位置，层叠顺序不变。
 */
"""

TITLES = {
    'review': '审核中心',
    'question-manage': '题库管理',
    'points': '积分明细',
    'points-deduct': '积分扣除',
}

for page, css_name in PAGES.items():
    html_path = f'frontend/pages/{page}.html'
    src = io.open(html_path, encoding='utf-8').read()
    match = re.search(r'[ \t]*<style>\n(.*?)\n[ \t]*</style>', src, re.S)
    if not match:
        print(f'跳过 {page}：没有匹配到单行 <style> 块')
        continue
    body = match.group(1)
    css_path = f'frontend/css/{css_name}'
    io.open(css_path, 'w', encoding='utf-8', newline='').write(
        HEADER.format(title=TITLES[page]) + body + '\n'
    )
    replacement = f'  <link rel="stylesheet" href="../css/{css_name}">'
    src = src[:match.start()] + replacement + src[match.end():]
    io.open(html_path, 'w', encoding='utf-8', newline='').write(src)
    print(f'{page}: 抽出 {body.count(chr(10)) + 1} 行 → css/{css_name}')
