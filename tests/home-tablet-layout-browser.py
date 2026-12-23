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
                 'home-card-consistency.css', 'favorites.css', 'library.css', 'summit.css')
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
    ('phone-320', 320, 740, True),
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
                if width <= 600:
                    assert page.locator('.daily-hero-copy').evaluate("""el => {
                        const [title, action, footer] = ['.daily-hero-title','.library-action','.daily-hero-footer']
                            .map(selector => el.querySelector(selector).getBoundingClientRect());
                        return title.right <= action.left + 1 && action.bottom <= footer.top + 1 &&
                            action.width >= 40 && action.height >= 40;
                    }"""), name
                assert all(card['fits'] for card in result['cards']), (name, result['cards'])
                page.add_style_tag(content='html { zoom: 1.15 }')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), name
                page.evaluate("document.body.classList.remove('home-dashboard');document.querySelector('#subjects').classList.add('hidden')")
                assert page.evaluate("getComputedStyle(document.querySelector('#pairFeature')).textSizeAdjust") != '100%'
            page.close()
        context.close()
        before, after = snapshots.values()
        assert 'mountain-desktop-v7.jpg' in after['daily']['background'], name
        if width <= 600:
            assert float(after['daily']['height'][:-2]) <= 165, (name, after['daily'])
        assert float(after['ranking']['height'][:-2]) >= 28, name
        assert len(after['cards']) == 5
        artwork = ['home-training-triptych.png'] * 2 + ['conversation.webp', 'home-training-triptych.png', 'wordbook-card-photo.webp']
        for photo, new in zip(artwork, after['cards'], strict=True):
            assert photo in new['artwork'], (name, new['artwork'])
            assert new['captionLines'] == 1, (name, new)
            assert new['transform'] == 'none', name
            assert 76 <= float(new['height'][:-2]) <= 136, name
        assert len({card['left'] for card in after['cards']}) == 1, name
        assert len({card['width'] for card in after['cards']}) == 1, name
        assert all(a['top'] + float(a['height'][:-2]) <= b['top']
                   for a,b in zip(after['cards'], after['cards'][1:])), name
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
