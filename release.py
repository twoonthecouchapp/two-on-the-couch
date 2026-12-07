#!/usr/bin/env python3
"""Build a release of Two on the Couch, with the screen check as a gate.
  python3 release.py <version, e.g. 1.0.0> [--play]
1. build www  2. tools/qa.py (light/dark, normal/largest text, English/Dutch) — stops on any problem (needs QA_DATA, see tools/qa.py)
3. set versionName/versionCode  4. build and sign the APK -> dist/TwoOnTheCouch-<version>.apk
Then upload the APK to a new GitHub release named v<version>; the app finds it there.
With --play: builds a Google Play bundle instead (no GitHub update check, no tip link) -> dist/TwoOnTheCouch-<version>-play.aab"""
import os, re, subprocess, sys, shutil
ROOT = os.path.dirname(os.path.abspath(__file__))
ver = sys.argv[1]
PLAY = "--play" in sys.argv[2:]
if PLAY: os.environ["TOTC_STORE"] = "play"
if not re.fullmatch(r"\d+\.\d+\.\d+", ver): sys.exit("Use a version like 1.0.0")
run = lambda cmd, **kw: subprocess.run(cmd, cwd=kw.pop("cwd", ROOT), check=True, **kw)

run([sys.executable, "build_app.py"])
if os.environ.get("QA_DATA"):
    shots = "/tmp/totc-qa"; shutil.rmtree(shots, ignore_errors=True); os.makedirs(shots)
    if subprocess.run([sys.executable, "tools/qa.py", "www", shots, "light,dark", "1,1.25", "en,nl"], cwd=ROOT).returncode:
        sys.exit("Screen check failed: nothing was built. Screenshots: " + shots)
else:
    print("Note: QA_DATA not set, skipping the screen check.")

gradle = os.path.join(ROOT, "android/app/build.gradle"); g = open(gradle).read()
a, b, c = map(int, ver.split(".")); code = a * 10000 + b * 100 + c
g = re.sub(r"versionCode \d+", f"versionCode {code}", g); g = re.sub(r'versionName "[^"]*"', f'versionName "{ver}"', g)
open(gradle, "w").write(g)
env = {**os.environ, "NO_PROXY": ""}
run(["npx", "cap", "sync", "android"], env=env)
apk = os.path.join(ROOT, "android/app/build/outputs/" + ("bundle/release/app-release.aab" if PLAY else "apk/release/app-release.apk"))
if os.path.exists(apk): os.remove(apk)
gradle_bin = shutil.which("gradle") or "/opt/gradle-8.14.3/bin/gradle"
for _ in range(3):
    subprocess.run([gradle_bin, "bundleRelease" if PLAY else "assembleRelease", "--no-daemon", "-q", "--max-workers=1"], cwd=os.path.join(ROOT, "android"), env=env)
    if os.path.exists(apk): break
if not os.path.exists(apk): sys.exit("Building failed")
os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
out = os.path.join(ROOT, "dist", f"TwoOnTheCouch-{ver}-play.aab" if PLAY else f"TwoOnTheCouch-{ver}.apk"); shutil.copy(apk, out)
print(f"Built: {out} (version {ver}, code {code})")
