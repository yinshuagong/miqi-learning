"""统计 base.css / components.css 里在 html+js 中零引用的 class。

输出每条规则的行号、选择器、class，便于人工复核后删除。
动态拼接的类名（如 `status-${x}`）会让静态检查漏判，
所以脚本额外检查「class 名的主干是否出现在任何模板字符串里」。
"""
import io
import os
import re

CSS_FILES = ['frontend/css/base.css', 'frontend/css/components.css']
ROOT = 'frontend'


def source_corpus():
    texts = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in ('_demo', 'icons')]
        for name in filenames:
            if name.endswith(('.html', '.js')):
                texts.append(io.open(os.path.join(dirpath, name), encoding='utf-8').read())
    return '\n'.join(texts)


CORPUS = source_corpus()
# 去掉注释，避免文档里提到类名被当成引用（保守：宁可少报）
CORPUS_NC = re.sub(r'/\*.*?\*/', '', CORPUS, flags=re.S)

CLASS_RE = re.compile(r'\.([a-zA-Z][\w-]*)')
RULE_RE = re.compile(r'([^{}]+)\{([^{}]*)\}', re.S)


def analyse(path):
    src = io.open(path, encoding='utf-8').read()
    src = re.sub(r'/\*.*?\*/', lambda m: ' ' * len(m.group(0)), src, flags=re.S)
    dead = []
    for match in RULE_RE.finditer(src):
        selector = ' '.join(match.group(1).split())
        if not selector or selector.startswith('@') or ':' in selector.split(' ')[0][:0]:
            pass
        if selector.startswith('@'):
            continue
        line = src[:match.start(1)].count('\n') + 1
        classes = CLASS_RE.findall(selector)
        if not classes:
            continue
        missing = []
        for cls in classes:
            # 只认「完整类名出现在 html/js 里」或「其主干出现在模板字符串中」
            if re.search(r'\b' + re.escape(cls) + r'\b', CORPUS_NC):
                continue
            stem = cls.split('-')[0]
            if re.search(r'\b' + re.escape(stem) + r'[$`"\']', CORPUS_NC):
                continue
            missing.append(cls)
        if missing and len(missing) == len(classes):
            dead.append((line, selector, ', '.join(missing)))
    return dead


for path in CSS_FILES:
    dead = analyse(path)
    total_lines = sum(1 for _ in io.open(path, encoding='utf-8'))
    print(f'\n=== {path}（{total_lines} 行）疑似零引用规则 {len(dead)} 条 ===')
    for line, selector, classes in dead:
        print(f'  L{line:<5} {selector[:70]:<72} [{classes}]')
