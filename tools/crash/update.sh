#!/usr/bin/env bash
# Update test: a player on the old version (1.5.94) with a late save updates to the new build.
# Old and new are debug builds (same debug key on this runner) so we can write the save with run-as.
set -x
PKG=com.retroraja.wordnoid
mkdir -p out
adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -c
save() { # $1 = unlocked level, $2 = districts fully built
  cat > out/prefs.xml <<EOP
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <int name="unlocked" value="$1" />
    <int name="coins" value="3000" />
    <int name="meter" value="4" />
    <int name="streak" value="3" />
    <int name="chest" value="2" />
    <int name="save_version" value="5" />
    <int name="birth_year" value="1990" />
    <boolean name="seen_first_time" value="true" />
$(for b in HINT HAMMER MAGIC_SWAP JOKER UNDO SHUFFLE PAINT PLUS_MOVES ROW_SLIDE COLUMN_SLIDE AXE MAGNET TREASURE_FINDER; do echo "    <int name=\"b_$b\" value=\"2\" />"; done)
$(for i in $(seq 1 $(( $1 - 1 ))); do echo "    <int name=\"stars_$i\" value=\"$(( (i % 3) + 1 ))\" />"; done)
$(for d in $(seq 0 $(( $2 - 1 ))); do for t in 0 1 2 3 4 5 6 7; do echo "    <boolean name=\"task_${d}_$t\" value=\"true\" />"; done; done)
</map>
EOP
  adb shell am force-stop $PKG
  adb push out/prefs.xml /data/local/tmp/wordnoid_v2.xml
  adb shell chmod 644 /data/local/tmp/wordnoid_v2.xml
  adb shell run-as $PKG mkdir -p shared_prefs
  adb shell run-as $PKG cp /data/local/tmp/wordnoid_v2.xml shared_prefs/wordnoid_v2.xml
}
alive() { adb shell pidof $PKG >/dev/null && echo "ALIVE: $1" || echo "NOT RUNNING: $1"; }
play() { adb shell monkey -p $PKG --throttle 250 --pct-syskeys 0 --pct-appswitch 0 -s $1 $2 || true; sleep 4; }

# 1) Old version, finished all 50 levels and all 5 towns (waiting for new levels).
adb install old.apk
adb shell am start -W -n $PKG/.MainActivity; sleep 15; save 51 5
adb shell am start -W -n $PKG/.MainActivity; sleep 20; alive "old app with L51 save"
play 3 300

# 2) Update over it (keeps the save), open, play.
adb install -r new.apk
adb shell am start -W -n $PKG/.MainActivity; sleep 30; alive "new app after update"
adb exec-out screencap -p > out/after-update.png
play 7 1500; alive "after monkey 1"

# 3) Far into Frozen Peaks: L70 unlocked, Snowy Lane started.
save 70 5
adb shell am start -W -n $PKG/.MainActivity; sleep 25; alive "new app at L70"
adb exec-out screencap -p > out/l70.png
play 11 1500; alive "after monkey 2"

# 4) Mid-game player (L23) updating.
save 23 2
adb shell am start -W -n $PKG/.MainActivity; sleep 20; alive "new app at L23"
play 13 800; alive "after monkey 3"

adb logcat -d > logcat.txt
echo "===== CRASH ====="
grep -nE "FATAL EXCEPTION|Fatal signal|ANR in|Render process|renderer.*(crash|gone|killed)|has died" logcat.txt | grep -v "com.android.commands.monkey" | head -40
grep -E "FATAL EXCEPTION" -A 40 logcat.txt | head -150
grep -E "ANR in" -A 15 logcat.txt | head -40
echo "===== END CRASH ====="
