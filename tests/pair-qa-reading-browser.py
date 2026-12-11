"""Check the reading panel inside the existing PAIR ARENA markup without Firebase."""
import mimetypes
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PAGE = re.sub(r'<script type="module">[\s\S]*?</script>', '', (ROOT / 'pair.html').read_text(), count=1)
CASES = [
    (390, 'iPhone Safari', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1'),
    (768, 'Android Chrome', 'Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'),
    (1366, 'Desktop', None),
]


def route(request):
    url = urlparse(request.request.url)
    if url.hostname != 'local.test':
        request.abort()
        return
    if url.path == '/pair.html':
        request.fulfill(body=PAGE, content_type='text/html; charset=utf-8')
        return
    asset = (ROOT / url.path.lstrip('/')).resolve()
    if not asset.is_relative_to(ROOT) or not asset.is_file():
        request.fulfill(status=404)
        return
    request.fulfill(body=asset.read_bytes(), content_type=mimetypes.guess_type(str(asset))[0] or 'application/octet-stream')


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width, label, ua in CASES:
        options = {'viewport': {'width': width, 'height': 860}, 'has_touch': width < 1000}
        if ua:
            options['user_agent'] = ua
        page = browser.new_page(**options)
        page.route('**/*', route)
        page.goto('https://local.test/pair.html')
        page.evaluate("""() => {
            const game=document.querySelector('#game');
            game.classList.remove('hidden');
            game.dataset.mode='qa';
            game.dataset.turn='asker';
            document.querySelector('#lobby').classList.add('hidden');
            window.utterances=[];
            window.panel=YoshiPairReading.create({
                questionNode:document.querySelector('#english'),
                controls:document.querySelector('#pairReadingControls'),
                voice:{speak(speech){utterances.push(speech)},cancel(){}},
                Utterance:function(text){this.text=text}
            });
            window.room={guestJoined:true,state:{started:true,index:0},count:2,code:'012345',
                side:'A',asker:'A',question:'Did Kazu win an Academy Award in 2018?'};
            panel.set(YoshiPairReading.forAsker(room));
        }""")
        question = page.locator('#english')
        controls = page.locator('#pairReadingControls')
        expect(question.locator('.pair-reading-slash')).to_have_count(1)
        expect(question.locator('.pair-reading-kana')).to_have_count(0)
        normal = controls.get_by_role('button', name='お手本を聞く')
        normal.focus()
        normal.press('Enter')
        assert page.evaluate('utterances[0].rate === 1 && utterances[0].text === room.question')
        page.evaluate("utterances[0].onboundary({name:'word',charIndex:room.question.indexOf('in 2018')})")
        expect(question.locator('.is-speaking')).to_have_text('in 2018?')
        controls.get_by_role('button', name='音声を停止').click()
        expect(question.locator('.is-speaking')).to_have_count(0)
        controls.get_by_role('button', name='ゆっくり聞く').click()
        assert page.evaluate('utterances[1].rate === .75')
        expect(question.locator('.is-speaking')).to_have_count(0)
        controls.get_by_role('button', name='読み方（目安）').click()
        expect(question.locator('.pair-reading-kana')).to_have_count(2)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        controls.get_by_role('button', name='通常表示').click()
        expect(question.locator('.pair-reading-slash')).to_have_count(0)
        page.evaluate("panel.set(YoshiPairReading.forAsker({...room, side:'B'}))")
        expect(controls).to_be_hidden()
        print(f'PASS {width}px {label} layout, keyboard, voice and role change', flush=True)
        page.close()
    browser.close()
