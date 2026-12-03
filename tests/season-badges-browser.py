"""Permanent badges using local fixture data. All external requests are blocked."""
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RADIANT = dict(finalRankTier='Radiant', badgeType='radiant_top10', badgeLabel='TOP 10 RADIANT #1', finalPosition=1)
GOLD = dict(finalRankTier='Gold', badgeType='season_record', badgeLabel='SEASON 2 Gold')
FIXTURE = f"""
const s3={{id:'2026-S3',label:'SEASON 1',end:'2026-11-27T23:59:59.999+09:00'}};
const s4={{id:'2026-S4',label:'SEASON 2',end:'2027-02-25T23:59:59.999+09:00'}};
const current={{id:'2027-S1',label:'SEASON 3',start:'2027-04-01T00:00:00+09:00',end:'2027-06-30T00:00:00+09:00'}};
const oldBadge={json.dumps(RADIANT)}, newBadge={json.dumps(GOLD)};
const board=Object.fromEntries(Array.from({{length:5}},(_,i)=>['p'+i,{{name:'架空の生徒'+i,classNumber:1,seasonXP:12500-i,totalXP:15000-i,seasonId:current.id}}]));
const own=(seasonId,badge,finalPosition,seasonXp)=>({{...badge,seasonId,finalPosition,seasonXp,studyDays:7,createdAt:Date.parse('2027-03-01')}});
window.YoshiAccount={{
 user:{{uid:'p0',email:'mock@example.test'}},subscribe(fn){{fn(this.user)}},
 getSeasons:()=>[s3,s4,current],getSeason:()=>current,
 profile:async()=>({{name:'架空の生徒0',classNumber:1,studentNumber:1}}),records:async()=>[],
 leaderboard:async()=>board,syncXP:async()=>null,
 seasonAchievementRanking:async id=>id===s3.id?{{recovered:true,top10:{{1:{{...oldBadge,name:'架空の生徒0'}}}},badges:{{p0:oldBadge,p3:oldBadge}}}}:id===s4.id?{{badges:{{p0:newBadge,p4:newBadge}}}}:null,
 seasonBadgeDetails:async(id,uid)=>id===s3.id?{{finalPosition:1,seasonXp:14000}}:{{finalPosition:20,seasonXp:3000}},
 seasonAchievement:async id=>id===s3.id?{{...own(id,oldBadge,1,14000),recovered:true}}:id===s4.id?own(id,newBadge,20,3000):null,
 seasonBadgePreferences:async()=>({{p0:localStorage.getItem('badge'),p4:'hidden'}}),
 mySeasonBadgePreference:async()=>localStorage.getItem('badge'),
 saveSeasonBadgePreference:async value=>value===null?localStorage.removeItem('badge'):localStorage.setItem('badge',value),
}};
document.dispatchEvent(new Event('yoshi-auth-ready'));
"""


def route(request):
    url = urlparse(request.request.url)
    if url.hostname != 'local.test':
        request.abort()
    elif url.path == '/account.js':
        request.fulfill(body=FIXTURE, content_type='text/javascript')
    elif (path := ROOT / url.path.lstrip('/')).is_file():
        request.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    else:
        request.fulfill(status=404)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    for width in (390, 1366):
        page = browser.new_page(viewport={'width': width, 'height': 900})
        page.clock.set_fixed_time(1806678000000)
        page.route('**/*', route)
        page.goto('https://local.test/ranking.html')
        list_badge = page.locator('#rankList .season-badge-special.finish-1')
        expect(list_badge).to_have_count(1)
        expect(page.locator('#podium .season-badge.tone-gold')).to_have_count(1)
        expect(page.locator('#radiantRows .season-badge-trigger')).to_have_count(2)
        expect(page.locator('#rankTitle .season-badge-trigger')).to_have_count(1)
        assert page.locator('#rankList .season-badge-trigger').evaluate(
            "el=>el.previousElementSibling.classList.contains('student-rank')")
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        button = page.locator('#rankList .season-badge-trigger')
        button.focus()
        button.press('Enter')
        dialog=page.get_by_role('dialog')
        expect(dialog).to_contain_text('（復元）')
        expect(page.locator('#seasonFinalHeading')).to_contain_text('（復元）')
        expect(dialog).to_contain_text('最終 1 位')
        expect(dialog).to_contain_text('14,000 XP')
        expect(dialog).to_contain_text('♛')
        page.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
        expect(button).to_be_focused()
        page.goto('https://local.test/mypage.html')
        expect(page.locator('#mySeasonAchievementList .season-achievement-card')).to_have_count(2)
        expect(page.locator('#mySeasonAchievementList .season-achievement-card').last).to_contain_text('復元日時')
        select=page.locator('#seasonBadgePreference')
        expect(select).to_have_value('')
        select.select_option('2026-S3')
        page.locator('#seasonBadgePreferenceForm button').click()
        expect(page.locator('#seasonBadgePreferenceStatus')).to_contain_text('保存しました')
        page.goto('https://local.test/ranking.html')
        expect(page.locator('#podium .season-badge-special.finish-1')).to_have_count(1)
        page.screenshot(path=f'/tmp/yoshilab-season-badges-{width}.png', full_page=True)
        page.goto('https://local.test/mypage.html')
        expect(select).to_have_value('2026-S3')
        select.select_option('hidden')
        page.locator('#seasonBadgePreferenceForm button').click()
        expect(page.locator('#seasonBadgePreferenceStatus')).to_contain_text('保存しました')
        page.goto('https://local.test/ranking.html')
        expect(page.locator('#rankList .season-badge-trigger')).to_have_count(1)
        expect(page.locator('#podium .season-badge-trigger')).to_have_count(0)
        print(f'PASS permanent badges, details, preference and privacy on {width}px', flush=True)
        page.close()
