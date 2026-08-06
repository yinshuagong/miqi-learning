"""用系统 Chrome 无头模式截图"""
from playwright.sync_api import sync_playwright
import os

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

screenshots = []
console_logs = []

with sync_playwright() as p:
    # 用系统 Chrome 而非下载的 chromium
    browser = p.chromium.launch(executable_path=CHROME_PATH)
    page = browser.new_page(viewport={"width": 1280, "height": 900})

    # 捕获控制台日志和错误
    page.on("console", lambda msg: console_logs.append(f"[{msg.type}] {msg.text}"))
    page.on("pageerror", lambda err: console_logs.append(f"[PAGEERROR] {err}"))

    # 1. 截图登录页
    page.goto("file:///D:/miqi/frontend/index.html")
    page.wait_for_timeout(1500)
    page.screenshot(path="D:/miqi/frontend/_screenshot_login.png", full_page=True)
    screenshots.append(("login", "D:/miqi/frontend/_screenshot_login.png"))

    # 2. 截图演示页
    page.goto("file:///D:/miqi/frontend/demo.html")
    page.wait_for_timeout(2500)
    page.screenshot(path="D:/miqi/frontend/_screenshot_demo.png", full_page=True)
    screenshots.append(("demo", "D:/miqi/frontend/_screenshot_demo.png"))

    browser.close()

for name, path in screenshots:
    size = os.path.getsize(path)
    print(f"Screenshot {name}: {path} ({size} bytes)")

print("\n=== Console logs ===")
for log in console_logs:
    print(log)

if not console_logs:
    print("(no console output)")
