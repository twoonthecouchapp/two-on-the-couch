/* Two on the Couch: language and region.
   English is the source language; other languages are dictionaries keyed by the English text (i18n/<lang>.json).
   tx("Hello {name}", {name}) translates and fills in values. Static HTML is translated once at startup. */
(function (root) {
  "use strict";
  const DICTS = root.TOTC_DICTS || {}; // filled in by the build: {nl: {...}}
  const ls = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const nav = (navigator.language || "en-US");
  const lang = ls("totc.lang") || "en";   // English until you pick another language (welcome screen or settings)
  const dict = DICTS[lang] || {};
  /* watching alone ("Me on the Couch"): the same texts, but for one person (i18n/solo.json). On a couch you are never alone */
  let solo = ls("totc.solo") === true && !ls("totc.hh");
  const own = s => (solo && ((root.TOTC_SOLO || {})[lang] || {})[s]) || dict[s];
  const guessCountry = () => { const m = /-([A-Z]{2})$/i.exec(nav); return m ? m[1].toUpperCase() : "US"; };
  const country = ls("totc.country") || guessCountry();
  function tx(s, v) {
    let r = own(s) || s;
    if (v) r = r.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
    return r;
  }
  const one = (s, v) => { const r = ((root.TOTC_SOLO || {})[lang] || {})[s]; return tx(r || s, v); }; // the text for one person, also when the app is for two
  const MONTHS = {en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
                  nl: ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]};
  const DAYS = {en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], nl: ["zo", "ma", "di", "wo", "do", "vr", "za"]};
  const FUN = {
    en: ["Digging the remote out from under the couch…", "Paying the electricity bill for the binge…", "Convincing {b} it really is just one more episode…",
      "Popcorn in the microwave…", "Settling the blanket dispute…", "Telling Netflix we're still watching…", "Waking {a} up after the intro…",
      "Filtering out spoilers from coworkers…", "Warming up the TV…", "Putting the chips in a bowl (not straight from the bag!)…", "Subtitles on. No, off. No, on…",
      "Skipping the recap…", "Turning the volume up just a bit too loud…", "Fluffing the cushions…", "Figuring out who picked last time…",
      "Making tea. Or wine…", "Dimming the lights…", "Letting {a} and {b} choose. This may take a while…", "One last bathroom break before the episode…",
      "Pretending we'll go to bed after this one…", "Arguing whether that ending made sense…", "Pausing because {a} needs a snack…",
      "Swearing we'll finish the show we abandoned last year…", "Checking if {b} has secretly watched ahead…", "Scrolling past the same five shows again…",
      "Saying 'you choose' for the third time…", "Vetoing the documentary…", "Counting the episodes we still have to go…",
      "Comparing your tastes. Interesting…", "Predicting {b}'s score…", "Shuffling the swipe stack…", "Looking for a match on the couch…",
      "Making room on the couch for two…", "Writing a recap without spoilers…", "Keeping score so nobody else has to…", "Calculating how much {a} will like this one…"],
    nl: ["De afstandsbediening onder de bank vandaan vissen…", "Energierekening betalen voor de binge…", "{b} overtuigen dat het écht nog maar één aflevering is…",
      "Popcorn in de magnetron…", "Ruzie over de dekens beslechten…", "Netflix laten weten dat we nog kijken…", "{a} wakker maken na de intro…",
      "Spoilers van collega's wegfilteren…", "De tv aanslingeren…", "Chips in een bakje doen (niet uit de zak!)…", "Ondertiteling aan. Nee, uit. Nee, toch aan…",
      "‘Vorige keer op…’ overslaan…", "Het volume nét te hard zetten…", "Kussens in de juiste stand leggen…", "Uitzoeken wie de vorige keer koos…",
      "Thee zetten. Of toch wijn…", "De lampjes dimmen…", "{a} en {b} laten kiezen. Dit kan even duren…", "Nog één keer naar de wc vóór de aflevering…",
      "Doen alsof we na deze echt gaan slapen…", "Discussiëren of dat einde nou klopte…", "Even pauzeren want {a} wil iets lekkers…",
      "Zweren dat we die serie van vorig jaar nog afkijken…", "Checken of {b} stiekem verder heeft gekeken…", "Weer langs dezelfde vijf series scrollen…",
      "Voor de derde keer 'kies jij maar' zeggen…", "De documentaire wegstemmen…", "Tellen hoeveel afleveringen we nog te gaan hebben…",
      "Jullie smaak vergelijken. Interessant…", "Het cijfer van {b} voorspellen…", "De swipestapel schudden…", "Een match zoeken op de bank…",
      "Ruimte maken op de bank voor twee…", "Een samenvatting zonder spoilers schrijven…", "De score bijhouden zodat niemand anders het hoeft…", "Uitrekenen hoeveel {a} deze gaat waarderen…"]};
  /* countries for streaming availability (TMDB / JustWatch regions) */
  const ANY = ["US", "GB", "NL", "CA", "AU", "DE", "FR", "ES"];   // "ALL": no specific country, the big markets combined (for travellers)
  const COUNTRIES = ["ALL", "US", "GB", "CA", "AU", "NZ", "IE", "NL", "BE", "DE", "AT", "CH", "FR", "ES", "IT", "PT", "SE", "NO", "DK", "FI", "PL", "BR", "MX", "AR", "IN", "ZA", "JP", "KR", "SG"];
  const regionName = cc => { if (cc === "ALL") return tx("No specific country (big markets combined)"); try { return new Intl.DisplayNames([lang], {type: "region"}).of(cc); } catch (e) { return cc; } };
  const SHORT = {US: {en: "US", nl: "VS"}, GB: {en: "UK", nl: "VK"}};
  root.tx = tx;
  root.I18N = {
    lang, country, tmdbLang: lang === "en" ? "en-US" : lang + "-" + (country && country !== "ALL" ? country : lang.toUpperCase()),
    anyCountries: ANY, isAny: country === "ALL", shortCC: cc => SHORT[cc] ? (SHORT[cc][lang] || SHORT[cc].en) : cc,
    langs: [["en", "English"], ["nl", "Nederlands"]].filter(([k]) => k === "en" || DICTS[k]),
    months: MONTHS[lang] || MONTHS.en, days: DAYS[lang] || DAYS.en, fun: (FUN[lang] || FUN.en).filter(x => !solo || !/\{[ab]\}|\bwe\b|zo echt|blanket|dekens|picked last|vorige keer koos|you choose|kies jij|your tastes|Jullie|for two|voor twee|for a match|match zoeken/i.test(x)),
    one, get solo() { return solo; }, setSolo(v) { solo = !!v; }, // the welcome screen switches while it is open; everywhere else after a restart
    countries: COUNTRIES, regionName, countryName: () => regionName(country),
    abroad: () => { const o = {}; if (country === "ALL") return o; for (const cc of ["US", "GB"]) if (cc !== country) o[cc] = (SHORT[cc][lang] || SHORT[cc].en); return o; },
    num1: n => (Math.round(n * 10) / 10).toFixed(1).replace(".", lang === "en" ? "." : ","),
    date: (d, mon, y) => lang === "en" ? mon + " " + d + (y ? ", " + y : "") : d + " " + mon + (y ? " " + y : ""),
    minYear: () => +(ls("totc.minYear") || 0),
    /* translate the static HTML once */
    translateStatic(rootEl) {
      if (lang === "en" && !solo) return;
      const walk = document.createTreeWalker(rootEl || document.body, NodeFilter.SHOW_TEXT);
      const done = n => { const e = n.nodeType === 1 ? n : n.parentElement; return e && e.closest("[data-txdone]"); }; // translated before; by now there can be titles in it
      const nodes = []; while (walk.nextNode()) if (!done(walk.currentNode)) nodes.push(walk.currentNode);
      for (const n of nodes) { const t = n.nodeValue.trim(); if (t && own(t)) n.nodeValue = n.nodeValue.replace(t, own(t)); }
      for (const el of (rootEl || document.body).querySelectorAll("[placeholder],[aria-label],[title]"))
        if (!done(el)) for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v && own(v)) el.setAttribute(a, own(v)); }
    },
  };
  document.documentElement.lang = lang; if (solo) document.documentElement.classList.add("solo");
})(window);
