# Setting up your own build

Everything the app needs comes from `config.json` (copy `config.example.json`). None of these values are secret in the usual sense: they end up inside the APK. Access is controlled by Trakt, TMDB and `firestore.rules`.

## 1. Trakt app
1. Sign in at [trakt.tv](https://trakt.tv), go to **Settings → Your API Apps → New Application**.
2. Name: `Two on the Couch`. Redirect URI: `urn:ietf:wg:oauth:2.0:oob`. Leave the rest empty.
3. Save, then copy the **Client ID** into `traktClientId`.

## 2. TMDB key
1. Create a free account at [themoviedb.org](https://www.themoviedb.org), go to **Settings → API** and request a key (type: personal / non-commercial).
2. Copy the **API Key** (v3) into `tmdbKey`.

## 3. Firebase (for couches and the anonymous count)
1. At [console.firebase.google.com](https://console.firebase.google.com) create a project (Spark, the free plan; no card needed). Analytics: off.
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
3. **Build → Firestore Database → Create database**, production mode, a region near your users.
4. **Firestore → Rules**: paste the contents of `firestore.rules` and **Publish**.
5. **Project settings → Your apps → Web (</>)**, register an app, and copy the `firebaseConfig` values into `config.json` → `firebase`.

On the free plan the app can't cost money: if the daily free quota is ever reached, sharing pauses until the next day.

Where to see usage:
- **Authentication → Users**: one anonymous user per phone that started or joined a couch or was counted.
- **Firestore → stats**: one document per day, `n` = phones that opened the app that day.
- **GitHub → Releases**: downloads per APK.

## 4. GitHub and Ko-fi
- `githubRepo`: `owner/repo` of this repository. The app looks for `releases/latest` and offers the `.apk` attached to it.
- `kofi`: the full URL of your Ko-fi page (shown as "Buy us a coffee" in Settings → About).

## 5. Signing key
Create a keystore once and keep it safe (you need the same key for every update, or Android refuses to install over the old version):

```sh
keytool -genkeypair -keystore totc.jks -alias totc -keyalg RSA -keysize 4096 -validity 10000
```

Then create `android/keystore.properties` (not in git):

```
storeFile=/absolute/path/totc.jks
storePassword=...
keyAlias=totc
keyPassword=...
```

## 6. Release
```sh
python3 release.py 1.0.0
```
Create a GitHub release with tag `v1.0.0` and attach `dist/TwoOnTheCouch-1.0.0.apk`.
