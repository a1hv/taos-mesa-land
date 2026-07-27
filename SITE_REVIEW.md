# Taos Mesa Land — site review

A full read-through of every page, the data, the build script, and the legal drafts. Most of the technical items below have been resolved in this round of edits — those are flagged ✅. The remaining items are off-screen work (legal, photography, entity formation) plus a few editorial / business decisions that are yours to make.

---

## 1 · Blockers (the site doesn't ship until these are fixed)

### ✅ 1a · `build_parcels.py` corrupts every page's inline data — FIXED

The build script was doing a global `str.replace("__TML_DATA__", data_raw)` against the template, which inadvertently replaced the same sentinel inside the JS guard's `if (... .includes('__TML_DATA__'))` check, dumping a multiline JSON string into a single-quoted JS literal that won't parse. The template guard now uses a structural check (`txt.charAt(0) === '{'`) instead of a string sentinel, so the bug can't recur. The 463-line broken duplicate inside `index.html` was also cleaned out (file shrank from 1,395 → 950 lines). All 7 parcel pages were regenerated.

### ⏳ 1b · Reservation Agreement and Seller's Disclosure are explicit drafts

Both legal pages still display the orange "Draft v0.2 — Not yet reviewed by counsel" banner. Both reference `[LLC formation pending; entity name appears on the deed]`. You can't legally accept Stripe deposits as "Taos Mesa Land" until the entity exists and the deed-of-record holder is real. **Off-screen work — needs a NM real-estate attorney and a NM Secretary of State LLC filing (~$50, takes a week).**

### ⏳ 1c · Stripe Payment Links are blank for every parcel

Every `stripe_payment_link` in `data/parcels.json` is still `""`. The "Reserve" button currently scrolls to the inquiry form rather than opening Stripe Checkout — functionally honest given there's no payment account yet, but you'll want real links before launch. **Off-screen work — Stripe account, then create one Payment Link per parcel.**

### ⏳ 1d · No captured acceptance of the Reservation Agreement

When you wire the real Stripe links, turn on **Stripe Checkout's "Terms of Service consent"** checkbox and point it at `/legal/reservation-agreement.html`. That'll give you a timestamped per-buyer record of acceptance, which the agreement's Section 12 currently relies on but doesn't actually capture.

---

## 2 · Functional bugs

### ✅ 2a · Costilla parcel rendered as "Costilla County, NM" everywhere — FIXED
Added a `state_abbr` field to every parcel; updated `_template.html` and `build_parcels.py` to use `{{STATE_ABBR}}`; updated the popup-card and featured-grid renderers in `site.js` to use `p.state_abbr` (with a fallback for parcels that don't have it). Every breadcrumb, meta description, popup, and grid card now reads "Costilla County, CO" correctly.

### ⏳ 2b · Costilla parcel coordinates are placeholder — STILL TODO
`lat: 37.1, lon: -105.4` and `rings: []` in `data/parcels.json`. Needs real coordinates from the Costilla qPublic record (the link is in the JSON's `assessor_link` field).

### ✅ 2c · Casa Vista / Tierra de Chamisa "Albuquerque" — FIXED
Set `city` to empty string for both. Field doesn't render anywhere yet so no visible change, but the data is honest.

### ✅ 2d · Sticky header disappeared under the map — FIXED
Bumped `.site-header { z-index: 1000 }`, above Leaflet's pane stack.

### ✅ 2e · "Sold" and "Reserved" parcels were appearing in the home grid — FIXED
`renderFeaturedGrid` in `js/site.js` now filters to `status === 'available'` and shows a friendly fallback message if none are available. Sold and Reserved parcels still render as map pins (with their status badges) so the map remains a complete picture.

### ⏳ 2f · "Price on inquiry" for sold/reserved — STILL OPEN
Still showing on Mesa Verdolaga (sold), Casa Vista (reserved), Tierra de Chamisa (reserved). Now hidden from the grid (per 2e), but still surfaces in the map popup. If you want to show actual sold prices as social proof, set their `price` to the real figure.

### ✅ 2g · Mobile nav didn't auto-close on link tap — FIXED

### ✅ 2h · Removed the "Click outside the map to release" hint overlay — FIXED
Both the JS that built it and the orphan CSS are gone. Scroll-to-zoom still engages on click silently.

### ✅ 2i · Distance scale collided with the legend — FIXED
Scale moved to `bottomright`; legend keeps the bottom-left.

### ✅ 2j · "Click a marker" → "Click a dot" — FIXED

---

## 3 · Revisions list (your `Revisions.rtf`, status-checked)

- **Zoning is "B50 Non-Residential Land"** — researched. **B50 is an *assessor* (tax) classification, not a zoning restriction. It does not prohibit residential building.** It just means the parcel is taxed at the non-residential mill rate (and isn't subject to the 3% annual valuation cap that residential property gets). The actual zoning is **"County Rural Area"** under Taos County Ordinance 2018-02, which permits single-family residential including off-grid construction subject to standard setbacks and well/septic permits. Once a buyer builds and occupies, they can file a Declaration of Residential Classification with the Assessor (NMSA 7-38-17.1) to switch the parcel to the residential rate. Per the listing pages today: the "Zoning" field still says "Confirm with Taos County Planning & Zoning (typically Rural Agricultural Residential / RAR)" — this is mostly accurate but slightly off; the underlying ordinance category is "County Rural Area," not "RAR" specifically. Worth tightening with the County's exact terminology if you call them. Sources: [NMSA 7-38-17.1](https://law.justia.com/codes/new-mexico/chapter-7/article-38/section-7-38-17-1/) · [Taos County Ordinance 2018-02](https://taoscanyon.org/wp-content/uploads/2020/04/Taos-County-Ordinance-2018-02-Land-Use-Regulations-Final.pdf)
- **Foreign-ownership-of-NM-ag-land law** — researched. The 2025 NM bills targeting foreign acquisition of agricultural land (SB 123 / HB 725) **were not confirmed enacted** as of mid-May 2026 — they're tracked as "considered but not enacted" by the National Agricultural Law Center. Even if they pass, they target *agricultural* land specifically. Your sub-acre B50 lots are not in agricultural production and would fall outside the definition. Federal AFIDA (the older foreign-ownership reporting rule) only kicks in at **>10 acres aggregate**, and reporting duty falls on the foreign acquirer, not the seller — so AFIDA doesn't apply to your parcels either. CFIUS real-estate rules (31 CFR Part 802) require proximity to specific military / airport / port facilities; Taos Mesa is far from any of those. **Bottom line:** for your current inventory and likely buyer pool, no foreign-ownership rule applies. If you ever sell larger parcels (>10 acres) to a buyer from a "foreign adversary" country (China, Cuba, Iran, North Korea, Russia, Syria, Venezuela), get attorney advice. Sources: [NM HB 294 / SB 123 tracking](https://govwatch.net/report/12228) · [NALC 2025 Recap](https://nationalaglawcenter.org/2025-legislative-recap-continued-expansion-of-state-level-foreign-ownership-restrictions/) · [USDA AFIDA overview](https://www.fsa.usda.gov/resources/economic-policy-analysis/afida)
- **Sticky header floats over map** — ✅ done (z-index bump).
- **Remove the "Zoom enabled" hint** — ✅ done.
- **"Click a dot" instead of "marker"** — ✅ done.
- **Better arrangement of popup link buttons** — ✅ done (only Assessor + ArcGIS now, since Google Maps was removed).
- **Make coords copy-on-click; remove "Copy coords" button; add UPC + copy-on-click; remove Google Maps button; rename "GIS"→"ArcGIS" in old Google-Maps color** — ✅ all done. Coords and UPC are now click-to-copy directly from their value cells, with an inline copy-icon SVG (rectangle-stack glyph) and a "✓ Copied" flash. The ArcGIS button is sage-colored where Google Maps used to be.
- **Apply popup changes to inset map too** — ✅ done; same treatment in both home-map and inset-map popups, including neighbor popups.
- **Costilla "NM" → "CO"; popup "C" → "CO"; description mentions San Luis / Great Sand Dunes** — ✅ all done.
- **Distance scale jammed against legend** — ✅ done.
- **About: remove "thirty-day-money-back guarantee printed in tiny type"** — ✅ already absent.
- **FAQ — change "year (or several)" → "decade"** — ✅ done.
- **FAQ — subsume "Does the parcel have utilities?" into well-drilling** — ✅ done.
- **FAQ — split utilities-connection into water + electric** — ✅ done; new "How do I get water?" and "How do I get electric?" entries with the cistern + solar / Kit Carson Electric details broken out.
- **FAQ — be more concise on septic** — ✅ done; collapsed from 3 paragraphs to 1.
- **Header order: About, then Parcels** — ✅ done across all 15 HTML files.
- **Hide neighbor city on parcel-page popups** — ✅ done; address row removed from neighbor popup template.
- **Add copy icon next to copyable items** — ✅ done; inline SVG with hover state.
- **Remove "30-day hold" from marketing pages** — ✅ done on home page, about, FAQ, parcel pages. Left intact in the legal docs (reservation agreement, seller's disclosure) where the 30-day window is a substantive contract term — change those deliberately if you want.
- **Mobile version / app** — open questions, see §7.

---

## 4 · Content & copy issues

### ✅ 4a · Footer / nav inconsistencies — FIXED
Single canonical 4-column footer (brand / Parcels / Company / Legal) is now used on every page, including the parcel pages, the legal pages, and `thanks.html`. FAQ link added to the Company column everywhere.

### 4b · Mineral rights wording — minor cleanup still possible
The FAQ, Reservation Agreement, and Seller's Disclosure all say the same thing in slightly different language. Consider centralizing on one verbatim phrase. Low priority.

### 4c · "Refundable for-cause" terminology — consistent now
Verified. The "thirty days" / "30 days" / "30 calendar days" mix is also gone now — only "the reservation period" appears in marketing copy.

### 4d · Per-parcel utility descriptions
The 4-sentence "off-grid solar + cistern" boilerplate in `data/parcels.json` is still long for a spec table. Now that the FAQ has a dedicated water + electric breakdown, you could trim each parcel's `utilities` field to a one-liner ("Off-grid; solar + rain catchment + hauled water typical") and let the FAQ carry the detail. Editorial call.

### 4e · "Almost certainly not" on the well question — still a touch evasive
Still reads "Almost certainly not" — consider "None of the parcels currently listed have an existing well." Editorial call.

### 4f · Tierra de Chamisa / Casa Vista descriptions are anemic
Now hidden from the grid (per 2e), but still appear if a buyer clicks the map pin. Worth a fuller write-up if you want them as social proof.

### 4g · Contact page "By request" / "Mountain Time, mostly"
Unchanged. Editorial call.

### 4h · FAQ "Why does the county website list a different owner?"
Still mentions "Taos Mesa Land LLC." If the LLC name will end up different, soften the wording before launch.

---

## 5 · Legal observations (non-attorney; treat as questions to ask your NM real-estate lawyer)

Same as before — these are research questions for your attorney, not things I can fix in code:

- **5a · "Acting as a broker" exposure** — selling 7+ parcels under one LLC may trigger NM RE Commission licensing requirements. Confirm.
- **5b · Title insurance under-floor** — most NM title insurers have minimum policy values ($20K–$50K). Your $5K parcels will pay a flat minimum premium (~$350–$500) regardless. Budget for it.
- **5c · Stripe + real estate** — pre-disclose use case to Stripe support; current Stripe policy refunds the full processing fee for refunds <120 days, so update Reservation Agreement §4 (still says "$0.30 retained").
- **5d · Foreign ownership of NM ag land** — see §3 above. Resolved for current inventory; only matters for >10-acre parcels to specific countries.
- **5e · "B50 Non-Residential Land"** — see §3 above. It's a tax classification; doesn't bar building.
- **5f · Choice-of-venue clause** — Reservation Agreement §11 sends disputes to Taos County courts. Out-of-state online-buyer adhesion contracts can run into the buyer's home-state consumer-protection statute. Worth attorney attention.
- **5g · NM Real Estate Disclosure Act** — vacant land is exempt; your Seller's Disclosure is a good-faith equivalent. Confirm no other NM-specific disclosures (lead paint, well water, septic) are triggered for raw lots.

---

## 6 · Open questions / research items

- **Real Stripe Payment Links** for the four active parcels.
- **Real photos** for each parcel (currently three Unsplash placeholders).
- **Real lat/lon and `rings`** for the Costilla parcel.
- **Domain purchase** (`taosmesa.land` via Cloudflare Registrar, ~$25/yr).
- **Email forwarding** for `hello@taosmesa.land` (Cloudflare Email Routing is free).
- **NM LLC formation** + EIN.
- **Title company relationship** — pick one Taos title company and dry-run the workflow on the cheapest parcel before publishing.

---

## 7 · "Mobile version" and "App" (your `Revisions.rtf`)

The site already adapts well to mobile — there's a hamburger nav (now auto-closing on tap), the map switches to a bottom-anchored overlay below 760px, the parcel grid collapses to one column, the gallery rearranges to two columns. So "mobile version" is mostly *done*; what's not done is iterating on a real phone. Strongest candidates for mobile-specific polish:
- The `.map-overlay` editorial card on mobile covers the bottom third of the map. Consider hiding it on mobile entirely (it duplicates the intro section directly below).
- The sticky header consumes ~80px on mobile. Trim the brand wordmark size.
- The parcel-page sticky `.specs-card` (`top: 96px`) overlaps the mobile back button (`top: 78px`).

A native app for a 7-listing inventory is overkill for v1. If/when you want a "save lots / get notified when new ones drop" feature, a **PWA** (Progressive Web App) gets you 90% of the perceived-app value with one `manifest.json` and a service worker — about a half-day of work, no App Store paperwork. Recommended path if you ever want this.

---

## 8 · Polish (low-stakes, defer until after launch)

- The `.legend-dot.available` color (bronze) doesn't match the available-polygon stroke color (sage). Pick one and reuse it.
- `.btn-bronze` is named bronze but actually applies sage colors. Rename to `.btn-sage` or similar.
- `Cormorant Garamond` is in the `--display` fallback chain but not loaded; remove it or add a `<link>`.
- `data/parcels.json` "generated" field is static; have `build_parcels.py` write today's date during build.
- The favicon "T" SVG is duplicated inline across every HTML file. Move to `images/favicon.svg`.
- Anchor-linked sections jump behind the sticky header; add `scroll-margin-top: 96px` to `[id]` selectors.

---

## TL;DR — order of operations to ship

1. ~~Fix the `__TML_DATA__` build-script bug~~ ✅ done.
2. Form the LLC, get an EIN, open a business bank account — about a week of clock time.
3. Get the Reservation Agreement and Seller's Disclosure reviewed by a NM real-estate attorney — $400–$800; budget two weeks.
4. Set up Stripe, create Payment Links, paste them into `data/parcels.json` — an afternoon.
5. Buy the domain, deploy to Cloudflare Pages, set up email — an evening.
6. Walk each parcel with a real camera, replace the Unsplash placeholders — a weekend.
7. ~~Sweep through the technical items in §2 and §3 of this doc~~ ✅ done.
8. Soft-launch with one parcel listed, run one transaction end-to-end with a friendly buyer (or yourself in another name), confirm the title-company workflow works, then list the rest.
