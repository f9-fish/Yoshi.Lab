#!/usr/bin/env python3
"""Back up or verify studioApi public invocation; IAM writes require an explicit mode and flag."""
import argparse
import copy
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

spec = importlib.util.spec_from_file_location('studio_rollout',Path(__file__).with_name('studio-publication-runtime-preflight.py'))
rollout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rollout)
studio = rollout.studio
SERVICE_POLICY = studio.RUN+studio.SERVICE+':setIamPolicy'
FUNCTION_URL = 'https://asia-northeast1-yoshi-lab-db3eb.cloudfunctions.net/studioApi'


def canonical(policy):
    return {**{k:v for k,v in policy.items() if k not in ('etag','bindings','version')}, 'version':policy.get('version') or 1,
            'bindings':sorted([{**b,'members':sorted(b.get('members',[]))} for b in policy.get('bindings',[])],
                              key=lambda b:json.dumps(b,sort_keys=True))}


def paused_policy(policy):
    target = copy.deepcopy(policy)
    candidates = [b for b in target.get('bindings',[]) if 'allUsers' in b.get('members',[])]
    if (len(candidates)!=1 or candidates[0].get('role')!='roles/run.invoker' or candidates[0].get('condition') or
        any('allAuthenticatedUsers' in b.get('members',[]) for b in target['bindings'])):
        raise studio.Stop('想定した無条件の allUsers 公開バインディングだけを停止できません')
    binding = candidates[0]
    binding['members'].remove('allUsers')
    if not binding['members']:
        target['bindings'].remove(binding)
    return target


def write_policy(client, desired, current):
    if not current.get('etag'):
        raise studio.Stop('IAMのetagが取得できません')
    client.json(SERVICE_POLICY,'POST',{'policy':{**desired,'etag':current['etag']},
                                      'updateMask':'bindings,etag'})
    # A later authoritative read verifies the complete policy, including other grants.


def endpoints(state):
    service = state[1]
    function = state[0]
    urls = {studio.HOST,FUNCTION_URL,service.get('uri'),function.get('url'),*service.get('urls',[])}
    for url in urls-{None,''}:
        parsed = urllib.parse.urlsplit(url)
        if (parsed.scheme!='https' or parsed.query or parsed.fragment or
            (url!=FUNCTION_URL and (not re.fullmatch(r'studioapi-[a-z0-9-]+(?:\.a|\.asia-northeast1)?\.run\.app',parsed.netloc) or parsed.path not in ('','/')))):
            raise studio.Stop('確認対象の公開URLが想定外です')
    return sorted(urls-{None,''})


def probe(urls):
    opener = urllib.request.build_opener(studio.NoRedirect)
    codes = {}
    for url in urls:
        request = urllib.request.Request(url.rstrip('/')+'/generate/quota',method='GET')
        try:
            with opener.open(request,timeout=8) as response:
                codes[url]=response.status
        except urllib.error.HTTPError as error:
            codes[url]=error.code
            error.close()
        except OSError:
            codes[url]=None
    return codes


def await_probe(urls, ready, limit=480):
    end = time.monotonic()+limit
    next_report = time.monotonic()
    while True:
        codes = probe(urls)
        if ready(codes):
            return codes
        now = time.monotonic()
        if now>=end:
            raise studio.Stop('公開URLの応答が想定と一致しません。最終HTTP確認: '+json.dumps(codes))
        if now>=next_report:
            print('IAM反映待ち: '+json.dumps(codes),file=sys.stderr,flush=True)
            next_report=now+30
        time.sleep(min(5,end-now))


def verify_scope(state, receipt):
    info = studio.matching_runtime(state)
    if info['invokerIamDisabled'] or info['iapEnabled']:
        raise studio.Stop('Cloud Runの公開チェックまたはIAPが想定外です')
    if canonical(state[3])!=canonical(receipt['functionIam']) or endpoints(state)!=receipt['urls']:
        raise studio.Stop('Cloud Functions IAMまたは公開URLが記録時から変化しました')
    projection = studio.config_projection(state)
    projection.pop('runIam')
    if rollout.question.audit.digest(projection)!=receipt['configurationHashWithoutRunIam']:
        raise studio.Stop('Cloud Run IAM以外の既存設定が変化しました')
    return info


def verify_paused(state, receipt):
    verify_scope(state,receipt)
    if canonical(state[4])!=canonical(paused_policy(receipt['runIam'])):
        raise studio.Stop('公開停止時のIAMと一致しません')
    codes = probe(receipt['urls'])
    if not all(code==403 for code in codes.values()):
        raise studio.Stop('認証なしの公開URLがすべてHTTP 403になっていません')
    return codes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=('backup','pause','verify-paused','restore'))
    parser.add_argument('--receipt',type=Path,required=True)
    parser.add_argument('--apply-approved',action='store_true')
    args = parser.parse_args()
    if args.apply_approved != (args.mode in ('pause','restore')):
        parser.error('pause/restore の明示承認後に限り --apply-approved を指定してください')
    client = studio.Client()
    state = studio.snapshot(client)
    info = studio.matching_runtime(state)
    if args.mode=='backup':
        if info['invokerIamDisabled'] or info['iapEnabled'] or info['revision']!='studioapi-00009-wuc':
            raise studio.Stop('事前確認済みのリビジョンまたは呼び出しチェック状態と一致しません')
        paused_policy(state[4])
        urls = endpoints(state)
        codes = probe(urls)
        if codes[studio.HOST]!=405 or any(code not in (403,405) for code in codes.values()):
            raise studio.Stop('停止前に既知の公開URLへ到達できません')
        projection = studio.config_projection(state)
        projection.pop('runIam')
        record = {'service':studio.SERVICE,'revision':info['revision'],'urls':urls,'beforeHttp':codes,
                  'functionIam':state[3],'runIam':state[4],'publicInvokerCheckEnabled':True,
                  'source':state[0]['buildConfig']['sourceProvenance']['resolvedStorageSource'],
                  'configurationHashWithoutRunIam':rollout.question.audit.digest(projection)}
        fd = os.open(args.receipt,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
        with os.fdopen(fd,'w') as file:
            json.dump(record,file,indent=2)
        print(json.dumps({'mode':args.mode,'revision':info['revision'],'beforeHttp':codes}))
        return

    receipt = json.loads(args.receipt.read_text())
    if receipt['service'] != studio.SERVICE:
        raise studio.Stop('バックアップの対象サービスが一致しません')
    verify_scope(state,receipt)
    before, current = receipt['runIam'], state[4]
    paused = paused_policy(before)
    if args.mode=='pause':
        if receipt['revision']!=info['revision'] or canonical(current)!=canonical(before):
            raise studio.Stop('停止前のリビジョンまたはIAMがバックアップと一致しません')
        print('pause: Cloud Run IAMの一時停止を適用します',file=sys.stderr,flush=True)
        write_policy(client,paused,current)
        print('pause: IAM変更の読み戻しを確認します',file=sys.stderr,flush=True)
        if canonical(studio.snapshot(client)[4])!=canonical(paused):
            raise studio.Stop('停止後のIAMポリシーに想定外の差分があります')
        print('pause: 3つの公開URLのHTTP 403を待っています',file=sys.stderr,flush=True)
        codes = await_probe(receipt['urls'],lambda observed:all(code==403 for code in observed.values()))
        print(json.dumps({'mode':args.mode,'http':codes,'pausedSince':datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}))
    elif args.mode=='restore':
        if canonical(current)==canonical(paused):
            write_policy(client,before,current)
        elif canonical(current)!=canonical(before):
            raise studio.Stop('停止版・元の版のどちらとも一致しないIAMのため、上書きを停止します')
        after = studio.snapshot(client)
        verify_scope(after,receipt)
        if canonical(after[4])!=canonical(before):
            raise studio.Stop('復元したIAMポリシーがバックアップと一致しません')
        codes = await_probe(receipt['urls'],lambda observed:observed==receipt['beforeHttp'])
        print(json.dumps({'mode':args.mode,'http':codes,'restored':True}))
    else:
        print(json.dumps({'mode':args.mode,'http':verify_paused(state,receipt)}))


if __name__=='__main__':
    try:
        main()
    except (studio.Stop,OSError,subprocess.TimeoutExpired,ValueError,TypeError,KeyError) as error:
        print(str(error) if isinstance(error,studio.Stop) else 'IAM確認に失敗しました。バックアップを保持してください',file=sys.stderr,flush=True)
        raise SystemExit(1)
