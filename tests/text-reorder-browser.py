"""Exercise the English textbook reorder mode without Firebase or external network."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORDS = "we can't see the sea from the well-known hotel, but the sea is nearby today".split()
TEXT = "We (can't)(see) the sea from the well-known hotel, but the sea is nearby today."
TRANSLATION = "ホテルから海は見えませんが、海は近くにあります。"
ALT_MODEL = 'In his high school days, he watched many sci-fi movies.'
ALT_ANSWER = 'He watched many sci-fi movies in his high school days.'


def route(request):
    url = urlparse(request.request.url)
    if url.hostname != 'local.test':
        request.abort()
    elif url.path == '/account.js':
        request.fulfill(body='''window.saved=[];
        window.YoshiAccount={user:{uid:"mock"},subscribe:()=>()=>{},getSeason:()=>null,records:async()=>[],
        save:async(x,o)=>saved.push({x,o}),leaderboard:async()=>({}),
        syncXP:async({textReorderSessionId}={})=>({
          totalXP:5,earnedXP:saved.find(row=>row.o.sessionId===textReorderSessionId).x.right*5
        })};''', content_type='text/javascript')
    elif url.path == '/lessons.json':
        request.fulfill(json=[
            dict(subject='英C', id='8', name='2', cards=[[TEXT, TRANSLATION], [ALT_MODEL, '高校時代に、彼は多くのSF映画を見ました。'], ['I see it.', '見えます。']]),
        ])
    elif (path := ROOT / url.path.lstrip('/')).is_file():
        request.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        request.fulfill(status=404)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width in (320, 390, 1366):
        page = browser.new_page(viewport={'width': width, 'height': 720}, has_touch=width == 390)
        page.set_default_timeout(6500)
        errors = []
        page.on("pageerror", lambda error: errors.append(error))
        page.route('**/*', route)
        page.goto('https://local.test/index.html?view=subjects')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="英C"]').click()
        card = page.locator('#pickTextReorder')
        expect(card).to_be_enabled()
        expect(page.locator('#modePicker .mode-choice:visible')).to_have_count(5)
        expect(card).to_contain_text('+5 XP')
        assert card.evaluate("el=>getComputedStyle(el).transform === 'none' && parseFloat(getComputedStyle(el).borderRadius) >= 12")
        card.click()
        page.locator('#unitList button').get_by_text('Lesson 8', exact=True).click()
        page.locator('#partList button').get_by_text('Part 2', exact=True).click()
        expect(page.locator('#practiceSetup')).to_be_visible()
        expect(page.locator('#textReorderCard')).to_be_hidden()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('#practiceSetupBack').click()
        expect(page.locator('#parts')).to_be_visible()
        assert page.evaluate('window.saved.length===0')
        page.locator('#partList button').get_by_text('Part 2', exact=True).click()
        page.locator('#practiceSetup [data-cloze-theme-choice="city"]').click()
        page.locator('#practiceSetup [data-cloze-order="ordered"]').click()
        page.locator('#practiceSetupStart').click()
        assert page.locator('#textReorderPractice').get_attribute('data-practice-stage')=='session'
        assert page.locator('#textReorderPractice').get_attribute('data-practice-theme')=='city'
        expect(page.locator('#textReorderTranslation')).to_have_text(TRANSLATION)
        expect(page.locator('#textReorderHeading')).to_be_hidden()
        expect(page.locator('#textReorderBack')).to_be_visible()
        pool = page.locator('#textReorderPool')
        answer = page.locator('#textReorderAnswer')
        submit = page.locator('#textReorderSubmit')
        expect(pool.get_by_role('button', name='the', exact=True)).to_have_count(3)
        assert pool.locator('button').all_text_contents() != WORDS
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert pool.locator('button').first.bounding_box()['height'] >= 44
        pick = pool.get_by_role('button', name='the', exact=True).first
        pick.tap() if width == 390 else pick.click()
        answer.get_by_role('button', name='the', exact=True).click()
        expect(pool.get_by_role('button', name='the', exact=True)).to_have_count(3)
        pool.locator('button').first.click()
        page.locator('#textReorderReset').click()
        expect(answer.locator('button')).to_have_count(0)
        expect(submit).to_be_disabled()
        for word in WORDS:
            tile = pool.get_by_role('button', name=word, exact=True).first
            tile.tap() if width == 390 else tile.click()
        assert answer.locator('button').all_text_contents() == WORDS
        expect(pool).to_be_hidden()
        submit.click()
        expect(page.locator('#textReorderFeedback')).to_contain_text('正解！')
        expect(page.locator('#textReorderModel')).to_have_text(TEXT.replace('(can\'t)(see)', "can't see"))
        page.locator('#textReorderNext').click()
        expect(pool.get_by_role('button', name='days,', exact=True)).to_have_count(1)
        for word in 'he watched many sci-fi movies in his high school days,'.split():
            pool.get_by_role('button', name=word, exact=True).click()
        submit.click()
        expect(page.locator('#textReorderFeedback')).to_contain_text('正解！（別解）')
        expect(page.locator('#textReorderModel')).to_have_text(ALT_ANSWER)
        assert answer.locator('button').last.inner_text()=='days'
        assert answer.locator('button').first.evaluate("el=>getComputedStyle(el).opacity")=='1'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if width<=390:
            assert page.locator('#textReorderCard').bounding_box()['height'] < 580
            page.locator('#textReorderCard').screenshot(path=f'/tmp/text-reorder-alternative-{width}.png')
        page.locator('#textReorderNext').click()
        for word in ('it', 'see', 'i'):
            pool.get_by_role('button', name=word, exact=True).click()
        submit.click()
        expect(page.locator('#textReorderFeedback')).to_contain_text('不正解')
        assert answer.locator('button').first.evaluate("el=>getComputedStyle(el).opacity")=='1'
        page.locator('#textReorderNext').click()
        expect(page.locator('#textReorderResult')).to_contain_text('獲得XP 10')
        expect(page.locator('#textReorderHeading')).to_be_visible()
        assert page.evaluate("saved.length===1 && saved[0].x.completedSet && saved[0].x.xpMode==='textReorder' && saved[0].x.right===2 && saved[0].x.total===3")
        page.locator('#xpCelebrationClose').click()
        page.locator('#textReorderBack').click()
        expect(page.locator('#parts')).to_be_visible()
        page.locator('#partList button').get_by_text('Part 2', exact=True).click()
        page.reload()
        expect(page.locator('#parts')).to_be_visible()
        expect(page.locator('#textReorderPractice')).to_be_hidden()
        assert page.evaluate('saved.length===0')
        assert not errors, errors
        print(f'PASS English textbook reorder at {width}px')
        page.close()
