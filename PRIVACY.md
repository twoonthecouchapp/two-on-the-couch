# Privacy

Two on the Couch has no ads, no analytics SDKs and no tracking. Here's everything that leaves your phone.

## Trakt
You link your own Trakt account. The app reads your watch history and watchlist and sends the episodes you check off and the shows you add to or remove from your watchlist. The access token stays on your phone and is not included in phone backups. Trakt's own [privacy policy](https://trakt.tv/privacy) applies to your Trakt account.

**Netflix import (optional).** If you import your Netflix viewing history in Settings → Data, the file is read on your phone. The app sends the show titles from it (up to 400) to Trakt's search to find the matching shows, and adds the episodes to your Trakt history with the date you watched them. The file itself is not uploaded anywhere.

## TMDB
The app asks TMDB for public information about shows (streaming services in your country, runtimes, artwork, trailers, episode descriptions). These requests contain show IDs and your chosen country and language, nothing about you. For new-episode notifications, the app also checks TMDB in the background for the shows you follow.

## Your couch (optional)
If you start or join a couch, the app signs in to Firebase (Google) **anonymously**: no email, no password, no name. Stored on the server, readable only by the phones on your couch:

- scores (show ID, 0–4, who: partner 1 or 2)
- checked-off episodes and watchlist changes waiting to be sent to Trakt (removed 3 weeks after they were sent, or after 30 days if they were never sent)
- Pick together swipes (removed after 30 days)
- hidden shows ("not interested") and paused shows, kept while you use the couch
- your streaming services, and for notifications: which shows you follow and which new episodes you were already told about
- a random invite code
- only if you switch on **"We each have our own Trakt account"**: for each phone, its Trakt username and the shows that account has watched (show ID, furthest episode and the date of the last one). This lets check-offs reach both accounts and keeps recommendations from suggesting what one of you has already seen. Switching it off or leaving the couch removes your phone's list.

Names are **not** stored on the server; they stay on each phone. Leaving the couch in the settings removes your phone from it.

## Anonymous count
Once a day the app adds 1 to a counter for that date (`stats/<date> → n`), so we can see roughly how many people use the app. To be allowed to write to the counter, the app signs in to Firebase anonymously, also if you don't use a couch. That gives the phone a random Firebase ID that isn't linked to your name, email or Trakt account, and nothing is stored with the count: no ID, no device, no location. You can turn this off in Settings → Data.

## Feedback
You can email twoonthecouch.app@gmail.com, or (from version 1.3.2) tap **Send feedback** in the settings, which opens your own email app. We receive only what you send: your email address and your message. We use it to answer you and improve the app, and don't share it.

## Updates
The version from GitHub checks GitHub once every few hours for a newer release. GitHub sees that request like any web request. The Google Play version doesn't do this; Google Play handles its updates.

## Delete everything
Email twoonthecouch.app@gmail.com with your couch's invite code (Settings → Your couch, like ABCD-2345). Because everything is anonymous, the code is the only way we can find your couch; we delete everything of it from the server (scores, check-offs, swipes, hidden and paused shows, services, the invite code) within 30 days. Please don't post the code in a public GitHub issue: anyone with the code can join your couch. Without a couch, nothing about you is stored on the server.

In the app, **Leave couch** in the settings removes your phone from the couch. From version 1.3.2, **Delete couch** in the settings removes everything of your couch from the server right away, for both phones. Then uninstall the app.

Questions: email twoonthecouch.app@gmail.com or open an issue on GitHub.
