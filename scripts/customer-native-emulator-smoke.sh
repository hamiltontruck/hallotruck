#!/usr/bin/env bash
set -euo pipefail
project="$GITHUB_WORKSPACE/apps/customer-mobile-app/android"
proof="$GITHUB_WORKSPACE/verification/customer-native-keyboard"
mkdir -p "$proof/red" "$proof/green"
adb shell settings put secure show_ime_with_hard_keyboard 1
set +e
(cd "$project" && ./gradlew :app:connectedDebugAndroidTest -Pandroid.injected.androidTest.leaveApksInstalledAfterRun=true -PcustomerCanonicalFixture=true -Pandroid.testInstrumentationRunnerArguments.class=com.hallotruck.customer.CustomerKeyboardTest --no-daemon --stacktrace) > "$RUNNER_TEMP/keyboard-red.log" 2>&1
keyboard_red_status=$?
set -e
if [ "$keyboard_red_status" -eq 0 ]; then
  echo 'The old native keyboard fixture should expose the clipping regression'
  exit 1
fi
adb pull /sdcard/Android/data/com.hallotruck.customer/files/keyboard-smoke "$proof/red/" || true
cp "$RUNNER_TEMP/keyboard-red.log" "$proof/red/expected-failure.log"
python - <<'PY'
import os,pathlib
text=(pathlib.Path(os.environ['RUNNER_TEMP'])/'keyboard-red.log').read_text()
assert 'Keyboard height was subtracted twice' in text,text[-6000:]
print('PASS regression reproduction: old handler subtracts keyboard space twice')
PY
adb uninstall com.hallotruck.customer
adb install -r "$RUNNER_TEMP/hallo-customer-legacy/legacy.apk"
if adb install -r "$RUNNER_TEMP/hallo-customer-legacy/canonical-ci.apk" > "$RUNNER_TEMP/signature-repro.log" 2>&1; then
  echo 'Expected conflicting canonical signature to be rejected'
  exit 1
fi
python - <<'PY'
import os,pathlib
text=(pathlib.Path(os.environ['RUNNER_TEMP'])/'signature-repro.log').read_text()
assert 'INSTALL_FAILED_UPDATE_INCOMPATIBLE' in text,text
print('PASS legacy signature conflict reproduced')
PY
set +e
(cd "$project" && ./gradlew :app:connectedDebugAndroidTest -Pandroid.injected.androidTest.leaveApksInstalledAfterRun=true --no-daemon --stacktrace)
keyboard_green_status=$?
set -e
adb pull /sdcard/Android/data/com.hallotruck.customer.preview/files/keyboard-smoke "$proof/green/" || true
exit "$keyboard_green_status"
