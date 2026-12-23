"""Compare Home sizing in Chromium using both touch and desktop contexts."""
import argparse
import json
import mimetypes
import re
import subprocess
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--baseline', default='origin/main')
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
baseline = {
    file: subprocess.check_output(['git', 'show', f'{args.baseline}:{file}'], cwd=root)
    for file in ('index.html', 'home-neon.css', 'quick-home.css', 'wordbook-home.css',
                 'home-card-consistency.css', 'favorites.css')
}

def route(request, before, static=True):
    url = urlparse(request.request.url)
    if url.hostname != 'local.test':
        request.abort()
        return
    file = url.path.lstrip('/')
    path = (root / file).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        request.fulfill(status=404)
        return
    body = baseline[file] if before and file in baseline else path.read_bytes()
    if file == 'index.html' and static:
        body = re.sub(rb'<script\b[^>]*>[\s\S]*?</script>', b'', body, flags=re.I)
    request.fulfill(body=body, content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')

measure = """() => {
    const measure = (el, pseudo) => {
        const css = getComputedStyle(el, pseudo);
        return {height: css.height, width: css.width, padding: css.padding, fontSize: css.fontSize,
            background: css.backgroundImage, border: css.borderColor, transform: css.transform};
    };
    const cards = [...document.querySelectorAll('#subjects .subject-grid > .choice')];
    return {
        viewport: [innerWidth, innerHeight, devicePixelRatio, matchMedia('(pointer:coarse)').matches],
        overflow: document.documentElement.scrollWidth > innerWidth,
        cards: cards.map(card => ({
            ...measure(card), top: card.getBoundingClientRect().top, left: card.getBoundingClientRect().left,
            tone: getComputedStyle(card).getPropertyValue('--card-tone').trim(),
            captionLines: (() => {
                const r = document.createRange();
                r.selectNodeContents(card.querySelector('small'));
                return new Set([...r.getClientRects()].filter(b => b.width > 0).map(b => b.top)).size;
            })(), artwork: measure(card, '::before').background, title: measure(card.querySelector('.growth-subject-name')),
            fits: [...card.querySelectorAll('.growth-subject-name,small,.growth-subject-cta')].every(text => {
                const a = text.getBoundingClientRect(), b = card.getBoundingClientRect();
                return a.width === 0 || (a.left >= b.left - 1 && a.right <= b.right + 1 &&
                    a.top >= b.top - 1 && a.bottom <= b.bottom + 1);
            }),
        })),
        daily: measure(document.querySelector('.daily-hero-link')),
        pair: measure(document.querySelector('#pairFeature .pair-start')),
        ranking: measure(document.querySelector('.home-header-actions [href="./ranking.html"]')),
        mountain: getComputedStyle(document.body).backgroundImage,
    };
}"""

android = 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
cases = [
    ('phone-390', 390, 844, True),
    ('tablet-600', 600, 960, True),
    ('tablet-768', 768, 1024, True),
    ('tablet-800', 800, 1280, True),
    ('tablet-900-landscape', 900, 620, True),
    ('tablet-1024-landscape', 1024, 768, True),
    ('tablet-1280-landscape', 1280, 800, True),
    ('windows-800', 800, 1000, False),
    ('desktop-1366', 1366, 900, False),
]
results = {}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for name, width, height, touch in cases:
        view = {'width': width, 'height': height}
        opts = {'is_mobile': True, 'has_touch': True, 'user_agent': android} if touch else {}
        context = browser.new_context(viewport=view, device_scale_factor=2 if touch else 1, **opts)
        snapshots = {}
        for before in (True, False):
            page = context.new_page()
            page.route('**/*', lambda request: route(request, before))
            page.goto('https://local.test/index.html?view=subjects')
            page.evaluate("document.getElementById('welcomeCover')?.remove();document.body.classList.add('home-dashboard')")
            result = page.evaluate(measure)
            assert result['viewport'][:2] == [width, height]
            assert result['viewport'][3] == touch
            label = 'before' if before else 'after'
            snapshots[label] = result
            page.screenshot(path=args.output / f'{name}-{label}.png', full_page=True, scale='css')
            if not before:
                assert not result['overflow'], name
                assert all(card['fits'] for card in result['cards']), (name, result['cards'])
                page.add_style_tag(content='html { zoom: 1.15 }')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), name
                page.evaluate("document.body.classList.remove('home-dashboard');document.querySelector('#subjects').classList.add('hidden')")
                assert page.evaluate("getComputedStyle(document.querySelector('#pairFeature')).textSizeAdjust") != '100%'
            page.close()
        context.close()
        before, after = snapshots.values()
        assert before['daily'] == after['daily'] and before['ranking'] == after['ranking'], name
        assert before['mountain'] == after['mountain'], name
        # Only Quick English artwork and its announcement may change.
        assert [card['tone'] for card in after['cards']] == [
            '#80c8cc', '#c09ecf', '#e09b9e', '#e4b568', '#83be9c'], name
        for index, (old, new) in enumerate(zip(before['cards'], after['cards'], strict=True)):
            assert all(old[key] == new[key] for key in ('width','height','left','top','padding','transform')), name
            if index == 2:
                assert 'conversation.webp' in new['artwork'], name
                assert old['title'] == new['title'], name
            else:
                assert old == new, (name, index)
            assert new['captionLines'] == 2, (name, new)
        if width >= 701 and name != 'desktop-1366':
            assert all(176 <= float(card['height'][:-2]) <= 252 for card in after['cards']), name
        if name.endswith('-landscape') or name=='desktop-1366':
            assert len({card['top'] for card in after['cards']})==1, name
        results[name] = snapshots
        print(name, before['cards'][0]['height'], '→', after['cards'][0]['height'], flush=True)
    for subject in ('英C', '論表'):
        page = browser.new_page(viewport={'width': 800, 'height': 1280}, is_mobile=True, has_touch=True, user_agent=android)
        page.route('**/*', lambda request: route(request, False, static=False))
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        assert page.locator('#pairFeature .pair-start').get_attribute('href').startswith('./pair.html')
        assert page.locator('.home-header-actions [aria-label="ランキング"]').get_attribute('href') == './ranking.html'
        page.locator(f'#subjects [data-subject="{subject}"]').click()
        page.locator('#modePicker').wait_for(state='visible')
        assert page.evaluate("!document.body.classList.contains('home-dashboard')")
        page.close()
    print('PASS Android tablet subject navigation and Pair/Ranking destinations', flush=True)
    browser.close()
(args.output / 'computed-styles.json').write_text(json.dumps(results, ensure_ascii=False, indent=2))
