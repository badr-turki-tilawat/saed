#!/bin/bash
# emulator test of the native location service (test worker zt_w, test key)
adb install -g saed.apk
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant app.saed.worker android.permission.$p; done
adb shell am start -n app.saed.worker/.MainActivity
sleep 15
adb shell am force-stop app.saed.worker
cat > saed.xml <<'XML'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
<string name="url">https://pcsywxaswpajhweshiyk.supabase.co</string>
<string name="anon">sb_publishable_o-fREHJ5FYlnSKoPDriWVw__En17bBa</string>
<string name="worker">zt_w</string>
<string name="key">ktest9</string>
<string name="ws">00:00</string>
<string name="we">23:59</string>
<boolean name="on" value="true" />
</map>
XML
adb push saed.xml /data/local/tmp/saed.xml
adb shell run-as app.saed.worker mkdir -p shared_prefs
adb shell "run-as app.saed.worker sh -c 'cat /data/local/tmp/saed.xml > shared_prefs/saed.xml'"
adb shell am start -n app.saed.worker/.MainActivity
sleep 10
adb shell am start-foreground-service -n app.saed.worker/.SaedService
sleep 3
adb shell input keyevent 3
adb emu geo fix 43.61 25.92
sleep 45
adb shell input keyevent 26
sleep 3
adb shell dumpsys power | grep -i "mWakefulness=" > wake.txt
adb emu geo fix 43.62 25.93
sleep 90
adb emu geo fix 43.63 25.94
sleep 60
adb shell dumpsys power | grep -i "mWakefulness=" >> wake.txt
adb shell dumpsys activity services app.saed.worker | head -25 > svc.txt
adb shell pidof app.saed.worker >> svc.txt
adb shell "run-as app.saed.worker cat shared_prefs/saed.xml" > prefs_after.xml
adb shell input keyevent 224
sleep 2
adb exec-out screencap -p > lock.png
adb logcat -d | grep -E "AndroidRuntime|FATAL|SaedService|ForegroundService|SecurityException|app.saed.worker.*(died|crash)" | grep -v AppsFilter | tail -40 > smoke.log
true
