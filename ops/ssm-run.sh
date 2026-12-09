#!/usr/bin/env bash
# Run a shell command on the Velvic box through SSM from the Mac (no SSH, port 22 stays closed) and print its output.
# Usage:  INSTANCE_ID=i-... ops/ssm-run.sh '<command>' [timeout_seconds]
# Runs as root. For a multi-line script, send it base64-encoded so the quoting survives:
#   ops/ssm-run.sh "echo $(base64 <script.sh | tr -d '\n') | base64 -d >/tmp/x.sh && sudo -u ubuntu -H bash /tmp/x.sh"
set -euo pipefail
cmd="$1"; timeout="${2:-600}"
R="${AWS_REGION:-eu-north-1}"; IID="${INSTANCE_ID:?set INSTANCE_ID to the box id (aws ec2 describe-instances)}"
params=$(python3 -I -c 'import json,sys; print(json.dumps({"commands":[sys.argv[1]],"executionTimeout":[sys.argv[2]]}))' "$cmd" "$timeout")
cid=$(aws ssm send-command --region "$R" --instance-ids "$IID" --document-name AWS-RunShellScript \
  --timeout-seconds 60 --parameters "$params" --query Command.CommandId --output text)
end=$(($(date +%s) + timeout + 60))
while :; do
  st=$(aws ssm get-command-invocation --region "$R" --command-id "$cid" --instance-id "$IID" --query Status --output text 2>/dev/null || echo Pending)
  case "$st" in Success | Failed | Cancelled | TimedOut) break ;; esac
  [ "$(date +%s)" -ge "$end" ] && { echo "gave up waiting (status $st, command $cid)"; exit 2; }
  sleep 5
done
aws ssm get-command-invocation --region "$R" --command-id "$cid" --instance-id "$IID" \
  --query '[StandardOutputContent,StandardErrorContent]' --output text
echo "== status: $st"
[ "$st" = Success ]
