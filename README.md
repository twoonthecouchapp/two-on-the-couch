# Two on the Couch

**Stop scrolling, start watching.** A free, open-source Android app for couples who can never decide what to watch next. Shows and films. Watching on your own? Then it becomes Me on the Couch.

Two on the Couch reads what you've watched from your [Trakt](https://trakt.tv) account and turns it into one simple evening screen:

- **Keep watching**: every show you're in the middle of, with the next episode one tap away. Check it off and it goes straight to Trakt.
- **Tonight's pick**: one recommendation for the two of you (or for one of you), with a reason why, the streaming service, a trailer and the expected score for each of you.
- **Pick together**: both swipe yes or no through a short stack of 10. Both say yes, it's a match. One of you alone tonight? Tap your name, and picking is just for you.
- **Films too**: tap Films at the top to pick, rate and track films together. Filter by mood or length, watch the trailer and see where it's streaming. Films also work without Trakt.
- **Me on the Couch**: watching on your own? Choose it at the start or in Settings. Tips, scores and picking are then just for you, with its own name and icon.
- **Coming up**: when the shows you follow come back, and a notification at 17:30 on days a new episode is out (also with the app closed).
- **Us**: rate the shows you watched (0 to 4, each of you), see where you agree and disagree, your watch time per month, and how well the app predicts your taste.
- **Discover**: search all of Trakt, see what's trending, keep a shared watchlist.
- **New to Trakt?** Import your Netflix viewing history (Settings → Data) and rate about 10 shows in a quick starter round, and the picks are personal from day one.
- Little things: "Previously on" (a spoiler-free recap of the last episode you saw), pause a show, a score prompt after a season finale, light/dark theme, text size, ten app icons, English and Dutch.

## How it works

- **Trakt** is the source of truth: watch history, check-offs and the watchlist all live in your own Trakt account. Share one Trakt account, or each link your own: switch on *We each have our own Trakt account* under Your couch and check-offs go to both accounts, while recommendations skip what either of you has seen.
- **Films** use the same couch and the same four tabs. With Trakt linked, the films you check off and your film watchlist go there too; without it, they stay on your phone or your couch.
- **TMDB** adds streaming services for your country (or the big markets combined, if you travel), runtimes, keywords, trailers and artwork.
- **Recommendations** are computed on the phone: related shows from Trakt, overlap in themes and creators, genre preference and quality, tuned per person on your own scores.
- **Your couch** (optional): two phones share scores, check-offs and swipes through a "couch" in Firebase. You sign in anonymously; your partner joins with an 8-character code. No account, no email, no names on the server. See [PRIVACY.md](PRIVACY.md).
- **Reserve code** (optional, if you watch alone): keeps a copy of your scores on the server, so you get them back on a new phone. The code works on one phone at a time. On a couch, the couch code does the same. No account, no email, no name on the server.

## Install

**Get it on Google Play:** https://play.google.com/store/apps/details?id=io.github.twoonthecouch

**iPhone or computer?** Use the web version: [two-on-the-couch.twoonthecouch-app.workers.dev](https://two-on-the-couch.twoonthecouch-app.workers.dev). On an iPhone, open it in Safari, tap Share and then *Add to Home Screen*. It works with the same couch as the Android app, so one of you can use Android and the other an iPhone.

## Build it yourself

You need Node 20+, Python 3, the Android SDK (platform 36) and Gradle 8.

```sh
npm ci
cp config.example.json config.json   # fill in your own keys, see docs/SETUP.md
python3 build_app.py                 # builds www/
npx cap sync android
cd android && gradle assembleRelease # sign with your own keystore (android/keystore.properties)
```

`python3 release.py 1.2.3` does all of that, and first runs the screen check in `tools/qa.py` (every screen in light and dark, normal and largest text, English and Dutch; it stops the build on layout problems, script errors, a failing refresh or check-offs that don't reach Trakt).

Other builds: `python3 release.py 1.2.3 --play` makes a Google Play bundle (no GitHub update check, no tip link). `TOTC_STORE=web python3 build_app.py` builds the web version; `npx wrangler deploy` puts it on Cloudflare Workers (`wrangler.jsonc`), where `worker/index.js` serves it and adds the TMDB key on the server (set it with `npx wrangler secret put TMDB_KEY`).

Project layout:

| Path | What |
|---|---|
| `web/` | the screen: `body.html`, `theme.css`, `app.js`, the recommendation model `model3.js`, `i18n.js` |
| `films/` | films: `core.js` the data, `app.js` the screens |
| `src/engine.js` | everything that talks to Trakt and TMDB |
| `src/shim.js` | the app layer: storage, couch (Firebase), notifications, settings, welcome flow, updates |
| `src/runner.js` | background check for new episodes |
| `i18n/nl.json` | Dutch translation, keyed by the English text. Add a language by adding `i18n/<code>.json` |
| `firestore.rules` | who may read and write what |
| `worker/` | the web version's server: serves `www/` and passes TMDB requests on with the key |
| `tools/` | screen check, icon generator |

## Credits

Show data from [Trakt](https://trakt.tv). Streaming services, runtimes and artwork from [TMDB](https://www.themoviedb.org). Two on the Couch uses Trakt but is not endorsed or certified by Trakt. This product uses the TMDB API but is not endorsed or certified by TMDB. Fonts: Bricolage Grotesque and Figtree (SIL Open Font License).

If the app saves you a few evenings of scrolling, you can [buy us a coffee](https://ko-fi.com/twoonthecouch) ♥.

MIT licensed.
