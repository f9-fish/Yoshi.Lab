"""Run with Python Playwright and Chromium. No live network, accounts or real audio."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = 'https://local.test/quick-english.html'


def route(request):
    parsed = urlparse(request.request.url)
    path = (root / parsed.path.lstrip('/')).resolve()
    if parsed.hostname != 'local.test' or not path.is_relative_to(root) or not path.is_file():
        request.abort()
        return
    request.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path.name)[0])


speech = """
window.readings = [];
let active;
Object.defineProperty(window, 'speechSynthesis', {value: {
  speak(u) {
    if (!u.text.trim()) return;
    const answer = document.getElementById('english');
    readings.push([u.text, !answer.hidden && answer.textContent === u.text, Boolean(active)]);
    u.onstart();
    active = setTimeout(() => { active = null; u.onend(); }, 800);
  },
  cancel() {clearTimeout(active); active = null;}
}});
"""


def exercise(browser, width, height):
    errors = []
    page = browser.new_page(viewport=dict(width=width, height=height),
                            is_mobile=width < 1000, has_touch=width < 1000, service_workers='block')
    page.on('pageerror', lambda error: errors.append(error))
    page.set_default_timeout(4000)
    page.route('**/*', route)
    page.add_init_script(speech)
    page.clock.install(time='2026-01-01T00:00:00Z')
    page.clock.pause_at('2026-01-01T00:00:01Z')
    page.goto(url)
    click = page.click
    tick = page.clock.run_for

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if height >= 650:
            assert page.evaluate('document.documentElement.scrollHeight <= innerHeight + 1')

    def reveal_above_play():
        reveal = page.locator('#reveal')
        assert reveal.is_visible()
        button = reveal.bounding_box()
        play = page.locator('#pause').bounding_box()
        assert button['height'] >= 44 and button['width'] >= 140
        assert reveal.evaluate('el => parseFloat(getComputedStyle(el).fontSize) >= 17')
        assert abs(button['x'] + button['width']/2 - play['x'] - play['width']/2) < 1
        assert 0 < play['y'] - button['y'] - button['height'] <= 24
        assert button['y'] >= 0 and button['y'] + button['height'] <= height

    page.wait_for_selector('#start:enabled')
    fits()
    assert page.inner_text('#pool') == '300 件'
    for group in ['seconds', 'liveSeconds']:
        assert page.locator(f'#{group} button').all_text_contents() == ['5秒', '10秒', '無制限']
        assert page.get_attribute(f'#{group} [aria-pressed=true]', 'value') == '10'
        assert page.eval_on_selector_all('#seconds button', 'buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth)')
    assert page.locator('#shuffle').get_attribute('aria-pressed') == 'true'
    click('#category')
    assert page.locator('#categories button').count() == 9
    assert page.evaluate("Array.from(document.querySelectorAll('#categories button')).every(b=>b.scrollWidth<=b.clientWidth)")
    click('[value=daily]')
    click('#shuffle')
    click('#start')
    fits()
    reveal_above_play()
    assert page.inner_text('#japanese') == '今向かってるよ。'
    assert page.is_hidden('#english')
    tick(9999)
    assert page.evaluate('readings.length') == 0
    tick(1)
    assert page.is_hidden('#reveal')
    assert page.inner_text('#english') == "I'm on my way."
    fits()
    tick(2100)
    assert page.is_visible('#note')
    assert page.is_hidden('#reveal')
    fits()
    tick(3300 + 9*15400)
    assert page.inner_text('#finished') == '10'
    assert page.is_visible('#result')
    fits()
    readings = page.evaluate('readings')
    assert len(readings) == 20 and all(row[1] and not row[2] for row in readings)
    assert readings[::2] == readings[1::2]
    click('#review')
    assert page.locator('#rows > div').count() == 10
    click('#list form button')
    click('#fresh')
    assert page.inner_text('#japanese') != '今向かってるよ。'
    click('#pause')
    tick(10000)
    assert page.is_hidden('#english')
    click('#next')
    assert page.inner_text('#number') == '02'
    click('#previous')
    click('#star')
    click('#pause')
    click('#reveal')
    click('#sound')
    click('#replay')
    assert page.evaluate('readings.length') == 22
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    tick(10000)
    assert page.inner_text('#phase') == 'PAUSED'
    assert not page.evaluate("document.body.classList.contains('speaking')")
    click('#exit')
    click('#end')
    assert page.is_visible('#setup')
    page.reload()
    page.wait_for_selector('#start:enabled')
    click('#starred')
    assert page.inner_text('#pool') == '1 件'
    click('#start')
    click('#options')
    click('#liveSeconds [value=unlimited]')
    click('#apply')
    page.wait_for_selector('#training:not(.paused)')
    assert page.is_visible('#manualHint') and page.is_hidden('#timer')
    reveal_above_play()
    tick(60000)
    assert page.is_hidden('#english')
    click('#exit')
    click('#end')
    page.reload()
    page.wait_for_selector('#start:enabled')
    assert page.get_attribute('#seconds [aria-pressed=true]', 'value') == 'unlimited'
    click('#start')
    tick(60000)
    assert page.is_hidden('#english')
    click('#options')
    click('#liveSeconds [value="5"]')
    click('#liveThemes [value="city"]')
    click('#apply')
    page.wait_for_selector('#training:not(.paused)')
    assert page.get_attribute('#scenery', 'data-theme') == 'city'
    reveal_above_play()
    tick(4999)
    assert page.is_hidden('#english')
    tick(1)
    assert page.is_visible('#english')
    click('#fullscreen')
    page.wait_for_selector('#fullscreen[aria-label="全画面を解除"]')
    click('#fullscreen')
    page.wait_for_selector('#fullscreen[aria-label="全画面表示"]')
    click('#star')
    tick(5400)
    click('#restart')
    assert page.is_disabled('#start')
    assert page.evaluate('Object.keys(localStorage)') == ['yoshi.quick-english.v1']
    assert not errors, errors
    page.close()
    print('PASS', width, height, 'auto session, voice synchronization, controls and storage', flush=True)


with sync_playwright() as playwright:
    chromium = playwright.chromium.launch(executable_path='/usr/bin/chromium')
    for size in [(1366, 900), (390, 844), (320, 568), (844, 390)]:
        exercise(chromium, *size)
    page = chromium.new_page(reduced_motion="reduce", viewport=dict(width=390, height=844))
    page.route('**/*', route)
    page.add_init_script("""Object.defineProperty(window, 'speechSynthesis', {value:undefined});
        Object.defineProperty(window, 'localStorage', {get(){ throw Error('unavailable'); }});""")
    page.clock.install()
    page.goto(url)
    assert page.is_disabled('#sound')
    page.click('#count [value="30"]')
    page.click('#themes [value=random]')
    page.click('#start')
    assert page.inner_text('#total') == '30'
    page.click('#star')
    page.click('#reveal')
    assert page.evaluate("getComputedStyle(document.getElementById('english')).animationName") == 'none'
    page.clock.fast_forward(2200)
    assert page.is_visible('#hint')
    page.clock.fast_forward(3400)
    assert page.inner_text('#number') == '02'
    print('PASS unavailable audio and storage, reduced motion')
    chromium.close()
