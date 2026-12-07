#!/usr/bin/env bash
# Сглобява тестовия магазин само с инструментите на Android SDK. Не се публикува.
set -euo pipefail
cd "$(dirname "$0")"
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
PL=$(ls -d "$ANDROID_HOME"/platforms/android-3[4-9]/android.jar | sort -V | head -1)
mkdir -p out/classes
"$BT/aapt2" link -o out/base.apk -I "$PL" --manifest AndroidManifest.xml
javac -encoding UTF-8 -source 11 -target 11 -classpath "$PL" -d out/classes $(find src -name '*.java')
"$BT/d8" --lib "$PL" --min-api 26 --output out $(find out/classes -name '*.class')
(cd out && zip -q base.apk classes.dex)
"$BT/zipalign" -f 4 out/base.apk out/aligned.apk
keytool -genkeypair -keystore out/test.jks -storepass android -keypass android -alias t -keyalg RSA -validity 100 -dname CN=test
"$BT/apksigner" sign --ks out/test.jks --ks-pass pass:android --out out/testshop.apk out/aligned.apk
ls -la out/testshop.apk
