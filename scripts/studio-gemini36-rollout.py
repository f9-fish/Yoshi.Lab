#!/usr/bin/env python3
"""Read-only by default; approved Gen 2 source + explicit model update/rollback."""
import argparse
from copy import deepcopy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

spec = importlib.util.spec_from_file_location('rollout', Path(__file__).with_name('studio-publication-runtime-preflight.py'))
rollout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rollout)
studio, question, runtime = rollout.studio, rollout.question, rollout.runtime
BASE = '6ef675d915e9a276cc520b8ad9aeddb1ae694163'
FILES = (*question.FILES, 'generation-quota.cjs')
OLD, NEW = 'gemini-3.8-flash', 'gemini-3.6-flash'
KEY = 'STUDIO_GEMINI_MODEL'


def checked_settings(state, model):
    projection = deepcopy(studio.config_projection(state))
    env = projection['function']['environmentVariables']
    revision = projection['runRevision']['containers'][0]['env']
    entry = next((item for item in revision if item['name']==KEY),None)
    if env.get(KEY)!=model or entry!={'name':KEY,'value':model}:
        raise studio.Stop('関数と稼働リビジョンのモデル設定が一致しません')
    env.pop(KEY)
    revision.remove(entry)
    return projection, env


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase', choices=('check','rollback'), nargs='?', default='check')
    parser.add_argument('--receipt', type=Path, default=Path('studio-before-gemini36.json'))
    parser.add_argument('--apply-approved', metavar='PREFLIGHT_SHA256')
    args = parser.parse_args()
    if args.apply_approved is not None and not re.fullmatch(r'[a-f0-9]{64}',args.apply_approved):
        raise studio.Stop('照合値を確認してください')
    rollback = args.phase=='rollback'
    before_model, after_model = (NEW,OLD) if rollback else (OLD,NEW)
    studio.command('git','fetch','--quiet','origin','+refs/heads/main:refs/remotes/origin/main')
    base, target = (runtime.source_at(ref,FILES) for ref in (BASE,'HEAD'))
    if {name for name in FILES if base[name]!=target[name]}!={'index.js'}:
        raise studio.Stop('今回の実行ファイル差分が index.js のみであることを確認できません')
    main_source = runtime.source_at('origin/main',FILES)
    merged = main_source==target
    if main_source not in (base,target):
        raise studio.Stop('最新mainに未確認の実行ファイル差分があります')
    client = studio.Client()
    original = studio.snapshot(client)
    info = studio.matching_runtime(original,expected_model=before_model)
    rollout.check_generation_headroom(original,info)
    connections = rollout.connection_status(original)
    archive = studio.source_archive(client,original[0])
    expected_live, intended = (target,base) if rollback else (base,target)
    _,_,planned = question.source_plan(archive,{'known':expected_live},intended,
                                       allowed_changes={'index.js'},source_files=FILES)
    previous, env = checked_settings(original,before_model)
    if rollback:
        receipt = json.loads(args.receipt.read_text())
        if (question.content_hash(archive)!=receipt['installedHash'] or
            question.audit.digest(previous)!=receipt['settingsHash']):
            raise studio.Stop('新モデル反映後に既存設定またはソースが変化しました')
        planned = studio.source_archive(client,{'buildConfig':{'sourceProvenance':{'resolvedStorageSource':receipt['source']}}})
        if hashlib.sha256(planned).hexdigest()!=receipt['archiveHash']:
            raise studio.Stop('復旧元アーカイブが一致しません')
        backup_files = runtime.zip_contents(planned)
        if any(backup_files.get(name)!=base[name] for name in FILES):
            raise studio.Stop('復旧元の実行ファイルが既知の版と一致しません')
    published = studio.command('git','rev-parse','origin/main:studio-content.json').decode().strip()
    fingerprint = studio.preflight_fingerprint([original,args.phase,after_model,published],archive,planned)
    print(json.dumps({'revision':info['revision'],'phase':args.phase,'fromModel':before_model,
                      'toModel':after_model,'sourceChanges':['index.js'],'merged':merged,
                      'publishedFileSha':published,'preflightSha256':fingerprint,**connections}),flush=True)
    if args.apply_approved is None:
        return
    if (not merged or args.apply_approved!=fingerprint or studio.snapshot(client)!=original):
        raise studio.Stop('マージ待ち、照合値不一致、または稼働設定の変化により停止しました')
    if not rollback:
        receipt = {'source':original[0]['buildConfig']['sourceProvenance']['resolvedStorageSource'],
                   'archiveHash':hashlib.sha256(archive).hexdigest(),'installedHash':question.content_hash(planned),
                   'settingsHash':question.audit.digest(previous)}
        fd = os.open(args.receipt,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w') as file:
            json.dump(receipt,file)
    studio.submit(client,planned,environment={**env,KEY:after_model})
    updated = studio.snapshot(client)
    ready = studio.matching_runtime(updated,expected_model=after_model)
    current,_ = checked_settings(updated,after_model)
    differences = sorted(k for k in previous if previous[k]!=current[k])
    source_ok = question.content_hash(studio.source_archive(client,updated[0]))==question.content_hash(planned)
    studio.command('git','fetch','--quiet','origin','+refs/heads/main:refs/remotes/origin/main')
    published_now = studio.command('git','rev-parse','origin/main:studio-content.json').decode().strip()
    print(json.dumps({'revision':ready['revision'],'model':after_model,'sourceMatches':source_ok,
                      'unexpectedSettingsDiff':differences,'publishedFileUnchanged':published==published_now}))
    if ready['revision']==info['revision'] or differences or not source_ok:
        raise studio.Stop('新リビジョン・ソース・設定を確認できません。再実行前にConsoleを確認してください')


if __name__=='__main__':
    try:
        main()
    except (studio.Stop,OSError,ValueError,KeyError,TypeError,subprocess.TimeoutExpired,zipfile.BadZipFile) as error:
        print(str(error) if isinstance(error,studio.Stop) else 'ソース・モデル・設定の確認に失敗しました')
        raise SystemExit(1)
