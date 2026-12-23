"""Check compact Lesson selection and navigation without contacting production."""
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIREBASE = {
    'firebase-app.js': 'export const initializeApp=()=>({});',
    'firebase-auth.js': '''export const getAuth=()=>({currentUser:{uid:"mock",isAnonymous:true}}),
        signInAnonymously=async()=>{}, onAuthStateChanged=()=>{}, inMemoryPersistence="memory",
        browserSessionPersistence="session", setPersistence=async()=>{};''',
    'firebase-database.js': '''export const getDatabase=()=>({}), ref=(_,path)=>path,
        onValue=(_,fn)=>{fn({val:()=>0});return ()=>{};}, runTransaction=async()=>{}, set=async()=>{};''',
}


def route(request):
    url = urlparse(request.request.url)
    filename = url.path.rsplit('/', 1)[-1]
    if url.hostname == 'www.gstatic.com' and filename in FIREBASE:
        request.fulfill(body=FIREBASE[filename], content_type='text/javascript')
    elif url.hostname != 'local.test':
        request.abort()
    elif url.path == '/account.js':
        request.fulfill(body='''window.YoshiAccount={user:null,subscribe:()=>()=>{}};''',
                        content_type='text/javascript')
    elif url.path == '/lessons.json':
        lessons = json.loads((ROOT / 'lessons.json').read_text())
        lessons.append(dict(subject='英C', id='99 An unusually long lesson title for a narrow smartphone layout',
                            name='1', cards=[['I (see) it.', '見えます。']]))
        request.fulfill(json=lessons)
    elif (path := ROOT / url.path.lstrip('/')).is_file():
        request.fulfill(body=path.read_bytes(),
                        content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        request.fulfill(status=404)


def assert_layout(page, selector, width, minimum=None):
    root = page.locator(selector)
    expect(root.locator('.lesson-season-group').first).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for group in root.locator('.lesson-season-group').all():
        heading = group.locator('h3').bounding_box()
        buttons = group.locator('button').all()
        assert heading['y'] + heading['height'] <= buttons[0].bounding_box()['y'] + 1
        assert all(button.bounding_box()['height'] >= (minimum or (44 if width == 390 else 40))
                   for button in buttons)
        assert buttons[0].evaluate("el=>getComputedStyle(el).transform==='none'")
    return root


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width in (390, 1366):
        page = browser.new_page(viewport={'width': width, 'height': 900})
        page.set_default_timeout(8000)
        page.route('**/*', route)
        for mode in ('pickText', 'pickTyping', 'pickVocab', 'pickVocabTyping', 'pickTextReorder'):
            page.goto('https://local.test/index.html?view=subjects&case='+mode)
            page.evaluate("document.getElementById('welcomeCover')?.remove()")
            page.locator('#subjects [data-subject="英C"]').click()
            page.locator('#'+mode).click()
            units = assert_layout(page, '#unitList', width)
            expect(units.locator('h3').first).to_have_text('SEASON 01')
            if mode in ('pickText', 'pickTyping', 'pickTextReorder'):
                expect(units.locator('h3').last).to_have_text('未分類')
            season_two = units.locator('section').filter(has=page.get_by_role('heading', name='SEASON 02', exact=True))
            season_two.get_by_text('Lesson 8', exact=True).click()
            parts = page.locator('#partList button')
            expect(parts.first).to_be_visible()
            assert parts.first.evaluate("el=>getComputedStyle(el).transform==='none' && el.getBoundingClientRect().height>=44")
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if mode == 'pickTextReorder':
                page.locator('#partList').screenshot(path=f'/tmp/yoshilab-part-buttons-{width}.png')
                parts.get_by_text('Part 2', exact=True).click()
                expect(page.locator('#textReorderHeading')).to_have_text('Lesson 8 / Part 2｜本文並べ替え')
        for mode, destination in (
            ('pickText', '#practice'), ('pickTyping', '#practice'),
            ('pickVocab', '#vocabPractice'), ('pickVocabTyping', '#vocabPractice'),
        ):
            page.goto('https://local.test/index.html?view=subjects&case=logic-'+mode)
            page.evaluate("document.getElementById('welcomeCover')?.remove()")
            page.locator('#subjects [data-subject="論表"]').click()
            page.locator('#'+mode).click()
            units = assert_layout(page, '#unitList', width)
            expect(units.locator('h3').first).to_have_text('SEASON 01')
            units.locator('button').first.click()
            expect(page.locator(destination)).to_be_visible()

        page.goto('https://local.test/index.html?view=subjects&case=logic-review')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="論表"]').click()
        page.locator('#pickTextReview').click()
        logic = assert_layout(page, '#unitList', width)
        expect(logic.locator('h3')).to_have_text(['SEASON 01', 'SEASON 02'])
        titles = logic.locator('section').first.locator('button').all_text_contents()
        assert len(titles) == 6
        assert all(title.startswith(f'Lesson {number} ') for title, number in zip(titles, range(12, 17)))
        assert titles[-1].startswith('Extra 1 ')
        first = logic.locator('.lesson-season-card').first
        expect(first.locator('.lesson-season-card-number')).to_have_text('Lesson 12')
        expect(first.locator('.lesson-season-card-detail')).to_have_text('不定詞(1)')
        assert first.locator('.lesson-season-card-detail').evaluate(
            "el=>parseFloat(getComputedStyle(el).fontSize)>=13 && parseFloat(getComputedStyle(el).fontSize)<parseFloat(getComputedStyle(el.closest('button').querySelector('strong')).fontSize)")
        # Publication can add lessons between runs. Keep the original checks and compare the complete list across modes.
        season_two = logic.locator('[data-season="2"] button').all_text_contents()
        assert 'Lesson 17 分詞(1)' in season_two and 'Lesson 19 分詞(3)' in season_two, season_two
        assert first.bounding_box()['width'] < (width if width==390 else 800)
        logic.screenshot(path=f'/tmp/yoshilab-lesson-reference-detail-{width}.png')
        page.evaluate('window.scrollTo(0, 0)')
        page.screenshot(path=f'/tmp/yoshilab-lesson-reference-{width}.png', full_page=True)
        logic.get_by_text('Lesson 17', exact=True).click()
        page.mouse.move(0, 0)
        order = page.locator('#ronpyoOrder')
        expect(order).to_be_visible()
        metrics = order.locator('button').evaluate_all(
            'buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return [r.width,r.height,r.top,getComputedStyle(b).transform,getComputedStyle(b).backgroundColor]})')
        first, second = metrics
        assert abs(first[0] - second[0]) < .5 and first[1:4] == second[1:4], metrics
        assert first[1] >= 56 and first[3] == 'none'
        assert '22, 59, 80' in first[4] and '53, 47, 81' in second[4], metrics
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        for name in ('順番通り', 'ランダム'):
            button = order.get_by_role('button', name=name, exact=True)
            expect(button.locator('svg[aria-hidden=true]')).to_have_count(2)
        order.screenshot(path=f'/tmp/yoshilab-order-buttons-{width}.png')
        order.get_by_role('button', name='ランダム').click()
        expect(page.locator('#ronpyoQuestion')).to_be_visible()

        page.goto('https://local.test/writing.html')
        page.locator('[data-writing-subject="英C"]').click()
        writing = assert_layout(page, '#lessonList', width, 44)
        expect(writing.locator('h3').first).to_have_text('SEASON 01')
        writing.get_by_text('Lesson 7', exact=True).click()
        expect(page.locator('#quizScreen')).to_be_visible()

        page.goto('https://local.test/pair.html')
        page.locator('#stepChoices button').filter(has_text='英C').click()
        page.locator('#stepChoices button[data-kind="cloze"]').click()
        pair = assert_layout(page, '#stepChoices', width, 52)
        expect(pair.locator('h3').first).to_have_text('SEASON 01')
        pair.get_by_text('Lesson 8', exact=True).click()
        expect(page.locator('#stepTitle')).to_have_text('Partを選ぼう')
        expect(page.locator('#stepChoices .lesson-season-group')).to_have_count(0)
        page.locator('#stepBack').click()
        page.locator('#stepBack').click()
        page.locator('#stepBack').click()
        page.locator('#stepChoices button').filter(has_text='論表').click()
        page.locator('#stepChoices button[data-kind="cloze"]').click()
        pair=assert_layout(page, '#stepChoices', width, 52)
        expect(pair.locator('[data-season="2"] .pair-menu-title')).to_have_text(season_two)
        pair.screenshot(path=f'/tmp/material-pair-{width}.png')
        pair.get_by_text('Lesson 19 分詞(3)',exact=True).click()
        expect(page.locator('#stepTitle')).to_have_text('Partを選ぼう')
        config=json.loads((ROOT/'material-seasons.json').read_text())
        config['current']=3
        page.route('**/material-seasons.json',lambda r:r.fulfill(json=config))
        group=dict(subject='英C',id='42',name='1',materialSeason=3,unitTitle='新しい教材',
                   publishedAt='2026-12-15T00:00:00Z',questions={'cloze':[dict(question='I (see) it.',answer='見えます。',translation='解説')]})
        page.route('**/studio-content.json',lambda r:r.fulfill(json=[group,dict(group,id='43',status='下書き')]))
        page.goto('https://local.test/index.html?view=subjects&case=new')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="英C"]').click()
        page.locator('#pickTyping').click()
        expect(page.locator('#unitList [data-season="3"] button')).to_have_text(['Lesson 42 新しい教材'])
        page.get_by_text('Lesson 42',exact=True).click()
        expect(page.locator('#partList button').first).to_have_text('Part 1')
        page.goto('https://local.test/pair.html')
        page.locator('#stepChoices button').filter(has_text='英C').click()
        page.locator('#stepChoices button[data-kind="cloze"]').click()
        expect(page.locator('#stepChoices [data-season="3"] .pair-menu-title')).to_have_text(['Lesson 42 新しい教材'])
        page.route('**/material-seasons.json',lambda r:r.abort())
        page.goto('https://local.test/index.html?view=subjects&case=offline')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        page.locator('#subjects [data-subject="論表"]').click()
        page.locator('#pickTextReview').click()
        page.locator('#unitList').get_by_text('Lesson 12',exact=True).click()
        expect(page.locator('#ronpyoOrder')).to_be_visible()
        print(f'PASS Lesson selection and navigation at {width}px', flush=True)
        page.close()
