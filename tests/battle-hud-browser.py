"""Issue #257. Chromium, local files and a fake account, with external access blocked."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORDS = [{'word': w, 'meaning': m} for w, m in zip(
    ['book', 'pen', 'desk', 'window'], ['本[１語]', 'ペン', '机', '窓'])]
ACCOUNT = """
import './learning-xp.js';
window.writes = 0;
window.YoshiAccount = {
  user:{uid:'fixture'}, getSeason:()=>null, leaderboard:async()=>({}),
  records:async()=>Array.from({length:window.attempts},(_,i)=>({
    createdAt:i+1, subject:'英C', lesson:'8', part:'Part 1', xpMode:'vocab', total:4, right:2
  })),
  save(){window.writes++}, syncXP(){window.writes++}
};
"""


def route(request):
    url = urlparse(request.request.url)
    path = (ROOT / url.path.lstrip('/')).resolve()
    if url.hostname != 'local.test' or not path.is_relative_to(ROOT):
        request.abort()
    elif path.name == 'account.js':
        request.fulfill(content_type='text/javascript', body=ACCOUNT)
    elif path.name == 'vocabulary.json':
        request.fulfill(json=[dict(id='8', name='1', subject='英C', words=WORDS)])
    elif path.name == 'studio-content.json':
        request.fulfill(json=[])
    elif path.is_file():
        request.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0])
    else:
        request.fulfill(status=404)


def exercise(browser, previous, perfect):
    page = browser.new_page(reduced_motion='reduce', service_workers='block')
    page.set_default_timeout(10000)
    page.route('**/*', route)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto('https://local.test/index.html?view=subjects')
    page.evaluate('yoshiDataReady.then(()=>true)')
    page.evaluate("n=>{window.attempts=n;document.getElementById('welcomeCover')?.remove()}", previous)
    page.locator('#subjects [data-subject="英C"]').click()
    page.locator('#pickVocab').click()
    page.locator('#unitList button').get_by_text('Lesson 8', exact=True).click()
    expect(page.locator('.battle-head')).to_have_count(0)
    page.locator('#partList button').get_by_text('Part 1', exact=True).click()
    page.locator('#vocabStart').click()
    choices = page.locator('#vocabOptions button')
    expect(choices).to_have_count(4)
    hud = page.locator('#vocabGame .battle-head')
    expect(hud).to_have_count(1)
    expect(hud.get_by_role('progressbar')).to_have_attribute('aria-valuemax', '4')
    if not previous:
        original = choices.first.text_content()
        choices.first.evaluate("b=>b.textContent='長い選択肢'.repeat(18)")
        for width, height in [(390, 844), (768, 1024), (1024, 768), (1366, 860), (844, 390)]:
            page.set_viewport_size(dict(width=width, height=height))
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert choices.evaluate_all("""buttons=>buttons.every((b,i)=>
                getComputedStyle(b,'::before').content.includes('ABCD'[i]) &&
                b.scrollWidth<=b.clientWidth+1 && b.offsetHeight>=44)""")
        choices.first.evaluate('(b,t)=>b.textContent=t', original)
    correct = combo = 0
    for i in range(4):
        ok = perfect or i != 1
        expect(hud.get_by_role('progressbar')).to_have_attribute('aria-valuenow', str(i+1))
        answer = page.evaluate('vocabDeck[vocabIndex].meaning')
        options = choices.all_text_contents()
        assert len(set(options)) == 4 and all('語]' not in option for option in options)
        if answer == '本[１語]':
            answer = '本'
            page.locator('#vocabInitialHint').click()
            visible = page.locator('#vocabOptions button:visible')
            expect(visible).to_have_count(2)
            assert answer in visible.all_text_contents()
            options = [text if choices.nth(j).is_visible() else None for j,text in enumerate(options)]
        button = choices.nth(next(j for j, option in enumerate(options) if option is not None and (option == answer) == ok))
        button.focus()
        page.keyboard.press('Enter')
        correct += int(ok)
        combo = combo+1 if ok else 0
        xp = correct if previous < 4 or correct == 4 else 0
        expect(hud.locator('.battle-stats b').last).to_have_text(f'+{xp} 予定')
        expect(hud.locator('.battle-stats b').first).to_have_text(f'{correct} / {i+1}')
        expect(hud.locator('.battle-combo b')).to_have_text(str(combo))
        expect(page.locator('#vocabOptions .good')).to_have_count(1)
        expect(page.locator('#vocabOptions .bad')).to_have_count(int(not ok))
        if i < 3:
            page.locator('#vocabNext').click()
    assert page.evaluate('window.writes') == 0
    page.set_viewport_size(dict(width=390, height=844))
    page.evaluate('window.YoshiAccount.syncXP=async()=>({totalXP:12})')
    page.locator('#vocabNext').click()
    expect(page.locator('#sessionRate')).to_have_text(str(correct*25))
    expect(page.locator('#sessionScore')).to_have_text(f'{correct} / 4')
    expect(page.locator('#sessionCombo')).to_have_text('4' if perfect else '2')
    # Only the account response determines earned XP, not the estimate above.
    expect(page.locator('#xpCelebrationEarned')).to_have_text('+12 XP')
    page.locator('#xpCelebrationClose').click()
    expect(page.locator('#xpCelebrationOverlay')).to_be_hidden()
    assert page.evaluate('window.writes') == 1
    assert not errors, errors
    page.close()
    print('PASS', previous+1, '回目', correct, '正解', xp, 'XP予定')


def check_lifecycle(browser):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    page.set_content('<section id="session"></section>')
    page.add_style_tag(path=str(ROOT / 'battle-hud.css'))
    page.add_script_tag(path=str(ROOT / 'battle-hud.js'))
    page.evaluate("""() => {
        const hud = YoshiBattle;
        const first = {n:1, size:100, context:'英C', mode:'単語チェック', xp:0};
        hud.open('session',first);
        hud.judge('session', true, new Promise(resolve => window.resolveOld=resolve));
        hud.judge('session', true, 12);
        hud.open('session',{n:2, size:100});
    }""")
    expect(page.locator('.battle-stats b').first).to_have_text('1 / 1')
    expect(page.locator('.battle-combo b')).to_have_text('1')
    assert page.locator('.battle-track').evaluate("e=>e.style.getPropertyValue('--segments')") == '32'
    assert page.locator('.battle-stats').evaluate('e=>getComputedStyle(e).animationName') == 'none'
    page.evaluate("""() => {
        YoshiBattle.open('session',{n:1, size:5, mode:'追加問題', context:'英C', ungraded:true});
        resolveOld(99);
    }""")
    expect(page.locator('.battle-stats b').last).to_have_text('対象外')
    expect(page.locator('.battle-stats b').first).to_have_text('—')
    page.evaluate("""YoshiBattle.open('session',{n:1, size:5, mode:'本文Q&A', context:'英C', pair:true, combo:2})""")
    expect(page.locator('.battle-stats')).to_be_hidden()
    expect(page.locator('.battle-combo b')).to_have_text('2')
    page.evaluate("YoshiBattle.close('session')")
    expect(page.locator('.battle-head')).to_have_count(0)
    page.close()
    print('PASS 多数問・二重通知・遅延応答・自己確認・ペア・表示解除')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    check_lifecycle(browser)
    for attempts, all_correct in [(0, False), (4, False), (4, True)]:
        exercise(browser, attempts, all_correct)
    browser.close()
