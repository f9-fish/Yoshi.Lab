"""Exercise the text typing setup with local-only data and a mocked account."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CARDS = [
    {'subject': '英C', 'id': '8', 'name': '3', 'cards': [['She (ran).', '走った。']]},
    {'subject': '英C', 'id': '8', 'name': '1', 'cards': [['He (left).', '去った。'], ['I (walked) home.', '歩いて帰った。']]},
]
THEMES = {'alpine': 'alpine.webp', 'forest': 'forest.webp', 'city': 'city.webp', 'sunset': 'sunset.webp'}


def route(r):
    url = urlparse(r.request.url)
    if url.hostname != 'local.test':
        r.abort()
        return
    name = url.path.lstrip('/')
    if name == 'lessons.json':
        r.fulfill(json=CARDS)
    elif name in ('vocabulary.json', 'studio-content.json', 'extension_questions.json'):
        r.fulfill(json=[])
    elif name == 'account.js':
        r.fulfill(content_type='text/javascript', body="""window.saved=[];
window.YoshiAccount={user:{uid:'fixture'},getSeason:()=>null,records:async()=>[],leaderboard:async()=>({}),
 save:async(entry,options)=>{saved.push({entry,options});return {...entry,createdAt:Date.now()};},
 syncXP:async({practiceSessions}={})=>({totalXP:14,earnedXP:practiceSessions.length*7})};""")
    elif (path := ROOT / name).is_file():
        r.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        r.fulfill(status=404)


def load(page):
    page.goto('https://local.test/index.html?view=subjects')
    page.wait_for_function("typeof yoshiDataReady!=='undefined'")
    page.evaluate('yoshiDataReady.then(()=>true)')
    page.evaluate("document.getElementById('welcomeCover')?.remove()")


def choose(page, mode='#pickTyping', all_parts=True):
    page.locator('#subjects [data-subject="英C"]').click()
    page.locator(mode).click()
    page.locator('#unitList button').get_by_text('Lesson 8', exact=True).click()
    page.locator('#partList button').nth(-1 if all_parts else 0).click()


def background(page):
    return page.evaluate("getComputedStyle(document.body,'::before').backgroundImage")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width, height in ((390, 844), (768, 850), (1366, 768), (667, 375)):
        page = browser.new_page(viewport={'width': width, 'height': height})
        page.set_default_timeout(7500)
        page.route('**/*', route)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        load(page)
        choose(page)
        expect(page.locator('#clozeSetup')).to_be_visible()
        expect(page.locator('#clozeSetupLesson')).to_contain_text('3問')
        expect(page.locator('#soloBattle')).to_be_hidden()
        expect(page.locator('#soloSessionSettings')).to_be_hidden()
        assert page.evaluate('!running && saved.length===0')
        assert 'forest.webp' in background(page)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if width in (390, 1366):
            page.screenshot(path=f'/tmp/cloze-{width}-setup.png')
        for theme, filename in THEMES.items():
            button = page.locator(f'[data-cloze-theme-choice="{theme}"]')
            button.click()
            expect(button).to_have_attribute('aria-pressed', 'true')
            assert filename in background(page), background(page)
        page.evaluate('Math.random=()=>0')
        page.locator('[data-cloze-theme-choice="random"]').click()
        assert 'alpine.webp' in background(page)
        page.locator('[data-cloze-theme-choice="forest"]').click()
        page.locator('#clozeSetupStart').click()
        expect(page.locator('#clozeSetup')).to_be_hidden()
        expect(page.locator('#soloBattle')).to_be_visible()
        assert 'forest.webp' in background(page)
        expect(page.locator('#question')).to_contain_text('He')
        page.locator('#question input').fill('left')
        page.locator('#soloTypingSubmit').click()
        expect(page.locator('#soloTypingFeedback')).to_contain_text('正解')
        if width in (390, 1366):
            page.screenshot(path=f'/tmp/cloze-{width}-active.png')
        page.locator('#finishSession').click()
        page.wait_for_function('saved.length===1')
        assert page.evaluate("saved[0].entry.part") == '1'
        load(page)
        choose(page, all_parts=False)
        expect(page.locator('#clozeSetup')).to_be_visible()
        expect(page.locator('#clozeSetupLesson')).to_contain_text('2問')
        page.locator('#clozeSetupBack').click()
        expect(page.locator('#parts')).to_be_visible()
        assert 'forest.webp' not in background(page)
        page.locator('#partList button').first.click()
        page.evaluate('Math.random=()=>0')
        page.locator('[data-cloze-order="random"]').click()
        page.locator('[data-cloze-theme-choice="city"]').click()
        page.locator('#clozeSetupStart').click()
        expect(page.locator('#question')).to_contain_text('I')
        assert 'city.webp' in background(page)
        load(page)
        choose(page, mode='#pickText')
        expect(page.locator('#clozeSetup')).to_be_hidden()
        expect(page.locator('#soloSessionSettings')).to_be_visible()
        assert 'city.webp' not in background(page)
        assert not errors, errors
        print(f'PASS: order, single/all parts, four themes, random theme, scoring, back and mode isolation at {width}x{height}', flush=True)
        page.close()
    browser.close()
