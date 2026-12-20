#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ADB="${ADB:-$HOME/Android/Sdk/platform-tools/adb}"
SERIAL="${SERIAL:-emulator-5554}"
PORT="${PORT:-18790}"
OUT="${OUT:-/tmp/quiz-pause-tv/tv-smoke}"
APK="$ROOT/apps/tv/app/build/outputs/apk/debug/app-debug.apk"
BASE="http://127.0.0.1:$PORT"
APP="com.quizpause.tv"
MOCK_PID=""

mkdir -p "$OUT"

cleanup() {
  if [ -n "$MOCK_PID" ] && kill -0 "$MOCK_PID" 2>/dev/null; then
    kill "$MOCK_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

ADB_CMD=("$ADB" -s "$SERIAL")
adb() { "${ADB_CMD[@]}" "$@"; }
say() { printf '\n== %s ==\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

logcat_clear() { adb logcat -c; }
logdump() { adb logcat -d -s QuizPause:I; }

wait_for_log() {
  local pattern="$1"
  local timeout="${2:-20}"
  local start
  start=$(date +%s)
  while true; do
    if logdump | grep -qF "$pattern"; then
      return 0
    fi
    if [ $(( $(date +%s) - start )) -ge "$timeout" ]; then
      echo "last logcat:"
      logdump | tail -40
      fail "timeout waiting for log: $pattern"
    fi
    sleep 0.5
  done
}

assert_log() {
  local pattern="$1"
  logdump | grep -qF "$pattern" || { logdump | tail -50; fail "missing log: $pattern"; }
}

shot() {
  adb exec-out screencap -p > "$OUT/$1.png"
}

broadcast() {
  local action="$1"
  shift
  adb shell am broadcast -n "$APP/.DebugReceiver" -a "$action" "$@" >/dev/null
}

key() { adb shell input keyevent "$1"; }

mock_get() { curl -sf "$BASE/api/mock/state"; }
mock_post() {
  local path="$1"
  local body="${2:-{\}}"
  curl -sf -X POST "$BASE$path" -H 'Content-Type: application/json' -d "$body" >/dev/null
}

cd "$ROOT"

if [ ! -f "$APK" ]; then
  JAVA_HOME="${JAVA_HOME:-$HOME/.sdkman/candidates/java/17.0.18-tem}" \
  ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}" \
  ./apps/tv/gradlew -p apps/tv assembleDebug --console=plain
fi

say "start mock api on $PORT"
PORT="$PORT" bun apps/tv/scripts/mock-api.ts > "$OUT/mock-api.log" 2>&1 &
MOCK_PID=$!
for _ in $(seq 1 40); do
  if curl -sf "$BASE/health" >/dev/null; then break; fi
  sleep 0.25
done
curl -sf "$BASE/health" >/dev/null || fail "mock api did not start"

say "device $SERIAL"
adb wait-for-device
adb shell getprop sys.boot_completed | grep -q 1 || fail "emulator not booted"

say "fresh install and onboarding"
adb uninstall "$APP" >/dev/null 2>&1 || true
adb install "$APK" >/dev/null
adb shell pm clear "$APP" >/dev/null || true
logcat_clear
adb shell am start -n "$APP/.MainActivity" --es serverUrl "http://10.0.2.2:$PORT" >/dev/null
wait_for_log "screen onboarding_overlay" 15
shot "01-onboarding-overlay"

say "onboarding step 1 opens system settings and re-detects"
key KEYCODE_DPAD_CENTER
sleep 2
adb shell dumpsys activity activities | grep -m1 "topResumedActivity" | tee "$OUT/01-settings-top.txt" || true
adb shell appops set "$APP" SYSTEM_ALERT_WINDOW allow
key KEYCODE_HOME
sleep 1
adb shell am start -n "$APP/.MainActivity" >/dev/null
wait_for_log "screen onboarding_usage" 15
shot "02-onboarding-usage"

say "onboarding step 2 opens usage access settings then grants"
key KEYCODE_DPAD_CENTER
sleep 2
adb shell dumpsys activity activities | grep -m1 "topResumedActivity" | tee "$OUT/02-usage-settings-top.txt" || true
adb shell appops set "$APP" GET_USAGE_STATS allow
key KEYCODE_HOME
sleep 1
adb shell am start -n "$APP/.MainActivity" >/dev/null
wait_for_log "screen binding" 15
wait_for_log "binding ticket created" 15
shot "03-binding"

say "refresh binding ticket from TV"
key KEYCODE_DPAD_CENTER
wait_for_log "binding ticket refreshed" 15

say "parent claims ticket and TV binds"
mock_post "/api/mock/claim" '{}'
wait_for_log "screen home" 15
wait_for_log "binding bound" 10
shot "04-home"
logcat_clear

say "challenge gate: 10 minutes watching opens quiz"
broadcast com.quizpause.tv.DEBUG_SIMULATE --es pkg com.android.tv.settings
sleep 1
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 10
wait_for_log "question shown id=q35-1" 15
assert_log "audioFocus request gain=AUDIOFOCUS_GAIN_TRANSIENT result=1"
shot "05-quiz"

say "wrong answer twice lowers difficulty"
key KEYCODE_DPAD_RIGHT
key KEYCODE_DPAD_CENTER
wait_for_log "answer wrong online id=q35-1 streak=1" 10
shot "06-wrong"
wait_for_log "question shown id=q35-2" 12
key KEYCODE_DPAD_CENTER
wait_for_log "answer wrong online id=q35-2 streak=2" 10
wait_for_log "question shown id=e35-1" 12
assert_log "level=easy"
shot "08-easy-tag"

say "correct answer reward feedback and resume"
key KEYCODE_DPAD_CENTER
wait_for_log "answer correct online id=e35-1 gain=10" 10
assert_log "overlay shown kind=CORRECT"
shot "09-correct"
sleep 3
wait_for_log "quiz dismissed after correct answer" 8
assert_log "audioFocus abandon result=1"
logcat_clear

say "rest confirmation, HOME and return to gate"
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 10
wait_for_log "question shown id=q35-3" 15
key KEYCODE_DPAD_DOWN
key KEYCODE_DPAD_CENTER
wait_for_log "rest confirm shown" 10
shot "12-rest-confirm"
key KEYCODE_DPAD_RIGHT
key KEYCODE_DPAD_CENTER
wait_for_log "child chose rest" 10
wait_for_log "type=gate_suspended" 10
shot "10-after-rest-home"
broadcast com.quizpause.tv.DEBUG_SIMULATE
sleep 1
broadcast com.quizpause.tv.DEBUG_SIMULATE --es pkg com.android.tv.settings
wait_for_log "question shown id=q35-4" 15
logcat_clear

say "offline queue and sync recovery"
mock_post "/api/mock/offline" '{"on":true}'
sleep 4
broadcast com.quizpause.tv.DEBUG_ANSWER --ez correct true
wait_for_log "answer correct local id=q35-4" 15
assert_log "type=quiz_answer"
shot "11-offline-correct"
mock_post "/api/mock/offline" '{"on":false}'
wait_for_log "sync ok" 15
sleep 2
mock_get | grep -q '"type":"quiz_answer"' || fail "quiz_answer event was not synced"
wait_for_log "online\":true" 15
sleep 3
logcat_clear

say "gentle mode rest countdown and hard cap lock"
mock_post "/api/mock/config" '{"mode":"gentle","rules":{"D":20,"S":10,"B":10,"H":40,"R":10,"T":5}}'
wait_for_log "config applied epoch=" 15
assert_log "mode=gentle"
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 10
wait_for_log "type=rest_start" 15
assert_log "overlay shown kind=REST_COUNTDOWN"
shot "13-gentle-rest"
key KEYCODE_BACK
sleep 1
assert_log "overlay shown kind=REST_COUNTDOWN"
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 5
wait_for_log "type=rest_end" 10
wait_for_log "overlay removed" 10
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 10
wait_for_log "type=lock" 15
assert_log "lock overlay shown reason=hardcap"
shot "15-lock"
key KEYCODE_BACK
key KEYCODE_DPAD_CENTER
sleep 1
broadcast com.quizpause.tv.DEBUG_DUMP
wait_for_log "overlayKind\":\"LOCK" 5
shot "15b-lock-after-back-ok"
logcat_clear

say "parent bypass cancels lock and early end locks with bypass tag"
mock_post "/api/mock/bypass" '{"minutes":180}'
wait_for_log "bypass activated" 15
sleep 1
shot "16-bypass"
broadcast com.quizpause.tv.DEBUG_ADVANCE --es minutes 5
wait_for_log "parentMin" 10
mock_post "/api/mock/bypass" '{"active":false}'
wait_for_log "bypass ended locked=true reason=bypass" 15
wait_for_log "lock overlay shown reason=bypass" 10
shot "17-lock-bypass"
logcat_clear

say "unbind returns TV to binding guide"
mock_post "/api/mock/unbind" '{}'
wait_for_log "device unbound; returning to onboarding" 15
wait_for_log "screen binding" 15
sleep 2
shot "18-unbound-binding"

say "smoke summary"
mock_get | python3 -c 'import json,sys; d=json.load(sys.stdin); print("events:", [e["type"] for e in d["events"]]); print("quiz:", d["quizStats"])'
echo "screenshots: $OUT"
echo "SMOKE PASSED"
