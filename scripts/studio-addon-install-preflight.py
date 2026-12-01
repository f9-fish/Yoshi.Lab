#!/usr/bin/env python3
"""Prepare the reviewed standalone Editor add-on and check that live activation is disabled."""
import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
GUARD = ROOT / 'scripts/studio-publication-runtime-preflight.py'
spec = importlib.util.spec_from_file_location('rollout', GUARD)
rollout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rollout)
ADDON = 'apps-script/studio-manual'
EXPECTED_FILES = {'Code.gs', 'appsscript.json'}


def bundle(commit):
    rollout.verify_staged_main(commit, rollout.SHEET_MANUAL)
    names = rollout.studio.command('git', 'ls-tree', '--name-only', commit + ':' + ADDON).decode().splitlines()
    if set(names) != EXPECTED_FILES:
        raise rollout.studio.Stop('レビュー済みアドオンのファイルを確認できません')
    files = {name: rollout.studio.command('git', 'show', commit + ':' + ADDON + '/' + name) for name in names}
    archive = io.BytesIO()
    with zipfile.ZipFile(archive,'w') as output:
        for name,data in sorted(files.items()):
            output.writestr(zipfile.ZipInfo(name),data)
    return archive.getvalue()


def check_disabled(result, revision):
    if (result.get('revision') != revision or result.get('phase') != 'check'
        or result.get('sheet-manualDeployed') is not True or result.get('editorAddonEnabled') is not False
        or result.get('sourceChanges') != [] or result.get('environmentChanges') != []
        or result.get('sharedPublicationConfigured') is not True or result.get('trafficPercent') != 100):
        raise rollout.studio.Stop('想定した稼働ソース・接続設定・手動公開の無効状態を確認できません')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-revision', default='studioapi-00018-baz')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--package-only', action='store_true',help='Gitのみを照合し、Cloud APIを呼び出さない')
    args = parser.parse_args()
    if args.package_only:
        commit = rollout.fetch_main()
    else:
        result = subprocess.run(['python3', str(GUARD), '--sheet-manual'], cwd=ROOT,
                                text=True,capture_output=True,timeout=180,check=False)
        if result.returncode != 0:
            raise rollout.studio.Stop('読み取り専用の稼働照合が停止しました。--sheet-manual を単独で実行して理由を確認してください')
        live = json.loads(result.stdout)
        check_disabled(live,args.expected_revision)
        commit = live['mainCommit']
    archive = bundle(commit)
    with args.output.open('xb') as file:
        file.write(archive)
    print(json.dumps({'archive':str(args.output),'sha256':hashlib.sha256(archive).hexdigest(),
                      'reviewedCommit':rollout.SHEET_MANUAL.after,
                      'checkedRuntime':None if args.package_only else args.expected_revision,
                      'editorAddonEnabled':None if args.package_only else False,
                      'workspaceAuthorizationVerified':False}))


if __name__ == '__main__':
    try:
        main()
    except (rollout.studio.Stop,ValueError,KeyError,OSError,subprocess.TimeoutExpired) as error:
        print(str(error) if isinstance(error,rollout.studio.Stop) else '設置準備を確認できません')
        raise SystemExit(1)
