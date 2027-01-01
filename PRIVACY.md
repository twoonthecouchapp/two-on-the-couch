# Privacy

Two on the Couch has no ads, no analytics SDKs and no tracking. Here's everything that leaves your phone.

## Trakt
You link your own Trakt account. The app reads your watch history and watchlist and sends the episodes and films you check off and the shows and films you add to or remove from your watchlist. The access token stays on your phone and is not included in phone backups. Trakt's own [privacy policy](https://trakt.tv/privacy) applies to your Trakt account.

**Netflix import (optional).** If you import your Netflix viewing history in Settings → Data, the file is read on your phone. The app sends the show titles from it (up to 400) to Trakt's search to find the matching shows, and adds the episodes to your Trakt history with the date you watched them. The file itself is not uploaded anywhere.

## TMDB
The app asks TMDB for public information about shows and films (streaming services in your country, runtimes, artwork, trailers, descriptions). These requests contain show or film IDs, what you type when you search for a film, and your chosen country and language, nothing about you. For new-episode notifications, the app also checks TMDB in the background for the shows you follow.

## Your couch (optional)
If you start or join a couch, the app signs in to Firebase (Google) **anonymously**: no email, no password, no name. Stored on the server, readable only by the phones on your couch:

- scores (show ID, 0–4, who: partner 1 or 2)
- checked-off episodes and watchlist changes waiting to be sent to Trakt (removed 3 weeks after they were sent, or after 30 days if they were never sent)
- Pick together swipes (removed after 30 days)
- hidden shows ("not interested") and paused shows, kept while you use the couch
- your streaming services, and for notifications: which shows you follow and which new episodes you were already told about
- for films the same: scores, films seen, swipes, hidden films and your film watchlist, and when each phone last opened films
- a random invite code
- only if you switch on **"We each have our own Trakt account"**: for each phone, its Trakt username and the shows that account has watched (show ID, furthest episode and the date of the last one). This lets check-offs reach both accounts and keeps recommendations from suggesting what one of you has already seen. Switching it off or leaving the couch removes your phone's list.

Names are **not** stored on the server; they stay on each phone. Leaving the couch in the settings removes your phone from it. Your own scores, hidden titles and seen films are then kept on your phone; they also stay on the couch for your partner, unless you tick **Also remove my scores from this couch**. Whoever knows the invite code can join that couch again.

## Reserve code (optional)
No couch? Then your scores are only on your phone, unless you make a **reserve code**. In that case a copy of your scores, hidden titles, films you've seen (with the date), paused shows and film watchlist is stored on the server (Firebase, anonymously, like a couch), so you can get them back on a new phone. Not stored: your name, your Trakt login and what you swiped. Only someone with the code can reach the copy. **Turn off** in Settings → Reserve code deletes the copy from the server; so does starting or joining a couch (your scores then go to the couch). The code works on one phone at a time: used on a new phone, the old one can no longer read or change the copy. If you uninstall the app without turning it off, the copy stays until you delete it with the code, or ask us to.

## Anonymous count
Once a day the app adds 1 to a counter for that date (`stats/<date> → n`), so we can see roughly how many people use the app. To be allowed to write to the counter, the app signs in to Firebase anonymously, also if you don't use a couch or a reserve code. That gives the phone a random Firebase ID that isn't linked to your name, email or Trakt account, and nothing is stored with the count: no ID, no device, no location. You can turn this off in Settings → Data.

## Feedback
Tap **Send feedback** in the settings, which opens your own email app, or email twoonthecouch.app@gmail.com. We receive only what you send: your email address and your message. We use it to answer you and improve the app, and don't share it.

## Updates
The version from GitHub checks GitHub once every few hours for a newer release. GitHub sees that request like any web request. The Google Play version doesn't do this; Google Play handles its updates.

## Delete everything
In the settings, **Delete couch** removes everything of your couch from the server (scores, check-offs, swipes, hidden and paused shows, films, services, the invite code), for both phones. Do this with the latest version of the app: versions before 1.4 don't know about films. **Leave couch** removes only your phone. Do you have a reserve code? **Turn off** in Settings → Reserve code deletes that copy. Then uninstall the app.

Can't use the app any more? Email twoonthecouch.app@gmail.com with your couch's invite code (Settings → Your couch, like ABCD-2345) or your reserve code (like ME-ABCD-2345). Because everything is anonymous, the code is the only way we can find your data; we delete it within 30 days. Please don't post the code in a public GitHub issue: anyone with the code can reach your scores. Without a couch or a reserve code, nothing about what you watch is stored on the server.

Questions: email twoonthecouch.app@gmail.com or open an issue on GitHub.
