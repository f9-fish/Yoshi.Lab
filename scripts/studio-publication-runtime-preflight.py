#!/usr/bin/env python3
"""Read-only Studio runtime check, with separately approved source-only update and rollback."""
import argparse
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

spec = importlib.util.spec_from_file_location('question_deploy',Path(__file__).with_name('studio-question-master-deployment.py'))
question = importlib.util.module_from_spec(spec)
spec.loader.exec_module(question)
studio, runtime = question.studio, question.runtime
@dataclass(frozen=True)
class Release:
    number: int
    before: str
    after: str
    files: frozenset
    pages: tuple = ()
    added: tuple = ()
    common: tuple = ()
    model: str = 'gemini-3.8-flash'
    issue: bool = False
    label: str = ''

    @property
    def baseline(self):
        return f'pre-{self.target}'

    @property
    def target(self):
        return self.label or (f'issue{self.number}' if self.issue else f'pr{self.number}')


PR108 = Release(108, 'fe321dcb39f71364b5489123c9763826f11c2717',
                'e121093c8b02186905d287a3ea141f4821a0e517', frozenset({'index.js'}))
PR110 = Release(110, '99bd5e2c20d4d5ca421d9b70f7e7f8b16185c740',
                'b11be829b561ded3ec5f283320dbd91a8bedf99a',
                frozenset({'index.js','question-master.cjs','studio-core.cjs'}),
                ('index.html','studio-practice.js','teacher-studio.html','writing-training.js','writing.html','writing.js'))

PR113 = Release(113, '983e3fc78fc7cfa37ab8fe0958cc6c3f7fb31635',
                '1d789e3032005dd91ccca4f428d9e175bee9f609', frozenset({'index.js'}))
PR116 = Release(116, '338055c232bc63f735032d43bcce69e4069bff5b',
                '302d5daecf9efae2a619b0a7ef66706479a8c97d',
                frozenset({'index.js','generation-quota.cjs'}), ('teacher-studio.html',), ('generation-quota.cjs',))
ISSUE120 = Release(120, '3635bc7c931700ab1dda8715f629240617ecb08b', 'HEAD',
                   frozenset({'question-master.cjs'}), common=('generation-quota.cjs',),
                   model='gemini-3.6-flash', issue=True)
# The merge commits are the reviewed sources. Their second parents establish the PR heads.
PHASE1_MERGE = 'a2b2e311e1636817cdc37553af6d42cb5ce21c58'
PHASE2_MERGE = '41c9a2dd8463429ab1253f5d22ee270254d4ff45'
ISSUE128_MERGE = '1c57682ba5b4e7ca18770ed439940a6baa569376'
ISSUE128_REVIEW = (129, ISSUE128_MERGE, '2fdfe62c6b49a1147f0db7beab366eb99afa2626')
STAGED_MERGES = (
    (123, PHASE1_MERGE, 'ddf184100b126f3064965ac635e234af61195e7d'),
    (125, PHASE2_MERGE, '449383cfc33ef6db192663878c502dc53c2a1544'),
)
ISSUE122 = Release(122, 'c051e3c74c7d6c944089c2bb5bdb0b5810e0a64f', PHASE1_MERGE,
                   frozenset({'index.js', 'question-master.cjs', 'studio-core.cjs'}),
                   ('teacher-studio.html',), common=('generation-quota.cjs',),
                   model='gemini-3.6-flash', issue=True)
ISSUE124 = Release(124, PHASE1_MERGE, PHASE2_MERGE,
                   frozenset({'index.js', 'question-master.cjs'}),
                   ('teacher-studio.html',), common=('generation-quota.cjs',),
                   model='gemini-3.6-flash', issue=True)
ISSUE128 = Release(128, PHASE2_MERGE, ISSUE128_MERGE,
                   frozenset({'index.js', 'studio-core.cjs'}),
                   ('teacher-studio.html','index.html'), common=('generation-quota.cjs',),
                   model='gemini-3.6-flash', issue=True)
ISSUE134 = Release(134, ISSUE128_MERGE, '4231a4113c7b2e1346a9974ae97ade7f5f50ff88',
                   frozenset({'index.js', 'studio-core.cjs'}), common=('generation-quota.cjs',),
                   model='gemini-3.6-flash', issue=True)
ISSUE136 = Release(136, ISSUE134.after, '575a00c17fe175f310d17e79ede3a8fce3054a56',
                   frozenset({'index.js', 'studio-core.cjs'}), ('studio-study.html','writing.js'),
                   common=('generation-quota.cjs',), model='gemini-3.6-flash', issue=True)
SHEET_MANUAL = Release(0, ISSUE136.after, '25bd86fa56bd4e6a6174ebdaf768378cdd429f9a',
                       frozenset({'index.js','question-master.cjs','package.json','package-lock.json'}),
                       common=('generation-quota.cjs',), model='gemini-3.6-flash', label='sheet-manual')
SHEET_AUDIENCE = 'STUDIO_SHEETS_SCRIPT_AUDIENCE'
SHEET_OWNER = Release(0, SHEET_MANUAL.after, '1e144af16778c75edd3335a168909acf8ea6245b',
                      frozenset({'index.js'}), common=SHEET_MANUAL.common, model=SHEET_MANUAL.model,
                      label='sheet-owner')
SHEET_OWNER_UID = 'STUDIO_SHEETS_SCRIPT_OWNER_UID'
SHEET_WRITES = 'STUDIO_SHEETS_SCRIPT_WRITE_ENABLED'
SHEET_PROTECTION = Release(0, SHEET_OWNER.after, 'cce678871dac190ddf57db926ad7fd9e4d951720',
                           frozenset({'question-master.cjs'}), common=SHEET_MANUAL.common,
                           model=SHEET_MANUAL.model, label='sheet-protection')
SHEET_DRIVE_OWNER = Release(0, SHEET_PROTECTION.after, 'fc742b1c81cebec6938e47acfcc498fedaf373de',
                           frozenset({'question-master.cjs'}), common=SHEET_MANUAL.common,
                           model=SHEET_MANUAL.model, label='sheet-drive-owner')
SHEET_INLINE = Release(142, SHEET_DRIVE_OWNER.after, '5725573375ea2408a55d8eca620961797bb51b9c',
                       frozenset({'index.js','question-master.cjs'}), common=SHEET_MANUAL.common,
                       model=SHEET_MANUAL.model, label='sheet-inline')
SHEET_REVIEW = Release(146, SHEET_INLINE.after, 'c5f7f293611a058c7efacb20c2a39146936b8419',
                       frozenset({'index.js','question-master.cjs'}), ('teacher-studio.html',),
                       common=SHEET_MANUAL.common, model=SHEET_MANUAL.model, label='sheet-review')
SHEET_HISTORY_READONLY = Release(146, SHEET_REVIEW.after, '8c7e4bb02d030462870cfe41d0347a3041b17e37',
                                 frozenset({'question-master.cjs'}), common=SHEET_MANUAL.common,
                                 model=SHEET_MANUAL.model, label='sheet-history-readonly')
SHEET_HISTORY_BULK = Release(149, SHEET_HISTORY_READONLY.after, '463ea2837e4fc6809892ed015626f722ec2c6e77',
                             frozenset({'index.js','question-master.cjs'}), ('teacher-studio.html',),
                             common=SHEET_MANUAL.common, model=SHEET_MANUAL.model, label='sheet-history-bulk')
SHEET_PUBLISH_OPTIONS = Release(152, SHEET_HISTORY_BULK.after, '69b9503ae5c1dfffcc607480fd535ffe4dbc0e13',
                                frozenset({'index.js','question-master.cjs'}), ('teacher-studio.html',),
                                common=SHEET_MANUAL.common, model=SHEET_MANUAL.model, label='sheet-publish-options')
SHEET_ADDON_RELEASES = (SHEET_MANUAL, SHEET_OWNER, SHEET_PROTECTION, SHEET_DRIVE_OWNER, SHEET_INLINE, SHEET_REVIEW,
                        SHEET_HISTORY_READONLY, SHEET_HISTORY_BULK, SHEET_PUBLISH_OPTIONS)
ISSUE163 = Release(163, SHEET_PUBLISH_OPTIONS.after, '15fdbc533672d3d290e09ba9555a2c65fb79cc01',
                   frozenset({'index.js','question-master.cjs','studio-core.cjs','ronpyo-format.js'}),
                   ('teacher-studio.html','studio-study.html'), added=('ronpyo-format.js',),
                   common=('generation-quota.cjs',), model='gemini-3.6-flash', issue=True)
ISSUE206 = Release(206, ISSUE163.after, '8acb32968bb652a2938592fcb0cdcef6d5d1682c',
                   frozenset({'index.js','question-master.cjs','sheet-republish.cjs'}),
                   ('teacher-studio.html',), added=('sheet-republish.cjs',),
                   common=('generation-quota.cjs','ronpyo-format.js'), model=ISSUE163.model, issue=True)
ISSUE211 = Release(211, ISSUE206.after, '4c8b635904d23b6b02ce52d3dd55327f134bc8f8',
                   frozenset({'index.js'}), ('teacher-studio.html',),
                   common=(*ISSUE206.common,*ISSUE206.added), model=ISSUE206.model, issue=True)
ISSUE214 = Release(214, ISSUE211.after, 'dfeef638ba30cf9138f81454a56cd994bf3e2c9d',
                   frozenset({'index.js','studio-core.cjs','question-master.cjs','sheet-republish.cjs'}),
                   ('teacher-studio.html','studio-practice.js','studio-study.html','writing.html','writing.js',
                    'writing-training.js','pair.html','pair-studio-qa.js','pair-qa-spark.js','favorites.html','favorites-catalog.js'),
                   common=ISSUE211.common, model=ISSUE211.model, issue=True)
ISSUE227 = Release(227, ISSUE214.after, '3269a6e4581c164f244316fb9604bc3f0be23c84',
                   frozenset({'index.js','question-master.cjs'}), common=ISSUE214.common,
                   model=ISSUE214.model, issue=True)
ISSUE235 = Release(235, ISSUE227.after, '358e2485f4a15a807a01a11342d0dd9467724e40',
                   frozenset({'studio-core.cjs'}), ('pair.html','pair-studio-qa.js','pair-qa-spark.js'),
                   common=ISSUE227.common, model=ISSUE227.model, issue=True)
ISSUE244 = Release(244, ISSUE235.after, '60e2d4f14c49fd50c390800f1d5d49d2e375ef69',
                   frozenset({'studio-core.cjs','question-master.cjs','sheet-republish.cjs'}),
                   common=ISSUE235.common, model=ISSUE235.model, issue=True)
ISSUE251 = Release(251, ISSUE244.after, '7758699d9792bbf23fd48c16f15beb83449082bd',
                   frozenset({'question-master.cjs','sheet-republish.cjs'}), ('teacher-studio.html',),
                   common=ISSUE244.common, model=ISSUE244.model, issue=True)
ORIGINAL_IMPORT = Release(261, ISSUE251.after, 'a050ca3f019d7ca6650a2178ec796f293d0b0e07',
                          frozenset({'index.js','studio-core.cjs','question-master.cjs','ronpyo-format.js',
                                     'sheet-republish.cjs','original-import.cjs'}),
                          ('teacher-studio.html','index.html','studio-study.html','ronpyo-practice.js','studio-functions/ronpyo-format.js'),
                          added=('original-import.cjs',), common=ISSUE251.common, model=ISSUE251.model,
                          label='ronpyo-original')
WORKSHEET_SECTIONS = Release(265, ORIGINAL_IMPORT.after, '941eab721b81c1e01d3f107b38c0d08e65546727',
                             frozenset({'index.js','original-import.cjs','ronpyo-format.js'}),
                             ORIGINAL_IMPORT.pages, common=(*ORIGINAL_IMPORT.common,*ORIGINAL_IMPORT.added),
                             model=ORIGINAL_IMPORT.model, label='worksheet-sections')
MATERIAL_SEASONS = Release(266, WORKSHEET_SECTIONS.after, '5a90e9415a95e7c45ce04c6d8ee04b1d11964cfd',
                           frozenset({'index.js','material-lessons.js'}),
                           ('teacher-studio.html','index.html','pair.html','writing.html','writing.js','daily.html',
                            'lesson-seasons.js','home-daily.js','studio-practice.js','studio-functions/material-lessons.js',
                            'material-seasons.json','studio-content.json'),
                           added=('material-lessons.js',), common=WORKSHEET_SECTIONS.common,
                           model=WORKSHEET_SECTIONS.model, label='material-seasons')
WRITING_CONDITIONS = Release(267, MATERIAL_SEASONS.after, '4a5750018c170071347a7727b38eb458f9812b07',
                             frozenset({'index.js','ronpyo-format.js','studio-core.cjs','original-import.cjs','sheet-republish.cjs'}),
                             ('teacher-studio.html','index.html','studio-study.html','ronpyo-practice.js',
                              'studio-functions/ronpyo-format.js','studio-practice.js','writing.html',
                              'writing.js','writing-training.js','writing-conditions.css'),
                             common=(*MATERIAL_SEASONS.common,*MATERIAL_SEASONS.added),
                             model=MATERIAL_SEASONS.model, label='writing-conditions')
WORKSHEET_BOUNDARIES = Release(268, WRITING_CONDITIONS.after, '44f6117d172c3ce1c187248735ad2a383c6089ea',
                               frozenset({'index.js','ronpyo-format.js','original-import.cjs'}),
                               ('teacher-studio.html','studio-functions/ronpyo-format.js'),
                               common=WRITING_CONDITIONS.common,
                               model=WRITING_CONDITIONS.model, label='worksheet-boundaries')
QUICK_ENGLISH_SHEET = Release(274, WORKSHEET_BOUNDARIES.after, '3671e6c8e573489304540c7ceda895c8c251e4ff',
                              frozenset({'index.js','question-master.cjs','quick-english-publish.cjs'}),
                              added=('quick-english-publish.cjs',), common=WORKSHEET_BOUNDARIES.common,
                              model=WORKSHEET_BOUNDARIES.model, label='quick-english-sheet')
SHEET_COMPATIBLE_RELEASES = (*SHEET_ADDON_RELEASES, ISSUE163, ISSUE206, ISSUE211, ISSUE214, ISSUE227, ISSUE235, ISSUE244, ISSUE251, ORIGINAL_IMPORT, WORKSHEET_SECTIONS, MATERIAL_SEASONS, WRITING_CONDITIONS, WORKSHEET_BOUNDARIES, QUICK_ENGLISH_SHEET)
STAGED_RELEASES = (ISSUE122, ISSUE124, ISSUE128, ISSUE134, ISSUE136, *SHEET_COMPATIBLE_RELEASES)
RELEASES = {release.number:release for release in (PR108,PR110,PR113,PR116)}


def runtime_tree(ref):
    entries = studio.command('git','ls-tree','-z',ref+':studio-functions').split(b'\0')
    return {entry.split(b'\t',1)[1]:entry.split(b'\t',1)[0]
            for entry in entries if entry and not (entry.startswith(b'040000 tree ') and entry.endswith(b'\ttests'))}


def verify_addon_tree(main_commit, reviewed):
    addon = ':apps-script/studio-manual'
    if studio.command('git','rev-parse',main_commit+addon) != studio.command('git','rev-parse',reviewed+addon):
        raise studio.Stop('Editor add-onがレビュー済みの版と一致しません')


def verify_staged_main(main_commit, release=ISSUE124):
    latest = runtime_tree(main_commit)
    previous_release = {ISSUE163:SHEET_PUBLISH_OPTIONS,ISSUE206:ISSUE163,ISSUE211:ISSUE206,ISSUE214:ISSUE211,ISSUE227:ISSUE214,ISSUE235:ISSUE227,ISSUE244:ISSUE235,ISSUE251:ISSUE244,ORIGINAL_IMPORT:ISSUE251,WORKSHEET_SECTIONS:ORIGINAL_IMPORT,MATERIAL_SEASONS:WORKSHEET_SECTIONS,WRITING_CONDITIONS:MATERIAL_SEASONS,WORKSHEET_BOUNDARIES:WRITING_CONDITIONS,QUICK_ENGLISH_SHEET:WORKSHEET_BOUNDARIES}.get(release)
    if previous_release:
        verify_staged_main(release.before, previous_release)
        studio.command('git','merge-base','--is-ancestor',release.after,main_commit)
        reviewed = release
        if latest != runtime_tree(release.after):
            # Deploy pinned sources in order even if main already contains a reviewed successor.
            sequence = (ISSUE206,ISSUE211,ISSUE214,ISSUE227,ISSUE235,ISSUE244,ISSUE251,ORIGINAL_IMPORT,WORKSHEET_SECTIONS,MATERIAL_SEASONS,WRITING_CONDITIONS,WORKSHEET_BOUNDARIES,QUICK_ENGLISH_SHEET)
            successors = sequence[sequence.index(release)+1:] if release in sequence else ()
            successor = next((item for item in successors if latest == runtime_tree(item.after)),None)
            if successor is None:
                raise studio.Stop(f'最新mainの実行ファイルがIssue #{release.number}のレビュー対象と一致しません')
            studio.command('git','merge-base','--is-ancestor',successor.after,main_commit)
            reviewed = successor
        verify_addon_tree(main_commit,reviewed.after if reviewed in (ISSUE227,ISSUE235,ISSUE244,ISSUE251,ORIGINAL_IMPORT,WORKSHEET_SECTIONS,MATERIAL_SEASONS,WRITING_CONDITIONS,WORKSHEET_BOUNDARIES,QUICK_ENGLISH_SHEET) else SHEET_PUBLISH_OPTIONS.after)
        return
    includes_128 = latest == runtime_tree(ISSUE128_MERGE)
    merges = (*STAGED_MERGES, ISSUE128_REVIEW) if includes_128 or release in (ISSUE128, ISSUE134, ISSUE136, *SHEET_ADDON_RELEASES) else STAGED_MERGES
    for pr, merge, reviewed_head in merges:
        try:
            studio.command('git','merge-base','--is-ancestor',merge,main_commit)
        except studio.Stop:
            raise studio.Stop(f'PR #{pr} のマージを最新mainの履歴で確認できません') from None
        parent = studio.command('git','rev-parse',merge+'^2').decode().strip()
        if parent != reviewed_head or runtime_tree(merge) != runtime_tree(reviewed_head):
            raise studio.Stop(f'PR #{pr} のレビュー済み実行ファイルが一致しません')
    if release in SHEET_ADDON_RELEASES:
        for ref in (ISSUE134.after, ISSUE136.after, SHEET_MANUAL.after, release.before, release.after):
            try:
                studio.command('git','merge-base','--is-ancestor',ref,main_commit)
            except studio.Stop:
                raise studio.Stop('手動公開のレビュー済みソースがmainの履歴にありません') from None
        if latest != runtime_tree(release.after):
            # Deploy only the pinned #152 archive, even when main already contains #163.
            if release != SHEET_PUBLISH_OPTIONS or latest != runtime_tree(ISSUE163.after):
                raise studio.Stop('最新mainがレビュー済みのAPI・Editor add-onと一致しません')
            studio.command('git','merge-base','--is-ancestor',ISSUE163.after,main_commit)
        verify_addon_tree(main_commit,release.after)
        return
    if release in (ISSUE134, ISSUE136):
        prerequisites = (ISSUE134, ISSUE136) if release == ISSUE136 else (ISSUE134,)
        for reviewed in prerequisites:
            try:
                studio.command('git','merge-base','--is-ancestor',reviewed.after,main_commit)
            except studio.Stop:
                raise studio.Stop(f'Issue #{reviewed.number} の固定ソースがmainに取り込まれていません') from None
        if latest != runtime_tree(release.after):
            raise studio.Stop(f'最新mainの実行ファイルがIssue #{release.number}の固定ソースと一致しません')
        return
    expected = ISSUE128_MERGE if len(merges)>len(STAGED_MERGES) else PHASE2_MERGE
    if latest != runtime_tree(expected):
        label = 'PR #129' if expected == ISSUE128_MERGE else 'Phase 2'
        raise studio.Stop(f'最新mainの実行ファイルがレビュー済み{label}と一致しません')


def fetch_main():
    studio.command('git','fetch','--quiet','origin','+refs/heads/main:refs/remotes/origin/main')
    return studio.command('git','rev-parse','origin/main').decode().strip()


def plan_update(archive, previous, reviewed, release=PR108):
    if release == SHEET_PUBLISH_OPTIONS and any(name in runtime.zip_contents(archive) for name in ISSUE163.added):
        raise studio.Stop('稼働ソースに後続のIssue #163用モジュールがあります。#152の適用は停止します')
    if {name for name in reviewed if reviewed[name] != previous.get(name)} != release.files:
        raise studio.Stop(f'PR #{release.number} の実行ソース差分が想定と一致しません')
    return question.source_plan(archive,{release.baseline:previous,release.target:reviewed},reviewed,
                                allowed_changes=release.files,source_files=(*question.FILES,*release.common,*release.added))


def connection_status(state):
    settings = state[0]['serviceConfig']
    deployed = state[2]
    fn_environment = settings.get('environmentVariables', {})
    rev_environment = {item['name']:item.get('value') for item in deployed['containers'][0]['env']}
    required = ('STUDIO_MASTER_SPREADSHEET_ID','STUDIO_MASTER_READER_SERVICE_ACCOUNT',question.SHEET,question.WRITER)
    names = (*required,question.PILOT,question.READ_ONLY)
    if any(fn_environment.get(name) != rev_environment.get(name) for name in names):
        raise studio.Stop('現在の本文・問題マスター設定が関数と稼働リビジョンで一致しません')
    if (settings.get('serviceAccountEmail') != runtime.RUNTIME or deployed.get('serviceAccount') != runtime.RUNTIME):
        raise studio.Stop('稼働サービスアカウントが既知の設定と一致しません')
    return {'textbookMasterConfigured': all(fn_environment.get(name) for name in required[:2]),
            'questionMasterConfigured': all(fn_environment.get(name) for name in required[2:]),
            'sharedPublicationConfigured': bool(all(fn_environment.get(name) for name in required[2:]) and
                                                not fn_environment.get(question.PILOT) and
                                                fn_environment.get(question.READ_ONLY) != 'true')}


def check_generation_headroom(state, info):
    function_timeout = info.get('timeoutSeconds')
    run_timeout = re.fullmatch(r'(\d+(?:\.\d+)?)s',str(state[2].get('timeout','')))
    if (not isinstance(function_timeout,(int,float)) or function_timeout < 90 or
        run_timeout is None or float(run_timeout[1]) != function_timeout):
        raise studio.Stop('既存関数と稼働リビジョンの90秒以上の実行期限を確認できません')


def require_generation_drain(paused_since, timeout_seconds, now):
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z',paused_since or ''):
        raise studio.Stop('生成受付の停止を確認し、停止時刻を --generation-paused-since にUTCで指定してください')
    start = datetime.fromisoformat(paused_since)
    wait_seconds = max(120,timeout_seconds+30)
    if (now-start).total_seconds()<wait_seconds:
        raise studio.Stop(f'受付の停止から {wait_seconds} 秒以上経過していません')


def restore_plan(client, receipt, archive, projection, previous, reviewed, release=PR108):
    if (question.content_hash(archive) != receipt['installedHash'] or
        question.audit.digest(projection) != receipt['configurationHash']):
        raise studio.Stop('適用後にソースまたは設定が変更されています。自動復旧を停止します')
    backup = studio.source_archive(client,{'buildConfig':{'sourceProvenance':{'resolvedStorageSource':receipt['source']}}})
    if hashlib.sha256(backup).hexdigest() != receipt['archiveSha256']:
        raise studio.Stop('元ソースの世代または内容を検証できません')
    baseline, _, _ = plan_update(backup,previous,reviewed,release)
    if baseline != release.baseline:
        raise studio.Stop(f'復旧ソースが PR #{release.number} 適用前の版と一致しません')
    return backup


def audience_settings(projection, desired, key=SHEET_AUDIENCE):
    result = deepcopy(projection)
    environment = result['function'].setdefault('environmentVariables', {})
    containers = result['runRevision']['containers']
    if len(containers)!=1:
        raise studio.Stop('Cloud Runコンテナが1件であることを確認してください')
    runtime_env = containers[0]['env']
    current = environment.get(key)
    matches = [item for item in runtime_env if item['name']==key]
    expected = [{'name':key,'value':current}] if current is not None else []
    if matches != expected:
        raise studio.Stop('Apps Scriptの認証設定が関数と稼働リビジョンで一致しません')
    if desired:
        environment[key] = desired
    else:
        environment.pop(key,None)
    containers[0]['env'] = sorted([item for item in runtime_env if item['name']!=key]+
        ([{'name':key,'value':desired}] if desired else []),key=lambda item:item['name'])
    return current,result


def owner_settings(before, audience, owner, writes):
    current, projected = audience_settings(before,audience)
    current_owner, projected = audience_settings(projected,owner,SHEET_OWNER_UID)
    current_writes, projected = audience_settings(projected,'true' if writes else None,SHEET_WRITES)
    if audience and ((current and current!=audience) or (current_owner and current_owner!=owner)):
        raise studio.Stop('既存の本人限定設定を先に無効にしてください')
    if writes and (current!=audience or current_owner!=owner):
        raise studio.Stop('本人限定の読み取り専用認証を先に設定してください')
    return (current,current_owner,current_writes),projected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase',choices=('check','rollback'),nargs='?',default='check')
    parser.add_argument('--apply-approved',metavar='PREFLIGHT_SHA256')
    release_arg=parser.add_mutually_exclusive_group()
    release_arg.add_argument('--pr',type=int,choices=RELEASES,default=108)
    release_arg.add_argument('--issue-120',action='store_true')
    release_arg.add_argument('--issue-122',action='store_true')
    release_arg.add_argument('--issue-124',action='store_true')
    release_arg.add_argument('--issue-128',action='store_true')
    release_arg.add_argument('--issue-134',action='store_true')
    release_arg.add_argument('--issue-136',action='store_true')
    release_arg.add_argument('--issue-163',action='store_true')
    release_arg.add_argument('--issue-206',action='store_true')
    release_arg.add_argument('--issue-211',action='store_true')
    release_arg.add_argument('--issue-214',action='store_true')
    release_arg.add_argument('--issue-227',action='store_true')
    release_arg.add_argument('--issue-235',action='store_true')
    release_arg.add_argument('--worksheet-boundaries',action='store_true')
    release_arg.add_argument('--quick-english-sheet',action='store_true')
    release_arg.add_argument('--writing-conditions',action='store_true')
    release_arg.add_argument('--material-seasons',action='store_true')
    release_arg.add_argument('--worksheet-sections',action='store_true')
    release_arg.add_argument('--ronpyo-original',action='store_true')
    release_arg.add_argument('--issue-251',action='store_true')
    release_arg.add_argument('--issue-244',action='store_true')
    release_arg.add_argument('--sheet-manual',action='store_true')
    release_arg.add_argument('--sheet-owner',action='store_true')
    release_arg.add_argument('--sheet-protection',action='store_true')
    release_arg.add_argument('--sheet-drive-owner',action='store_true')
    release_arg.add_argument('--sheet-inline',action='store_true')
    release_arg.add_argument('--sheet-review',action='store_true')
    release_arg.add_argument('--sheet-history-readonly',action='store_true')
    release_arg.add_argument('--sheet-history-bulk',action='store_true')
    release_arg.add_argument('--sheet-publish-options',action='store_true')
    parser.add_argument('--owner-uid')
    parser.add_argument('--before-merge',action='store_true',help='本人限定更新のマージ前読み取り専用照合')
    parser.add_argument('--allow-script-writes',action='store_true')
    audience_arg=parser.add_mutually_exclusive_group()
    audience_arg.add_argument('--enable-script-audience')
    audience_arg.add_argument('--disable-script-audience',action='store_true')
    parser.add_argument('--receipt',type=Path)
    parser.add_argument('--question-master-sheet-id')
    parser.add_argument('--generation-paused-since',metavar='YYYY-MM-DDTHH:MM:SSZ',
                        help='管理者が生成受付の停止を確認したUTC時刻（PR #116の適用・復旧時）')
    args = parser.parse_args()
    release = next((candidate for selected,candidate in (
        (args.quick_english_sheet,QUICK_ENGLISH_SHEET),
        (args.worksheet_boundaries,WORKSHEET_BOUNDARIES),
        (args.writing_conditions,WRITING_CONDITIONS),
        (args.material_seasons,MATERIAL_SEASONS),
        (args.worksheet_sections,WORKSHEET_SECTIONS),
        (args.ronpyo_original,ORIGINAL_IMPORT),(args.issue_251,ISSUE251),(args.issue_244,ISSUE244),(args.issue_235,ISSUE235),(args.issue_227,ISSUE227),(args.issue_214,ISSUE214),(args.issue_211,ISSUE211),(args.issue_206,ISSUE206),(args.issue_163,ISSUE163),(args.sheet_publish_options,SHEET_PUBLISH_OPTIONS),(args.sheet_history_bulk,SHEET_HISTORY_BULK),(args.sheet_history_readonly,SHEET_HISTORY_READONLY),(args.sheet_review,SHEET_REVIEW),(args.sheet_inline,SHEET_INLINE),(args.sheet_drive_owner,SHEET_DRIVE_OWNER),(args.sheet_protection,SHEET_PROTECTION),(args.sheet_owner,SHEET_OWNER),(args.sheet_manual,SHEET_MANUAL),(args.issue_136,ISSUE136),(args.issue_134,ISSUE134),(args.issue_128,ISSUE128),(args.issue_124,ISSUE124),(args.issue_122,ISSUE122),(args.issue_120,ISSUE120),
    ) if selected),RELEASES[args.pr])
    audience_change = args.enable_script_audience is not None or args.disable_script_audience
    if audience_change and (release not in (SHEET_MANUAL,SHEET_OWNER) or args.phase!='check'):
        parser.error('認証設定の切替には --sheet-manual を指定してください')
    if args.enable_script_audience is not None and not re.fullmatch(r'[\w.-]+\.apps\.googleusercontent\.com',args.enable_script_audience):
        parser.error('Editor add-onのOAuthクライアントIDを確認してください')
    if args.enable_script_audience and release==SHEET_MANUAL:
        parser.error('本人限定の更新を適用し、--sheet-owner を使用してください')
    if args.owner_uid or args.allow_script_writes or (release==SHEET_OWNER and args.enable_script_audience):
        if release!=SHEET_OWNER or not args.enable_script_audience or not re.fullmatch(r'[\w-]{1,128}',args.owner_uid or ''):
            parser.error('本人限定の有効化には --sheet-owner と --owner-uid が必要です')
    if args.before_merge and (release not in (SHEET_OWNER,SHEET_PROTECTION,SHEET_DRIVE_OWNER,SHEET_INLINE,SHEET_HISTORY_READONLY,SHEET_HISTORY_BULK,SHEET_PUBLISH_OPTIONS,ISSUE206) or args.phase!='check' or
                              audience_change or args.apply_approved is not None):
        parser.error('--before-merge は本人限定更新の読み取り専用照合に限ります')
    receipt_path = args.receipt or Path(f'studio-{release.target}-before.json')
    if args.apply_approved is not None and not re.fullmatch(r'[a-f0-9]{64}',args.apply_approved):
        raise studio.Stop('読み取り専用の事前確認で得た照合値を指定してください')
    main_commit = fetch_main()
    staged = release in STAGED_RELEASES
    if args.before_merge:
        verify_staged_main(main_commit,{SHEET_OWNER:SHEET_MANUAL,SHEET_PROTECTION:SHEET_OWNER,
                                       SHEET_DRIVE_OWNER:SHEET_PROTECTION,SHEET_INLINE:SHEET_DRIVE_OWNER,SHEET_HISTORY_READONLY:SHEET_REVIEW,SHEET_HISTORY_BULK:SHEET_HISTORY_READONLY,SHEET_PUBLISH_OPTIONS:SHEET_HISTORY_BULK,ISSUE206:ISSUE163}[release])
        head = studio.command('git','rev-parse','HEAD').decode().strip()
        verify_staged_main(head,release)
    elif staged:
        verify_staged_main(main_commit,release)
    previous = runtime.source_at(release.before,(*question.FILES,*release.common))
    source_files = (*question.FILES,*release.common,*release.added)
    reviewed = runtime.source_at(release.after,source_files)
    merged = staged and not args.before_merge
    if not staged:
        latest = runtime.source_at(main_commit,source_files)
        merged = latest == reviewed
        if not merged and not (release.issue and latest == previous):
            raise studio.Stop('最新mainの実行ファイルに未確認の差分があります')
    client = studio.Client()
    original = studio.snapshot(client)
    info = studio.matching_runtime(original,expected_model=release.model)
    if release in (PR113,PR116,ISSUE120,*STAGED_RELEASES):
        check_generation_headroom(original,info)
    connections = connection_status(original)
    if args.question_master_sheet_id is not None and (release!=ISSUE120 or
        original[0].get('serviceConfig',{}).get('environmentVariables',{}).get(question.SHEET)!=args.question_master_sheet_id):
        raise studio.Stop('改名対象が稼働関数の問題マスター設定と一致しません')
    archive = studio.source_archive(client,original[0])
    before = studio.config_projection(original)
    baseline, changes, planned = plan_update(archive,previous,reviewed,release)
    expected_settings = before
    expected_environment = None
    audience_enabled = None
    if release == SHEET_MANUAL:
        desired = args.enable_script_audience
        current, projected = audience_settings(before,desired)
        audience_enabled = current is not None
        if audience_change:
            if baseline != release.target or (current and desired and current != desired):
                raise studio.Stop('対象APIのソースまたは現在のOAuthクライアントIDを確認してください')
            expected_settings = projected
            if current != desired:
                expected_environment = projected['function']['environmentVariables']
        elif (changes or args.phase=='rollback') and audience_enabled:
            raise studio.Stop('ソース更新前に手動公開の認証設定を無効にしてください')
    elif release == SHEET_OWNER:
        current,projected = owner_settings(before,args.enable_script_audience,args.owner_uid,args.allow_script_writes)
        audience_enabled = bool(current[0])
        if audience_change:
            if baseline!=release.target:
                raise studio.Stop('本人限定の実行ソースを先に適用してください')
            expected_settings = projected
            if projected!=before:
                expected_environment = projected['function']['environmentVariables']
        elif (changes or args.phase=='rollback') and any(current):
            raise studio.Stop('ソース更新前に手動公開の認証設定を無効にしてください')
    elif release in (SHEET_PROTECTION,SHEET_DRIVE_OWNER,SHEET_INLINE,SHEET_REVIEW,SHEET_HISTORY_READONLY,SHEET_HISTORY_BULK,SHEET_PUBLISH_OPTIONS,ISSUE163,ISSUE206,ISSUE211,ISSUE214,ISSUE227,ISSUE235,ISSUE244,ISSUE251,ORIGINAL_IMPORT,WORKSHEET_SECTIONS,MATERIAL_SEASONS,WRITING_CONDITIONS,WORKSHEET_BOUNDARIES,QUICK_ENGLISH_SHEET):
        current,_ = owner_settings(before,None,None,False)
        audience_enabled = bool(current[0])
    if release == QUICK_ENGLISH_SHEET and args.phase == 'check':
        if not connections['sharedPublicationConfigured'] or not all(current[:2]) or current[2]!='true':
            raise studio.Stop('既存の本人限定・直接公開の設定が有効であることを確認してください')
    if args.phase == 'rollback':
        if baseline != release.target:
            raise studio.Stop(f'PR #{release.number} の稼働版を確認できません')
        planned = restore_plan(client,json.loads(receipt_path.read_text()),archive,before,previous,reviewed,release)
        changes = sorted(release.files)
    published_sha = studio.command('git','rev-parse',main_commit+':studio-content.json').decode().strip()
    approval_inputs = [original,args.phase,release.number,published_sha]
    if release in (MATERIAL_SEASONS,WRITING_CONDITIONS,WORKSHEET_BOUNDARIES,QUICK_ENGLISH_SHEET):
        policy_sha = studio.command('git','rev-parse',main_commit+':material-seasons.json').decode().strip()
        approval_inputs.append(policy_sha)
    if release == QUICK_ENGLISH_SHEET:
        phrases_sha = studio.command('git','rev-parse',main_commit+':quick-english/phrases.json').decode().strip()
        approval_inputs.append(phrases_sha)
    if audience_change:
        approval_inputs.append({'editorAddonAudience':args.enable_script_audience,'ownerUid':args.owner_uid,'writes':args.allow_script_writes})
    fingerprint = studio.preflight_fingerprint(approval_inputs,archive,planned)
    print(json.dumps({'revision':info['revision'],'phase':args.phase,'runtimeSource':baseline,
        f'{release.target}Deployed':baseline==release.target,'sourceChanges':changes,'preflightSha256':fingerprint,
        'mainCommit':main_commit,'publishedFileSha':published_sha,
        'pagesFiles':release.pages,'merged':merged,
        **({'quickEnglishFileSha':phrases_sha,'editorAddonWritesEnabled':current[2]=='true'} if release==QUICK_ENGLISH_SHEET else {}),
        **({'editorAddonEnabled':audience_enabled,
            'environmentChanges':[key for key in (SHEET_AUDIENCE,SHEET_OWNER_UID,SHEET_WRITES)
                if expected_environment is not None and expected_environment.get(key)!=before['function'].get('environmentVariables',{}).get(key)]}
            if release in SHEET_COMPATIBLE_RELEASES else {}),
        **({'editorAddonWritesEnabled':current[2]=='true'} if release in (SHEET_OWNER,SHEET_PROTECTION,SHEET_DRIVE_OWNER,SHEET_INLINE,SHEET_REVIEW,SHEET_HISTORY_READONLY,SHEET_HISTORY_BULK,SHEET_PUBLISH_OPTIONS,ISSUE163) else {}),
        **({'reviewedSourceCommit':release.after,'reviewedPhase2Commit':PHASE2_MERGE} if staged else {}),
        **({'generationDrainRequired':bool(changes),'runInvokerPublic':info['runInvokerPublic'],
            'invokerIamDisabled':info['invokerIamDisabled']} if release==PR116 else {}),
        'model':info['model'],'timeoutSeconds':info['timeoutSeconds'],'trafficPercent':info['trafficPercent'],
        **connections}),flush=True)
    if args.apply_approved is None or (not changes and expected_environment is None):
        return
    if release==PR116:
        require_generation_drain(args.generation_paused_since,info['timeoutSeconds'],datetime.now(timezone.utc))
    if not merged or args.apply_approved != fingerprint:
        raise studio.Stop('照合値または稼働設定が変化しました。事前確認をやり直してください')
    if staged:
        latest_commit = fetch_main()
        verify_staged_main(latest_commit,release)
        if release in (MATERIAL_SEASONS,WRITING_CONDITIONS,WORKSHEET_BOUNDARIES,QUICK_ENGLISH_SHEET) and studio.command('git','rev-parse',latest_commit+':material-seasons.json').decode().strip() != policy_sha:
            raise studio.Stop('教材シーズン設定が変化しました。事前確認をやり直してください')
        if release == QUICK_ENGLISH_SHEET and studio.command('git','rev-parse',latest_commit+':quick-english/phrases.json').decode().strip() != phrases_sha:
            raise studio.Stop('一言英会話の公開JSONが変化しました。事前確認をやり直してください')
        if studio.command('git','rev-parse',latest_commit+':studio-content.json').decode().strip() != published_sha:
            raise studio.Stop('公開教材JSONが変化しました。事前確認をやり直してください')
    if studio.snapshot(client) != original:
        raise studio.Stop('稼働設定が変化しました。事前確認をやり直してください')
    if args.phase == 'check' and changes:
        source = original[0]['buildConfig']['sourceProvenance']['resolvedStorageSource']
        receipt = {'source':source,'installedHash':question.content_hash(planned),
                   'archiveSha256':hashlib.sha256(archive).hexdigest(),'configurationHash':question.audit.digest(before),
                   'configurationSectionHashes':{name:question.audit.digest(value) for name,value in before.items()}}
        fd = os.open(receipt_path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
        with os.fdopen(fd,'w') as file:
            json.dump(receipt,file)
    if expected_environment is None:
        studio.submit(client,planned)
    else:
        studio.submit(client,None,environment=expected_environment)
    after = studio.snapshot(client)
    ready = studio.matching_runtime(after,expected_model=release.model)
    settings = studio.config_projection(after)
    differences = sorted(name for name in expected_settings if expected_settings[name]!=settings[name])
    verified = question.content_hash(studio.source_archive(client,after[0]))==question.content_hash(planned)
    print(json.dumps({'revision':ready['revision'],'sourceMatches':verified,'unexpectedSettingsDiff':differences}))
    if ready['revision']==info['revision'] or not verified or differences:
        raise studio.Stop('新リビジョンまたは設定の照合に失敗しました。再実行前にConsoleで確認してください')
    current_main = fetch_main()
    current_published_sha = studio.command('git','rev-parse',current_main+':studio-content.json').decode().strip()
    print(json.dumps({'publishedFileShaBefore':published_sha,'publishedFileShaAfter':current_published_sha,
                      'publishedFileUnchanged':published_sha==current_published_sha}))
    if release == QUICK_ENGLISH_SHEET:
        current_phrases_sha = studio.command('git','rev-parse',current_main+':quick-english/phrases.json').decode().strip()
        print(json.dumps({'quickEnglishFileUnchanged':current_phrases_sha==phrases_sha}))
        if current_phrases_sha != phrases_sha:
            raise studio.Stop('一言英会話の公開JSONが更新中に変化しました。次の段階に進む前に確認してください')
    if staged:
        verify_staged_main(current_main,release)
        if current_published_sha != published_sha:
            raise studio.Stop('公開教材JSONが更新中に変化しました。次の段階に進む前に確認してください')


if __name__ == '__main__':
    try:
        main()
    except (studio.Stop,OSError,subprocess.TimeoutExpired,ValueError,TypeError,KeyError,zipfile.BadZipFile) as error:
        print(str(error) if isinstance(error,studio.Stop) else '稼働ソースまたは設定の確認に失敗しました')
        raise SystemExit(1)
