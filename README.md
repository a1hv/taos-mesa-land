# Taos Mesa Land website

The site for taosmesa.land. It’s plain HTML, CSS and JavaScript. One Python script builds the parcel pages, and one small Cloudflare Worker sends the contact forms by email.

## Change something

| To change | Edit | Then run |
| --- | --- | --- |
| A parcel’s price, text, photos or status | `data/parcels.json` | `python3 build_parcels.py` |
| The layout of every parcel page | `parcel/_template.html` | `python3 build_parcels.py` |
| The menu or the footer on every page | `partials/header.html` or `partials/footer.html` | `python3 build_parcels.py` |
| The seller’s name on every page | `site.seller` in `data/parcels.json` | `python3 build_parcels.py` |
| The words on any other page | that `.html` file | nothing |
| Colors, text sizes, spacing | `css/` | nothing |

The script needs Python 3 and nothing else. Don’t edit the finished files in `parcel/` by hand, because the script writes over them.

To look at the site on your own computer, run `python3 -m http.server 8000` in this folder and open <http://localhost:8000>. The forms will say “Messages aren’t open yet”, because only Cloudflare can send them.

### Parcel status

`available` is for sale, `reserved` is pending, `sold` is sold, and `info` is shown for information only, with no price offer and no way to reserve.

### Photos

Each parcel’s `photos` list names files in `images/`. Every file needs an entry in `data/photos.json` with a caption, author, source and license. The current photos show the wider area. When you have photos of a lot itself, change the caption text in `gallery()` and `card()` in `build_parcels.py`, which now says “Photo of the area, not this lot” on every photo.

## Put it on Cloudflare

Use a **Worker**, not Pages. Cloudflare’s Pages product can’t send email.

1. In Cloudflare, buy or add `taosmesa.land`.
2. Go to **Workers & Pages**, create an application, and import this GitHub repository. Leave the build command empty. The deploy command is `npx wrangler deploy`. Cloudflare reads the rest from `wrangler.toml`.
3. In the Worker’s settings, add the custom domain `taosmesa.land`.
4. When that address opens the site, set `BASE_URL` near the top of `build_parcels.py` to `https://taosmesa.land` and run the script. Until then it’s the GitHub address, so that search engines and link previews get one that works. Then take GitHub out of section 3 of the privacy policy.

### Turn on the forms

1. In Cloudflare’s email settings for `taosmesa.land`, verify the inbox that should receive messages, by clicking the link Cloudflare mails to it. Turn on sending for the domain.
2. Forward `hello@taosmesa.land` to that inbox. Then put the address back on the contact page, the privacy policy, the terms of use and the reservation agreement (two places, marked `[email address]`). It was taken off on December 26, 2026, because the domain wasn’t ours yet. `git log -S"mailto:hello"` finds that change.
3. In the Worker’s settings, add a **secret** named `FORM_TO` with that inbox’s address. Don’t put the address in any file here, because this repository is public.
4. Send a test from the contact page and from one parcel page.

Until this is done, the Send button stays off and the page says messages aren’t open yet. If an email fails later, the visitor sees an error and keeps their text.

## Open reservations

Reservations are closed: `site.reservations_open` is `false` in `data/parcels.json`. The script refuses to open them until the seller’s name is filled in and both legal pages are finished.

1. A lawyer approves `legal/reservation-agreement.html` and `legal/sellers-disclosure.html`. Then fill in the highlighted text, remove the draft banner and the draft note at the bottom of each page, and delete the `noindex` line near the top.
2. Set `site.seller`.
3. In Stripe, make one Payment Link per parcel: $1,000, one payment only, agreement to the terms required, and the reservation agreement as the terms. Paste each into that parcel’s `stripe_payment_link`.
4. Set `reservations_open` to `true` and run `python3 build_parcels.py`.

A parcel without a Stripe link shows “Ask about this parcel” instead of a reserve button.

## What’s in the folder

- `worker/index.js`: the form mailer. `wrangler.toml`: Cloudflare settings. `.assetsignore`: files Cloudflare must not publish. `_headers`: security and caching headers.
- `vendor/`: the map library (Leaflet 1.9.4) and two fonts (Fraunces and Inter), stored here so visitors’ browsers don’t have to contact other companies for them. Their licenses are beside them.
- `faq.html` only forwards old links to the questions on `how-it-works.html`.
