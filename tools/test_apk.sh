#!/bin/sh
# Test app next to the real one ("TOTC test", package ...couch.test). Usage: tools/test_apk.sh X.Y.Z <own name>   -> /home/claude/outputs/TOTC-test-<own name>.apk
# Always give a new name: two APKs with the same name and version look the same on the phone (26-12-2026).
[ -n "$2" ] || { echo "gebruik: tools/test_apk.sh X.Y.Z naam"; exit 1; }
cd "$(dirname "$0")/.." || exit 1
O=/home/claude/outputs/TOTC-test-$2.apk; [ -e "$O" ] && { echo "bestaat al: $O, kies een andere naam"; exit 1; }
G=android/app/build.gradle; S=android/app/src/main/res/values/strings.xml; cp $S /tmp/strings.bak
back() { sed -i 's/twoonthecouch.test"/twoonthecouch"/' $G; cp /tmp/strings.bak $S; }; trap back EXIT
sed -i 's/applicationId "io.github.twoonthecouch"/applicationId "io.github.twoonthecouch.test"/' $G; sed -i 's#\(name="\(app_name\|title_activity_main\)">\)[^<]*#\1TOTC test#; s#\(name="title_me">\)[^<]*#\1TOTC me#' $S
export ANDROID_HOME=/opt/sdk PATH=$PATH:/opt/gradle-8.14.3/bin
TOTC_STORE=play TOTC_KEYSTORE_PROPS=/home/claude/totc-keys/keystore.properties QA_DATA=tests/qa_data.json python3 release.py "$1" >/tmp/rel.log 2>&1 || { tail -5 /tmp/rel.log | cut -c1-300; exit 1; }
mv "dist/TwoOnTheCouch-$1.apk" "$O"
python3 - "$O" <<'P'
import re,subprocess,glob,sys
O=sys.argv[1];A=sorted(glob.glob('/opt/sdk/build-tools/*'))[-1];run=lambda *a:subprocess.run(a,capture_output=True,text=True).stdout
S=open('android/app/src/main/java/io/github/twoonthecouch/SaIconPlugin.java').read();t=run(A+'/aapt2','dump','xmltree','--file','AndroidManifest.xml',O)
want=['io.github.twoonthecouch'+c for c in re.findall(r'\{"\w+", "(\.\w+)"\}',S)];miss=[w for w in want if f'="{w}"' not in t]
ok='d14a5c2d' in run(A+'/apksigner','verify','--print-certs',O);b=run(A+'/aapt2','dump','badging',O)
print(O,"| sleutel",'goed' if ok else 'FOUT',"|",len(want),"iconen, ontbreekt:",miss or 'niets',"|",re.search(r"package: name='([^']*)'",b)[1]);sys.exit(not ok or bool(miss))
P
