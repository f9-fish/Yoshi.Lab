"""Local fixtures only, with Firebase and other external hosts blocked."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CARDS = [
    {'subject': '英C', 'id': '8', 'name': '3', 'cards': [['She (ran).', '走った。']]},
    {'subject': '英C', 'id': '8', 'name': '1', 'cards': [['He (left).', '去った。']]},
]
VOCAB = [
    {'subject': '英C', 'id': '8', 'name': '3', 'words': [{'word': 'run', 'meaning': '走る'}]},
    {'subject': '英C', 'id': '8', 'name': '1', 'words': [{'word': 'leave', 'meaning': '去る'}]},
]
STUDIO = [
    {'subject': '英C', 'id': '8', 'name': '2', 'publishedAt': '2026-12-04T00:00:00Z',
     'questions': {'vocabulary': [{'question': 'walk', 'answer': '歩く', 'translation': '動詞'}]}},
    {'subject': '英C', 'id': '8', 'name': '1', 'publishedAt': '2026-12-04T00:00:00Z',
     'questions': {'vocabulary': [{'question': 'extra', 'answer': '追加', 'translation': '形容詞'}]}},
]
READING = [dict(id=f'TF{i}', subject='英C', lesson='8', part=str(i), type='True / False',
                question=f'Text for Part {i}', modelAnswer='True', explanation='訳', status='公開')
           for i in (3, 1)]


def route(r):
    url = urlparse(r.request.url)
    if url.hostname != 'local.test':
        r.abort()
        return
    fixtures = {'lessons.json': CARDS, 'vocabulary.json': VOCAB, 'studio-content.json': STUDIO,
                'extension_questions.json': READING}
    name = url.path.lstrip('/')
    if name in fixtures:
        r.fulfill(json=fixtures[name])
    elif name == 'account.js':
        r.fulfill(content_type='text/javascript', body="""window.saved=[];
window.YoshiAccount={user:{uid:'fixture'},getSeason:()=>null,records:async()=>[],leaderboard:async()=>({}),
 save:async(entry,options)=>{ saved.push({entry,options});return {...entry,createdAt:Date.now()}; },
 syncXP:async({practiceSessions}={})=>({totalXP:14,earnedXP:practiceSessions.length*7})};""")
    elif (path := ROOT / name).is_file():
        r.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        r.fulfill(status=404)


def select_all(page, mode):
    page.locator('#subjects [data-subject="英C"]').click()
    page.locator(mode).click()
    page.locator('#unitList button').get_by_text('Lesson 8', exact=True).click()
    button = page.locator('#partList button').last
    expect(button).to_contain_text('全パート')
    button.click()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width in (390, 768, 1366):
        page = browser.new_page(viewport={'width': width, 'height': 850})
        page.set_default_timeout(7000)
        page.route('**/*', route)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto('https://local.test/index.html?view=subjects')
        page.wait_for_function("typeof yoshiDataReady!=='undefined'")
        page.evaluate('yoshiDataReady.then(()=>true)')
        page.evaluate("document.getElementById('welcomeCover')?.remove()")
        select_all(page, '#pickVocabTyping')
        expect(page.locator('#vocabHeading')).to_contain_text('全パート')
        expect(page.locator('#vocabOrder')).to_be_visible()
        expect(page.locator('#vocabSource')).to_be_visible()
        page.locator('#vocabStart').click()
        for word in ('leave', 'walk'):
            page.locator('#vocabInput').fill(word)
            page.locator('#vocabSubmit').click()
            expect(page.locator('#vocabFeedback')).to_contain_text('正解')
            if word == 'leave':
                page.locator('#vocabNext').click()
        page.locator('#vocabStart').click()
        page.wait_for_function("saved.length===2")
        assert page.evaluate("saved.map(r=>[r.entry.part,r.entry.right,r.entry.completedSet])") == [['1', 1, True], ['2', 1, True]]
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.goto('https://local.test/index.html?view=subjects&fixture=random')
        page.evaluate('yoshiDataReady.then(()=>true)')
        page.evaluate("document.getElementById('welcomeCover')?.remove();Math.random=()=>0")
        select_all(page, '#pickVocabTyping')
        page.locator('#vocabOrder').select_option('random')
        page.locator('#vocabStart').click()
        page.locator('#vocabInput').fill('walk')
        page.locator('#vocabSubmit').click()
        expect(page.locator('#vocabFeedback')).to_contain_text('○ 正解')
        page.evaluate('window.history.back()')
        page.get_by_role('button',name='保存して終了する').click()
        page.wait_for_function("saved.length===1")
        assert page.evaluate("saved[0].entry.part") == '2'
        page.goto('https://local.test/studio-study.html')
        page.locator('#unit').select_option(label='✦ 全パート')
        page.locator('#type').select_option('vocabulary')
        page.locator('#start').click()
        expect(page.locator('#progress')).to_contain_text('Part 1')
        page.locator('#reveal').click()
        page.locator('#next').click()
        expect(page.locator('#progress')).to_contain_text('Part 2')
        page.goto('https://local.test/reading-plus.html')
        page.locator('#unit').select_option(label='✦ 全パート')
        expect(page.locator('#partOrder')).to_be_visible()
        page.locator('#start').click()
        expect(page.locator('#question')).to_have_text('Text for Part 1')
        assert not errors, errors
        print(f'PASS all-part vocabulary, Studio and Reading Plus at {width}px', flush=True)
        page.close()
