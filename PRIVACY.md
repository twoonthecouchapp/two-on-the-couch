# Privacy

Two on the Couch has no ads, no analytics SDKs and no tracking. Here's everything that leaves your phone.

## Trakt
You link your own Trakt account. The app reads your watch history and watchlist and sends the episodes you check off and the shows you add to or remove from your watchlist. The access token stays on your phone. Trakt's own [privacy policy](https://trakt.tv/privacy) applies to your Trakt account.

## TMDB
The app asks TMDB for public information about shows (streaming services in your country, runtimes, artwork, trailers, episode descriptions). These requests contain show IDs and your chosen country and language, nothing about you.

## Your couch (optional)
If you start or join a couch, the app signs in to Firebase (Google) **anonymously**: no email, no password, no name. Stored on the server, readable only by the phones on your couch:

- scores (show ID, 0–4, who: partner 1 or 2)
- checked-off episodes waiting to be sent to Trakt (removed after 3 weeks)
- watchlist changes, hidden shows, paused shows, Pick together swipes (removed after 30 days)
- a random invite code
- only if you switch on **"We each have our own Trakt account"**: for each phone, its Trakt username and the shows that account has watched (show ID, furthest episode and the date of the last one). This lets check-offs reach both accounts and keeps recommendations from suggesting what one of you has already seen. Switching it off or leaving the couch removes your phone's list.

Names are **not** stored on the server; they stay on each phone. Leaving the couch in the settings removes your phone from it.

## Anonymous count
Once a day the app adds 1 to a counter for that date (`stats/<date> → n`), so we can see roughly how many people use the app. Nothing else is stored with it: no ID, no device, no location. You can turn this off in Settings → Language and region.

## Updates
The version from GitHub checks GitHub once every few hours for a newer release. GitHub sees that request like any web request. The Google Play version doesn't do this; Google Play handles its updates.

## Delete everything
Uninstall the app and, if you used a couch, leave it first in the settings. Couch data that nobody uses any more can be deleted on request: email twoonthecouch.app@gmail.com or open an issue on GitHub.

Questions: email twoonthecouch.app@gmail.com or open an issue on GitHub.
