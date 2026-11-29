#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || $1 != --all-steps-approved ]]; then
  printf '%s\n' '停止・デプロイ・復元がすべて承認された場合のみ --all-steps-approved IAM_BACKUP ROLLOUT_BACKUP を指定してください。' >&2
  exit 1
fi
iam_backup=$2
rollout_backup=$3
[[ -f "$iam_backup" && ! -e "$rollout_backup" ]] || {
  printf '%s\n' 'IAMバックアップが必要です。復旧記録には新規パスを指定してください。' >&2
  exit 1
}
mutation_started=0
restore_safe=1
cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$mutation_started" == 1 && "$restore_safe" == 1 ]]; then
    if ! python3 scripts/studio-pr116-public-invoker.py restore --receipt "$iam_backup" --apply-approved; then
      printf '%s\n' '公開復元を確認できません。バックアップを使用した手動復旧手順を確認してください。' >&2
      exit 1
    fi
  elif [[ "$mutation_started" == 1 ]]; then
    printf '%s\n' 'デプロイの結果が未確定です。状態を確認してから公開を復元してください。' >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mutation_started=1
if pause=$(python3 scripts/studio-pr116-public-invoker.py pause --receipt "$iam_backup" --apply-approved); then
  :
else
  status=$?
  printf '%s\n' "公開停止で中断しました（終了コード $status）。デプロイは開始していません。" >&2
  if [[ -n "$pause" ]]; then printf '%s\n' "$pause" >&2; fi
  exit "$status"
fi
printf '%s\n' "$pause"
paused_since=$(jq -er '.pausedSince' <<< "$pause")
echo '受け付け停止の確認後、120秒待機します。'
sleep 120
python3 scripts/studio-pr116-public-invoker.py verify-paused --receipt "$iam_backup"

gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="studioapi" AND resource.labels.revision_name="studioapi-00009-wuc" AND log_id("run.googleapis.com/requests") AND httpRequest.requestMethod="POST" AND httpRequest.requestUrl=~"/generate([?].*)?$"'   --project=yoshi-lab-db3eb --freshness=10m --limit=100 --format='table(timestamp,httpRequest.status,httpRequest.latency)'
read -r -p '所有者が上記ログと実行終了を確認し、続行する場合のみ DRAINED と入力: ' drain
[[ "$drain" == DRAINED ]]
if preflight=$(python3 scripts/studio-publication-runtime-preflight.py --pr 116); then
  :
else
  status=$?
  printf '%s\n' "停止後の事前確認で中断しました（終了コード $status）。デプロイは開始していません。" "$preflight" >&2
  exit "$status"
fi
printf '%s\n' "$preflight"
jq -e '.revision=="studioapi-00009-wuc" and .pr116Deployed==false and .timeoutSeconds==90 and .trafficPercent==100 and .runInvokerPublic==false and .invokerIamDisabled==false' <<< "$preflight" >/dev/null
fingerprint=$(jq -er '.preflightSha256' <<< "$preflight")
python3 scripts/studio-pr116-public-invoker.py verify-paused --receipt "$iam_backup"
restore_safe=0
python3 scripts/studio-publication-runtime-preflight.py --pr 116 --receipt "$rollout_backup"   --generation-paused-since "$paused_since" --apply-approved "$fingerprint"
restore_safe=1
python3 scripts/studio-pr116-public-invoker.py verify-paused --receipt "$iam_backup"
