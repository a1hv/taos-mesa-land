#!/usr/bin/env python3
"""
build_parcels.py — Regenerate /parcel/<slug>.html files from data/parcels.json.

Run this from inside the /site directory whenever you:
  - add or remove a parcel in data/parcels.json
  - change a price, description, or status
  - paste in a Stripe Payment Link

    cd site
    python3 build_parcels.py

This reads:
    data/parcels.json
    parcel/_template.html
and writes one HTML file per parcel to /parcel/<slug>.html.
"""
import json, os, sys
from datetime import date

SITE_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_URL = "https://taosmesa.land"

# Static pages included in sitemap.xml (path, priority)
STATIC_PAGES = [
    ("index.html", "1.0"),
    ("about.html", "0.7"),
    ("how-it-works.html", "0.8"),
    ("title-escrow.html", "0.7"),
    ("contact.html", "0.5"),
    ("privacy-policy.html", "0.3"),
    ("terms-of-use.html", "0.3"),
    ("legal/reservation-agreement.html", "0.3"),
    ("legal/sellers-disclosure.html", "0.3"),
]

def jsonld_for(p, state_abbr, price_display):
    """schema.org structured data for one parcel listing."""
    ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": p["title"],
        "description": p["tagline"],
        "url": f'{BASE_URL}/parcel/{p["slug"]}.html',
        "image": f'{BASE_URL}/{p["photos"][0]}',
        "category": "Vacant land",
        "additionalProperty": [
            {"@type": "PropertyValue", "name": "Acreage", "value": p["acres"]},
            {"@type": "PropertyValue", "name": "County",
             "value": f'{p["county"]}, {state_abbr}'},
            {"@type": "PropertyValue", "name": "Parcel ID", "value": p["upc"]},
        ],
    }
    if p.get("lat") and p.get("lon"):
        ld["additionalProperty"].append(
            {"@type": "PropertyValue", "name": "Coordinates",
             "value": f'{p["lat"]}, {p["lon"]}'})
    if p["status"] == "available" and p.get("price"):
        ld["offers"] = {
            "@type": "Offer",
            "price": str(p["price"]),
            "priceCurrency": p.get("currency", "USD"),
            "availability": "https://schema.org/InStock",
            "url": f'{BASE_URL}/parcel/{p["slug"]}.html',
        }
    return json.dumps(ld, indent=2, ensure_ascii=False)

def write_sitemap(parcels):
    today = date.today().isoformat()
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, prio in STATIC_PAGES:
        loc = BASE_URL + "/" if path == "index.html" else f"{BASE_URL}/{path}"
        lines.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod>"
                     f"<priority>{prio}</priority></url>")
    for p in parcels:
        lines.append(f'  <url><loc>{BASE_URL}/parcel/{p["slug"]}.html</loc>'
                     f"<lastmod>{today}</lastmod><priority>0.9</priority></url>")
    lines.append("</urlset>")
    with open(os.path.join(SITE_DIR, "sitemap.xml"), "w") as f:
        f.write("\n".join(lines) + "\n")
    print("  wrote sitemap.xml")

def main():
    json_path = os.path.join(SITE_DIR, "data", "parcels.json")
    with open(json_path) as f:
        data = json.load(f)
    # Stamp the build date, write back, then re-read raw for inlining
    data["generated"] = date.today().isoformat()
    with open(json_path, "w") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    with open(json_path) as f:
        data_raw = f.read()
    with open(os.path.join(SITE_DIR, "parcel", "_template.html")) as f:
        tpl = f.read()

    count = 0
    for p in data["parcels"]:
        photos = p["photos"] + [p["photos"][0]] * 3  # pad if fewer than 3
        status = p["status"]
        status_label = {
            "available": "Available now",
            "reserved":  "Pending",
            "sold":      "Sold",
        }[status]

        if status == "available" and p.get("stripe_payment_link"):
            reserve_btn = (
                f'<a href="{p["stripe_payment_link"]}" target="_blank" rel="noopener" '
                'class="btn btn-primary btn-block">Reserve with $1,000 deposit</a>'
            )
        elif status == "available":
            reserve_btn = (
                '<a href="#inquiry" class="btn btn-primary btn-block" '
                'title="Stripe Payment Link not yet configured">'
                'Reserve with $1,000 deposit</a>'
            )
        elif status == "reserved":
            reserve_btn = (
                '<button class="btn btn-block" disabled '
                'style="opacity:0.55;cursor:not-allowed;">Pending</button>'
            )
        else:  # sold
            reserve_btn = (
                '<button class="btn btn-block" disabled '
                'style="opacity:0.55;cursor:not-allowed;">Sold</button>'
            )

        price_value = p.get("price", 0)
        if price_value and price_value > 0:
            price_display = f'${price_value:,}'
        else:
            price_display = "Price on inquiry"

        # Two-letter USPS state abbreviation, used in breadcrumbs and the
        # spec-card eyebrow. Falls back to the full state name if missing.
        state_abbr = p.get("state_abbr") or p.get("state", "")

        replacements = {
            "{{TITLE}}":         p["title"],
            "{{TAGLINE}}":       p["tagline"],
            "{{DESCRIPTION}}":   p["description"],
            "{{COUNTY}}":        p["county"],
            "{{STATE_ABBR}}":    state_abbr,
            "{{ACRES}}":         f'{p["acres"]}',
            "{{ELEVATION}}":     f'{p["elevation_ft"]:,}',
            "{{ACCESS}}":        p["access"],
            "{{UTILITIES}}":     p["utilities"],
            "{{ZONING}}":        p["zoning"],
            "{{UPC}}":           p["upc"],
            "{{ASSESSOR_LINK}}": p["assessor_link"],
            "{{PRICE_FMT}}":     price_display,
            "{{STATUS}}":        status,
            "{{STATUS_LABEL}}":  status_label,
            "{{RESERVE_BUTTON}}": reserve_btn,
            "{{HERO_PHOTO}}":    photos[0],
            "{{PHOTO_1}}":       photos[0],
            "{{PHOTO_2}}":       photos[1],
            "{{PHOTO_3}}":       photos[2],
            "{{SLUG}}":          p["slug"],
            "{{CANONICAL}}":     f'{BASE_URL}/parcel/{p["slug"]}.html',
            "{{OG_IMAGE}}":      f'{BASE_URL}/{photos[0]}',
            "{{JSONLD}}":        jsonld_for(p, state_abbr, price_display),
        }
        out = tpl
        for k, v in replacements.items():
            out = out.replace(k, str(v))
        # Inline the parcels JSON so the page works over file:// too
        out = out.replace("__TML_DATA__", data_raw)

        fp = os.path.join(SITE_DIR, "parcel", f"{p['slug']}.html")
        with open(fp, "w") as f:
            f.write(out)
        print(f"  wrote parcel/{p['slug']}.html")
        count += 1

    # Also inline the data into index.html
    idx_path = os.path.join(SITE_DIR, "index.html")
    if os.path.exists(idx_path):
        with open(idx_path) as f:
            idx = f.read()
        # Replace any existing inline JSON block with the fresh one. Use plain
        # string find/replace (not regex) because JSON has \u escape sequences.
        START = '<script id="tml-data" type="application/json">'
        END = '</script>'
        i = idx.find(START)
        if i >= 0:
            j = idx.find(END, i + len(START))
            if j >= 0:
                new_idx = idx[:i + len(START)] + data_raw + idx[j:]
                with open(idx_path, "w") as f:
                    f.write(new_idx)
                print("  refreshed inline data in index.html")

    write_sitemap(data["parcels"])

    print(f"\nGenerated {count} parcel pages.")

if __name__ == "__main__":
    main()
