#!/usr/bin/env bash
set -euo pipefail
base=http://127.0.0.1:8787
log=$(mktemp)
pid=''
cleanup(){ if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; rm -f "$log"; }
trap cleanup EXIT
# This script is intended only for a network-isolated ephemeral runner.
test "$(ip -o link show | wc -l)" -eq 1
test -z "$(ip route show default)"
test -f "$GRADEFLOW_LOCAL_CONFIG"
./node_modules/.bin/opennextjs-cloudflare preview --config "$GRADEFLOW_LOCAL_CONFIG" --ip 127.0.0.1 --port 8787 >"$log" 2>&1 &
pid=$!
ready=false
for i in $(seq 1 60); do
  if curl --silent --fail --max-time 2 "$base/login/teacher" -o /dev/null; then ready=true; break; fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 2
done
if [ "$ready" != true ]; then cat "$log"; exit 1; fi
echo 'PASS local workerd teacher login HTML'
check(){
  local method=$1 path=$2 expected=$3
  local code
  local args=()
  if [ "$method" != GET ]; then args=(-H 'Content-Type: application/json' -d '{}'); fi
  code=$(curl --silent --show-error --max-time 15 -o /dev/null -w '%{http_code}' -X "$method" "${args[@]}" "$base$path")
  if [ "$code" != "$expected" ]; then echo "FAIL $method $path expected $expected got $code"; cat "$log"; exit 1; fi
  echo "PASS $method $path $code"
}
check POST /api/score-import 503
check POST /api/student/grades 503
check POST /api/student/release-check 404
check POST /api/line/push 503
check GET /api/school-contact 503
echo 'PASS disabled-route smoke; no external network or credentials'
