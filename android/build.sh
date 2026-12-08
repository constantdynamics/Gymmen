#!/usr/bin/env bash
# Bouwt GymWave.apk zonder Gradle: alleen een JDK en de Android SDK
# (platforms;android-34 en build-tools;35.0.0) zijn nodig.
#
#   ANDROID_HOME=…  KEYSTORE=pad/naar/gymwave.jks  KEYSTORE_PASSWORD=…  android/build.sh
#
# De sleutel staat niet in de repo. Elke versie moet met dezelfde sleutel ondertekend
# zijn, anders installeert een update niet over de oude app heen.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
SDK=${ANDROID_HOME:?zet ANDROID_HOME op de Android SDK}
BT=$SDK/build-tools/35.0.0   # de d8 van 34.0.0 crasht op binnenklassen
JAR=$SDK/platforms/android-34/android.jar
: "${KEYSTORE:?zet KEYSTORE op het sleutelbestand}" "${KEYSTORE_PASSWORD:?zet KEYSTORE_PASSWORD}"
KEY_ALIAS=${KEY_ALIAS:-gymwave}
OUT=${OUT:-$HERE/build}
# versionCode moet bij elke nieuwe APK omhoog: het aantal commits doet dat vanzelf
VERSION_CODE=${VERSION_CODE:-$(git -C "$ROOT" rev-list --count HEAD)}
VERSION_NAME=${VERSION_NAME:-1.$VERSION_CODE}

rm -rf "$OUT"
mkdir -p "$OUT/assets/web" "$OUT/gen" "$OUT/classes"

# 1. De web-app, met dezelfde versieregel als de Pages-deploy. De app vergelijkt die
#    regel met GitHub Pages om te zien of er een nieuwere versie is.
VERSIE="$(git -C "$ROOT" rev-parse --short=7 HEAD) · $(date -u '+%d-%m-%Y')"
sed "s|^const APP_VERSION = \"dev\";$|const APP_VERSION = \"$VERSIE\";|" "$ROOT/index.html" > "$OUT/assets/web/index.html"
grep -qxF "const APP_VERSION = \"$VERSIE\";" "$OUT/assets/web/index.html" \
  || { echo "Versieregel niet gevonden in index.html" >&2; exit 1; }

# 2. Resources en manifest
"$BT/aapt2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$HERE/AndroidManifest.xml" \
  -A "$OUT/assets" --java "$OUT/gen" --min-sdk-version 29 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" "$OUT/res.zip"

# 3. Java naar dex
javac --release 8 -nowarn -Xlint:-options -classpath "$JAR" -d "$OUT/classes" $(find "$HERE/src" "$OUT/gen" -name '*.java')
(cd "$OUT/classes" && jar cf "$OUT/classes.jar" .)   # d8 struikelt over losse binnenklasse-bestanden
"$BT/d8" --release --min-api 29 --lib "$JAR" --output "$OUT" "$OUT/classes.jar"

# 4. Dex erbij, uitlijnen en ondertekenen
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT" && zip -q -j unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASSWORD --ks-key-alias "$KEY_ALIAS" \
  --key-pass env:KEYSTORE_PASSWORD --out "$OUT/GymWave.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/GymWave.apk"
echo "Klaar: $OUT/GymWave.apk (versie $VERSION_NAME, $VERSIE)"
