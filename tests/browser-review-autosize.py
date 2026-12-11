"""Run from the repository root with Playwright and BROWSER_EXECUTABLE, if needed."""
import os
import subprocess
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

url = 'http://127.0.0.1:8849/'
server = subprocess.Popen(['python', '-m', 'http.server', '8849', '--bind', '127.0.0.1'],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(30):
        try:
            with urlopen(url, timeout=1):
                break
        except OSError:
            time.sleep(.1)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('BROWSER_EXECUTABLE'), args=['--no-sandbox'])
        for width in [390, 1440]:
            page = browser.new_page(viewport={'width': width, 'height': 844})
            page.goto(url)
            page.locator('#sheet').wait_for()
            notes = [page.get_by_label('科目全体の振り返りメモ'), page.locator('#questions textarea').first]
            for note in notes:
                base = note.evaluate('(node) => node.offsetHeight')
                text = '\n'.join(['日本語の長いコメントです。'] * 8)
                note.fill(text)
                assert note.evaluate('(node) => node.offsetHeight') > base + 60
                assert note.evaluate('(node) => node.clientHeight >= node.scrollHeight')
                page.reload()
                assert note.input_value() == text
                assert note.evaluate('(node) => node.offsetHeight') > base + 60
                note.fill('短いメモ')
                assert note.evaluate('(node) => node.offsetHeight') == base
                note.fill('')
                assert note.evaluate('(node) => node.offsetHeight') == base
            subject = notes[0]
            subject.fill('幅が変わると折り返します。' * 40)
            page.set_viewport_size({'width': 1440, 'height': 844})
            page.wait_for_function("document.querySelector('#subject-review textarea').clientHeight >= document.querySelector('#subject-review textarea').scrollHeight")
            wide = subject.evaluate('(node) => node.offsetHeight')
            page.set_viewport_size({'width': 390, 'height': 844})
            page.wait_for_function("(h) => document.querySelector('#subject-review textarea').offsetHeight > h", arg=wide)
            assert subject.evaluate('(node) => node.clientHeight >= node.scrollHeight')
            print(f'{width}px: grows, shrinks, restores drafts and reflows on resize')
            page.close()
finally:
    server.terminate()
