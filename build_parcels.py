#!/usr/bin/env python3
"""
build_parcels.py: rebuilds the site's pages from data/parcels.json.

Run it from this folder after you change data/parcels.json, data/photos.json,
partials/ or parcel/_template.html:

    python3 build_parcels.py

It does five things:
  1. writes one page per parcel in parcel/, from parcel/_template.html
  2. writes the parcel cards and the map data into index.html
  3. copies partials/header.html and partials/footer.html into every page
  4. fills in the seller's name everywhere, and opens or closes reservations
  5. writes sitemap.xml and robots.txt
"""
import html
import hashlib
import json
import re
from datetime import date
from pathlib import Path

SITE = Path(__file__).resolve().parent

# The address the site is at now. Search engines and link previews use it, so it
# has to be one that works. When taosmesa.land is ours and connected, put
# "https://taosmesa.land" here and run this script again.
BASE_URL = "https://a1hv.github.io/taos-mesa-land"
KNOWN_URLS = ("https://taosmesa.land", "https://a1hv.github.io/taos-mesa-land")

# Pages listed in sitemap.xml. The two legal pages are left out while they are drafts.
SITEMAP_PAGES = ["index.html", "how-it-works.html", "about.html", "contact.html",
                 "title-escrow.html", "international-buyers.html", "privacy-policy.html",
                 "terms-of-use.html", "photo-credits.html"]
STATIC_PAGES = SITEMAP_PAGES + ["thanks.html", "legal/reservation-agreement.html",
                                "legal/sellers-disclosure.html"]
STATUS_LABEL = {"available": "For sale", "reserved": "Pending", "sold": "Sold",
                "info": "Information only"}
# The only parcel fields the maps need. Everything else stays out of the page source.
MAP_FIELDS = ["slug", "upc", "title", "county", "state_abbr", "acres", "price", "status",
              "lat", "lon", "rings", "assessor_link", "acct"]

esc = html.escape


# Cloudflare shows pages without ".html", so the addresses given to search engines leave it off.

def read(path):
    return (SITE / path).read_text(encoding="utf-8")


def write(path, text):
    (SITE / path).write_text(text, encoding="utf-8")


def between(text, name, content):
    """Replace whatever sits between <!-- name:start --> and <!-- name:end -->."""
    pattern = re.compile(rf"(<!-- {name}:start -->\n).*?(<!-- {name}:end -->)", re.S)
    out, n = pattern.subn(lambda m: m.group(1) + content + m.group(2), text)
    if n != 1:
        raise SystemExit(f"Expected one {name} block, found {n}")
    return out


def inline_json(text, data):
    """Put the map data in the page. '<' is escaped so it can't end the script tag."""
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    pattern = re.compile(r'(<script id="tml-data" type="application/json">).*?(</script>)', re.S)
    return pattern.sub(lambda m: m.group(1) + raw + m.group(2), text)


def price(p):
    return f'${p["price"]:,}' if p.get("price") else "No price yet"


def stamp(text):
    """Add a short code for each file's contents to our CSS and JS addresses, so
    a visitor's browser fetches a changed file instead of its saved old copy."""
    def add(m):
        digest = hashlib.sha256((SITE / m.group(2)).read_bytes()).hexdigest()[:8]
        return f'{m.group(1)}{m.group(2)}?v={digest}"'
    return re.sub(r'((?:href|src)="(?:\.\./)?)((?:css|js)/[\w.-]+\.(?:css|js))(?:\?v=\w+)?"', add, text)


def site_address(text):
    """Point each page's own address and preview picture at BASE_URL."""
    old = "|".join(re.escape(u) for u in KNOWN_URLS)
    return re.sub(rf'((?:href|content)=")(?:{old})(?=[/"])', lambda m: m.group(1) + BASE_URL, text)


def finish(text, path, site):
    """Shared steps for every page: header, footer, seller name, open or closed."""
    root = "../" if "/" in path else ""
    page = re.search(r'<body data-page="(\w*)"', text).group(1)
    header = read("partials/header.html").replace("{{ROOT}}", root)
    header = re.sub(rf' data-page="{page or "-"}"', ' aria-current="page"', header)
    header = re.sub(r' data-page="\w+"', "", header)
    text = between(text, "header", header)
    text = between(text, "footer", read("partials/footer.html").replace("{{ROOT}}", root))
    seller = site["seller"]
    css = "fill" if seller.startswith("[") else "seller"
    text = re.sub(r'<span class="\w+" data-fill="seller">.*?</span>',
                  lambda m: f'<span class="{css}" data-fill="seller">{esc(seller)}</span>', text)
    state = "open" if site["reservations_open"] else "closed"
    text = re.sub(r'data-reservations="\w+"', f'data-reservations="{state}"', text)
    return stamp(site_address(text))


def card(p, photos):
    ph = photos[p["photos"][0]]
    badge = "" if p["status"] == "available" else (
        f'<div class="parcel-card__status {p["status"]}">{STATUS_LABEL[p["status"]]}</div>')
    return f'''      <a class="parcel-card" href="parcel/{p["slug"]}.html">
        <div class="parcel-card__media">
          <img src="{p["photos"][0]}" width="{ph["width"]}" height="{ph["height"]}" loading="lazy" alt="{esc(ph["caption"])}">
          {badge}<span class="photo-tag">Photo of the area, not this lot</span>
        </div>
        <div class="parcel-card__county">{esc(p["county"])}, {p["state_abbr"]}</div>
        <h3 class="parcel-card__title">{esc(p["title"])}</h3>
        <p class="parcel-card__tagline">{esc(p["tagline"])}</p>
        <div class="parcel-card__footer">
          <span class="parcel-card__price">{price(p)}</span>
          <span class="parcel-card__size">{p["acres"]} acres</span>
        </div>
      </a>
'''


def gallery(p, photos):
    figs = []
    for i, src in enumerate(p["photos"]):
        ph = photos[src]
        lic = (f'<a href="{ph["license_url"]}" target="_blank" rel="license noopener">{ph["license"]}</a>'
               if ph["license"].startswith("CC") else "public domain")
        figs.append(
            f'<figure class="photo"><img src="../{src}" width="{ph["width"]}" height="{ph["height"]}"'
            f'{" " if i == 0 else " loading=%slazy%s " % (chr(34), chr(34))}alt="{esc(ph["caption"])}">'
            f'<figcaption><strong>Photo of the area, not this lot.</strong> {esc(ph["caption"])}. '
            f'Photo: {esc(ph["author"])}, {lic}, cropped.</figcaption></figure>')
    return '<div class="gallery">\n      ' + "\n      ".join(figs) + "\n    </div>"


def actions(p, site):
    """The buttons in the price card."""
    if p["status"] == "info":
        return '<a href="#inquiry" class="btn btn-block">Ask about this parcel</a>'
    if p["status"] in ("reserved", "sold"):
        return f'<p class="specs-note">This parcel is {STATUS_LABEL[p["status"]].lower()}.</p>'
    ask = '<a href="#inquiry" class="btn {} btn-block">Ask about this parcel</a>'
    link = p.get("stripe_payment_link")
    if site["reservations_open"] and link:
        return (f'<a href="{esc(link)}" class="btn btn-primary btn-block">Reserve with a $1,000 deposit</a>'
                + ask.format("")
                + '<p class="specs-note">The deposit holds the parcel for 30 days and is fully refundable for '
                  '48 hours. It comes off the price. It is paid to the seller, not held in escrow. '
                  '<a href="../legal/reservation-agreement.html">Reservation terms</a></p>')
    return (ask.format("btn-primary")
            + '<p class="specs-note"><strong>We aren’t taking reservations or deposits yet.</strong> '
              '<a href="../how-it-works.html">How buying works</a></p>')


def jsonld(p, site):
    """Data for search engines. A price is offered only when the parcel can be reserved."""
    ld = {"@context": "https://schema.org", "@type": "Product", "name": p["title"],
          "description": p["tagline"], "category": "Vacant land",
          "url": f'{BASE_URL}/parcel/{p["slug"]}'}
    if p["status"] != "available" or not (site["reservations_open"] and p.get("stripe_payment_link")):
        return ""
    ld["offers"] = {"@type": "Offer", "price": str(p["price"]), "priceCurrency": "USD",
                    "availability": "https://schema.org/InStock", "url": ld["url"]}
    return ('<script type="application/ld+json">\n'
            + json.dumps(ld, indent=2, ensure_ascii=False).replace("<", "\\u003c") + "\n</script>")


def parcel_page(p, data, photos):
    site = data["site"]
    slug = p["slug"]
    coords = f'{p["lat"]:.5f}, {p["lon"]:.5f}'
    values = {
        "TITLE": esc(p["title"]), "TAGLINE": esc(p["tagline"]), "SLUG": slug,
        "META_DESC": esc(f'{p["acres"]} acres of raw land in {p["county"]}, {p["state"]}. '
                         + ("Shown for information only." if p["status"] == "info" else f"{price(p)}.")),
        "CANONICAL": f"{BASE_URL}/parcel/{slug}",
        "OG_IMAGE": f'{BASE_URL}/{p["photos"][0]}',
        "JSONLD": jsonld(p, site),
        "PLACE": esc(f'{p["county"]}, {p["state"]}'), "COUNTY": esc(p["county"]),
        "PRICE_FMT": price(p), "STATUS": p["status"], "STATUS_LABEL": STATUS_LABEL[p["status"]],
        "ACTIONS": actions(p, site), "ACRES": p["acres"], "ELEVATION": f'{p["elevation_ft"]:,}',
        "ID_LABEL": "UPC" if p["state_abbr"] == "NM" else "Parcel number", "UPC": p["upc"],
        "COORDS": coords,
        "MAPS_LINK": f'https://www.google.com/maps/search/?api=1&amp;query={p["lat"]:.5f}%2C{p["lon"]:.5f}',
        "ASSESSOR_LINK": esc(p["assessor_link"]),
        "RECORD_NOTE": " On the county’s page, press Login under Public Users. It’s free and you don’t need an account." if p["state_abbr"] == "CO" else "",
        "NOTICE": f'<div class="notice"><p><strong>{esc(p["notice"])}</strong></p></div>' if p.get("notice") else "",
        "GALLERY": gallery(p, photos), "KNOW": esc(p["know"]), "DESCRIPTION": esc(p["description"]),
        "REFERENCE": esc(p["reference"]), "ACCESS": esc(p["access"]), "UTILITIES": esc(p["utilities"]),
        "ZONING": esc(p["zoning"]), "RULES": esc(p["rules"]),
        "TITLE_NOTE": esc(p["title_note"]),
    }
    out = read("parcel/_template.html")
    for key, value in values.items():
        out = out.replace("{{" + key + "}}", str(value))
    left = re.findall(r"\{\{[A-Z_]+\}\}", out)
    if left:
        raise SystemExit(f"{slug}: nothing to fill {left}")
    out = inline_json(out, {"parcels": [{k: p[k] for k in MAP_FIELDS if k in p}]})
    path = f"parcel/{slug}.html"
    write(path, finish(out, path, site))


def check(data):
    """Refuse to open reservations while something they depend on is missing."""
    site = data["site"]
    if not site["reservations_open"]:
        return
    problems = []
    if site["seller"].startswith("["):
        problems.append("the seller's name isn't filled in")
    for page in ("legal/reservation-agreement.html", "legal/sellers-disclosure.html"):
        text = read(page)
        if "Not yet reviewed by a lawyer" in text:
            problems.append(f"{page} still says it isn't reviewed by a lawyer")
        if '<span class="fill">' in text:
            problems.append(f"{page} still has highlighted text to fill in")
    if problems:
        raise SystemExit("Reservations can't open yet:\n  - " + "\n  - ".join(problems))


def main():
    data = json.loads(read("data/parcels.json"))
    photos = json.loads(read("data/photos.json"))
    site, parcels = data["site"], data["parcels"]
    check(data)

    for p in parcels:
        parcel_page(p, data, photos)
        print(f'  wrote parcel/{p["slug"]}.html')

    for path in STATIC_PAGES:
        text = read(path)
        if path == "index.html":
            shown = [p for p in parcels if p["status"] in ("available", "info")]
            text = between(text, "cards", "".join(card(p, photos) for p in shown))
            text = inline_json(text, {"parcels": [
                {**{k: p[k] for k in MAP_FIELDS if k in p}, "photo": p["photos"][0]} for p in parcels]})
        write(path, finish(text, path, site))
        print(f"  updated {path}")

    write("faq.html", site_address(read("faq.html")))

    today = date.today().isoformat()
    urls = [BASE_URL + "/" + ("" if p == "index.html" else p[:-5]) for p in SITEMAP_PAGES]
    urls += [f'{BASE_URL}/parcel/{p["slug"]}' for p in parcels]
    write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls)
          + "</urlset>\n")
    write("robots.txt", f"User-agent: *\nAllow: /\nDisallow: /thanks\n\nSitemap: {BASE_URL}/sitemap.xml\n")
    print("  wrote sitemap.xml and robots.txt")


if __name__ == "__main__":
    main()
