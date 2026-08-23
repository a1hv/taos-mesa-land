/* Taos Mesa Land — shared site JS
   Loads /data/parcels.json once, exposes data + helpers, builds the home map.
*/
(function () {
  'use strict';

  const DATA_URL = 'data/parcels.json';
  // Detect if we're one level deep (e.g. /parcel/foo.html) and adjust paths.
  const PATH_PREFIX = window.location.pathname.includes('/parcel/') ? '../' : '';

  // Build a Taos County GIS webmap deep-link from a UPC. This URL goes to a real
  // user-facing map viewer (not raw JSON), highlighting the parcel by UPC.
  const upcToArcgisUrl = (upc) =>
    'https://taoscountygis.maps.arcgis.com/apps/webappviewer/index.html?id=ab467cea4f974194967d9c6a4de17765'
    + '&query=Taos_County_Online_Assessor_Data_5156,UPC_Amende,' + encodeURIComponent(upc);

  // Assessor lookup deep-link works only if we have the owner-account number (acct field).
  // The lookup portal expects "<acct>.0" with leading zeros stripped.
  const acctToAssessorUrl = (acct) => {
    const num = String(parseInt(acct, 10)) + '.0';
    return 'http://lookup.taoscounty.org/assessor.aspx?source=assessor&page=optOwner'
      + '&searchterm=' + num + '&select=' + num + '&selectyr=' + num;
  };

  // Costilla County (CO) equivalent. The county's assessor runs on Tyler
  // Technologies' eTax portal, which deep-links straight to an account by
  // its account number (e.g. "R033050") — no owner/UPC number-crunching
  // needed.
  const costillaAcctToAssessorUrl = (acct) =>
    'https://costilla-assessor-tyler.obus.io/assessor/taxweb/account.jsp?accountNum=' + encodeURIComponent(acct);

  // Costilla's GIS, unlike Taos's, doesn't support deep-linking to a single
  // parcel by number. Its two Experience Builder apps are both broken —
  // experience.arcgis.com/experience/b53923ff848b41ddb1cde5b8bb9c1b80
  // (legacy) traps visitors behind a disclaimer modal with zero clickable
  // elements besides its own broken "upgrade" link, and that link
  // (portico.sidwellco.com/portal/apps/experiencebuilder/...) 500s with an
  // ArcGIS Web Adaptor error — so this points at the plain ArcGIS Online
  // Map Viewer for the same underlying county parcel data instead. It's a
  // general property map, not a parcel-number search, but it actually
  // loads. Revisit if the county ever fixes their Experience Builder apps.
  const COSTILLA_ARCGIS_URL = 'https://www.arcgis.com/apps/mapviewer/index.html?webmap=2bb1bf61d831423fbdb46d381cf09610';

    const fmtMoney = (n) => (Number(n) > 0)
    ? '$' + Number(n).toLocaleString('en-US')
    : 'Price on inquiry';
  const fmtAcres = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ac';

  // Load dataset. Prefer inline data (works over file://); fall back to fetch.
  async function loadData() {
    if (window.TML_DATA) return window.TML_DATA;
    try {
      const res = await fetch(PATH_PREFIX + DATA_URL, { cache: 'default' });
      if (!res.ok) throw new Error('Failed to load parcels.json: ' + res.status);
      return await res.json();
    } catch (err) {
      console.warn('[TML] fetch failed, no inline data available:', err.message);
      throw err;
    }
  }

  // ---- HOME MAP ------------------------------------------------------------
  function initHomeMap(dataset) {
    const mapEl = document.getElementById('map');
    if (!mapEl || typeof L === 'undefined') return;

    // Center on Taos Mesa (roughly 36.46, -105.78)
    const map = L.map('map', {
      center: [36.475, -105.81],
      zoom: 12,
      scrollWheelZoom: false,  // off until user clicks in; prevents scroll-jacking
      zoomControl: false,  // default top-left control disabled; added bottom-right below
    });
    // Zoom control on the right, stacked above the distance scale (added
    // further down) rather than Leaflet's default top-left placement.
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Delegated copy handler. Catches both legacy .pill-copy buttons and the
    // newer in-row .copyable spans (click the value text itself to copy).
    mapEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.copyable, .pill-copy');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const txt = btn.getAttribute('data-copy') || btn.textContent.trim();
      if (!txt) return;
      const setCopied = () => {
        if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
        btn.innerHTML = '✓ Copied';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.innerHTML = btn.dataset.origHtml;
          btn.classList.remove('copied');
        }, 1200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(setCopied).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); setCopied(); } catch (_) {}
          document.body.removeChild(ta);
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); setCopied(); } catch (_) {}
        document.body.removeChild(ta);
      }
    });

    // Click to engage scroll-wheel zoom; click elsewhere to release.
    // (No on-map hint overlay — removed per design feedback.)
    function engage() { map.scrollWheelZoom.enable(); }
    function release() { map.scrollWheelZoom.disable(); }
    mapEl.addEventListener('click', engage);
    document.addEventListener('click', (e) => {
      if (!mapEl.contains(e.target)) release();
    });

    // Two basemaps — Topo loads by default
    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Imagery © Esri', maxZoom: 19 }
    );
    const topo = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Topo © Esri', maxZoom: 19 }
    );
    topo.addTo(map);

    // Distance scale (metric + imperial). Top-right, directly under the
    // Satellite/Topo toggle (CSS in map.css pushes the whole top-right
    // corner down to clear it).
    L.control.scale({ imperial: true, metric: true, maxWidth: 160, position: 'topright' }).addTo(map);

    // Wire basemap buttons
    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-basemap]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const which = btn.getAttribute('data-basemap');
        if (which === 'topo') {
          map.removeLayer(satellite);
          topo.addTo(map);
        } else {
          map.removeLayer(topo);
          satellite.addTo(map);
        }
      });
    });

    // Render parcels
    const bounds = L.latLngBounds([]);

    dataset.parcels.forEach((p) => {
      // Build the popup once per parcel; bind to both the polygon AND the marker.
      const photoUrl = (p.photos && p.photos[0]) ? PATH_PREFIX + p.photos[0] : '';
      const statusLabel = p.status === 'available' ? '' :
        `<span style="color:var(--terracotta);text-transform:uppercase;letter-spacing:0.16em;font-size:10px;">${p.status === 'reserved' ? 'pending' : p.status}</span> · `;
      const upc = String(p.upc || '');
      const isTaos = /^\d{13}$/.test(upc);
      const isCostilla = p.state_abbr === 'CO';
      const coordsStr = (p.lat != null && p.lon != null)
        ? `${(+p.lat).toFixed(5)}, ${(+p.lon).toFixed(5)}` : '';
      const stateAbbr = p.state_abbr || (p.state || '').split(' ').map(w => w[0]).join('').toUpperCase();
      const arcgisHref = isTaos ? upcToArcgisUrl(upc) : (isCostilla ? COSTILLA_ARCGIS_URL : '');
      const assessorHref = isTaos ? (p.acct ? acctToAssessorUrl(p.acct) : '') : (isCostilla ? (p.assessor_link || '') : '');
      const monoStyle = 'font-family:var(--mono);font-size:11px;';

      const popupHtml = `
        <div class="popup-card">
          ${photoUrl ? `<div class="popup-card__media" style="background-image:url('${photoUrl}')"></div>` : ''}
          <div class="popup-card__body">
            <div class="popup-card__county">${p.county}, ${stateAbbr}</div>
            <h3 class="popup-card__title">${p.title}</h3>
            <div class="popup-card__row"><span>Acres</span><span>${fmtAcres(p.acres)}</span></div>
            <div class="popup-card__row"><span>Price</span><span>${fmtMoney(p.price)}</span></div>
            ${upc ? `<div class="popup-card__row"><span>${isTaos ? 'UPC' : 'Parcel'}</span><span class="copyable" data-copy="${upc}" title="Click to copy" style="${monoStyle}">${upc}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
            ${coordsStr ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
            <div class="actions">
              ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">Assessor ↗</a>` : ''}
              ${arcgisHref ? `<a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">ArcGIS ↗</a>` : ''}
            </div>
            <a class="popup-card__cta" href="${PATH_PREFIX}parcel/${p.slug}.html" style="display:block;margin-top:12px;">${statusLabel}View parcel →</a>
          </div>
        </div>`;
      const popupOpts = { maxWidth: 360, autoPan: true };

      // Polygon outline — interactive, with hover + click popup
      if (p.rings && p.rings.length) {
        const ring = p.rings[0];
        const color = p.status === 'reserved' ? '#B8542F' :
                      p.status === 'sold'     ? '#221C16' : '#8C6A3A';
        const baseStyle = {
          color, weight: 2, fillColor: color, fillOpacity: 0.18,
          interactive: true,
        };
        const poly = L.polygon(ring, baseStyle);
        poly.addTo(map);
        poly.bindPopup(popupHtml, popupOpts);
        // Hover affordance: thicker stroke + denser fill so users notice it's clickable
        poly.on('mouseover', () => poly.setStyle({ weight: 3.5, fillOpacity: 0.32 }));
        poly.on('mouseout',  () => poly.setStyle({ weight: 2,   fillOpacity: 0.18 }));
        // Cursor pointer (Leaflet doesn't expose this directly; reach into the SVG element)
        poly.on('add', () => {
          if (poly._path) poly._path.style.cursor = 'pointer';
        });
        ring.forEach((pt) => bounds.extend(pt));
      } else {
        bounds.extend([p.lat, p.lon]);
      }

      // Custom pin marker — also bound to the same popup
      const markerHtml = `<div class="tml-marker ${p.status}"></div>`;
      const icon = L.divIcon({
        className: 'tml-divicon',
        html: markerHtml,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const marker = L.marker([p.lat, p.lon], { icon }).addTo(map);
      marker.bindPopup(popupHtml, popupOpts);
    });

    // Fit ALL parcels (Taos + Costilla) in view, keeping pins clear of the
    // editorial overlay card that floats over the top-left of the map.
    function fitAllParcels() {
      if (!bounds.isValid()) return;
      const ov = document.querySelector('.map-overlay');
      const ovVisible = ov && ov.offsetParent !== null &&
                        getComputedStyle(ov).display !== 'none';
      // Push the fitted area right/down past the overlay card (desktop only;
      // on mobile the overlay is hidden and normal padding applies).
      // Never let the overlay padding eat more than half the map's width
      // (narrow-but-desktop windows), or fitBounds has no room to work with.
      const maxPad = Math.max(40, mapEl.offsetWidth / 2 - 40);
      const padTL = ovVisible ? [Math.min(ov.offsetWidth + 60, maxPad), 40] : [40, 40];
      map.fitBounds(bounds, {
        paddingTopLeft: padTL,
        paddingBottomRight: [40, 40],
        maxZoom: 13,
      });
    }
    fitAllParcels();

    // Keep everything in frame when the window is resized — but stop once
    // the visitor has panned or zoomed on their own.
    let userMoved = false;
    map.on('dragstart', () => { userMoved = true; });
    map.on('zoomstart', () => { userMoved = true; });
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (userMoved) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(fitAllParcels, 200);
    });

    // Hide the editorial overlay while a parcel popup is open, so the popup
    // is never visually covered by it. Restore the overlay on close.
    const overlayEl = document.querySelector('.map-overlay');
    if (overlayEl) {
      overlayEl.style.transition = 'opacity 180ms ease, visibility 180ms';
      map.on('popupopen', () => {
        overlayEl.style.opacity = '0';
        overlayEl.style.visibility = 'hidden';
      });
      map.on('popupclose', () => {
        overlayEl.style.opacity = '';
        overlayEl.style.visibility = '';
      });
    }
  }

  // ---- INSET MAP (per-parcel page) -----------------------------------------
  // Renders a small map of just this parcel, with satellite/topo toggle and
  // a lazy-loaded gray overlay of neighboring parcels (Taos County only,
  // since that's the only public ArcGIS service we wire here).
  const NEIGHBOR_MIN_ZOOM = 15;
  const TAOS_LAYER = 'https://services1.arcgis.com/XSUObhM9CdLiddkA/arcgis/rest/services/Taos_County_Online_Assessor_Data/FeatureServer/1/query';
  const COSTILLA_LAYER = 'https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/ParcelPolygon_CostillaCO/FeatureServer/0/query';

  // Costilla's service doesn't publish a trustworthy acreage attribute (its
  // Total_Area field is unpopulated and Shape__Area is stored in Web Mercator
  // square meters, which overstates true ground area away from the equator).
  // We ask for geometry in true WGS84 (outSR=4326) and compute acreage
  // ourselves from the actual ring coordinates, projected equirectangularly
  // around the ring's mean latitude — accurate to a percent or two for
  // parcels this small, and immune to the Web Mercator distortion.
  function polygonAcresFromLatLngs(latlngs) {
    const ring = (Array.isArray(latlngs) && Array.isArray(latlngs[0])) ? latlngs[0] : latlngs;
    if (!ring || ring.length < 3) return null;
    const lat0 = ring.reduce((s, p) => s + p.lat, 0) / ring.length;
    const R = 6371000, rad = Math.PI / 180;
    const xy = ring.map((p) => [
      p.lng * rad * Math.cos(lat0 * rad) * R,
      p.lat * rad * R,
    ]);
    let A = 0;
    for (let i = 0; i < xy.length - 1; i++) {
      A += xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
    }
    // Close the ring if the last point doesn't repeat the first.
    const [x0, y0] = xy[0], [xn, yn] = xy[xy.length - 1];
    if (x0 !== xn || y0 !== yn) A += xn * y0 - x0 * yn;
    return Math.abs(A) / 2 / 4046.8564224;
  }

  function initInsetMap(parcel) {
    const el = document.getElementById('inset-map');
    if (!el || typeof L === 'undefined') return;

    const map = L.map('inset-map', {
      center: [parcel.lat, parcel.lon],
      zoom: 14,
      scrollWheelZoom: false,
      zoomControl: true,
    });

    // Two basemaps
    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Imagery © Esri', maxZoom: 19 }
    );
    const topo = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Topo © Esri', maxZoom: 19 }
    );
    satellite.addTo(map);

    // Delegated copy handler. Catches both legacy .pill-copy buttons and the
    // newer in-row .copyable spans (click the value text itself to copy).
    el.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.copyable, .pill-copy');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const txt = btn.getAttribute('data-copy') || btn.textContent.trim();
      if (!txt) return;
      const setCopied = () => {
        if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
        btn.innerHTML = '✓ Copied';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.innerHTML = btn.dataset.origHtml;
          btn.classList.remove('copied');
        }, 1200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(setCopied).catch(() => {});
      } else {
        const ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); setCopied(); } catch (_) {}
        document.body.removeChild(ta);
      }
    });

    // Wire basemap buttons inside this inset map's wrapper
    const wrapper = el.closest('.inset-map-wrapper') || el.parentElement;
    if (wrapper) {
      wrapper.querySelectorAll('[data-basemap]').forEach((btn) => {
        btn.addEventListener('click', () => {
          wrapper.querySelectorAll('[data-basemap]').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const which = btn.getAttribute('data-basemap');
          if (which === 'topo') {
            map.removeLayer(satellite); topo.addTo(map);
          } else {
            map.removeLayer(topo); satellite.addTo(map);
          }
        });
      });
    }

    // Highlighted polygon for THIS parcel — bold, prominent, clickable
    if (parcel.rings && parcel.rings.length) {
      const ring = parcel.rings[0];
      const isReserved = parcel.status === 'reserved';
      // Two-stroke effect: thick bronze outer + cream inner for legibility
      const outerPoly = L.polygon(ring, {
        color: isReserved ? '#B8542F' : '#8C6A3A',
        weight: 5,
        fillColor: isReserved ? '#B8542F' : '#8C6A3A',
        fillOpacity: 0.42,
        opacity: 1,
        interactive: true,
      }).addTo(map);
      L.polygon(ring, {
        color: '#F1EAD9',
        weight: 1.5,
        fill: false,
        opacity: 0.85,
        interactive: false,  // let clicks pass through to outerPoly
      }).addTo(map);

      // Build the popup with the same Assessor / ArcGIS / Google Maps links
      // the neighbor popups have, plus a centroid coord readout.
      const upc = String(parcel.upc || '');
      const centroidLat = parcel.lat;
      const centroidLon = parcel.lon;
      const coordsStr = (centroidLat != null && centroidLon != null)
        ? `${(+centroidLat).toFixed(5)}, ${(+centroidLon).toFixed(5)}` : '—';
      const isCostillaParcel = parcel.state_abbr === 'CO';
      const arcgisHref = /^\d{13}$/.test(upc) ? upcToArcgisUrl(upc) : (isCostillaParcel ? COSTILLA_ARCGIS_URL : '');
      const assessorHref = parcel.acct ? acctToAssessorUrl(parcel.acct) : (isCostillaParcel ? (parcel.assessor_link || '') : '');
      const googleMapsHref = (centroidLat != null && centroidLon != null)
        ? `https://www.google.com/maps/?q=${centroidLat},${centroidLon}` : '#';

      const stateAbbr = parcel.state_abbr || (parcel.state || '').split(' ').map(w => w[0]).join('').toUpperCase();
      const monoStyle = 'font-family:var(--mono);font-size:11px;';
      const popupHtml = `
        <div class="popup-card"><div class="popup-card__body">
          <div class="popup-card__county">${parcel.county}${stateAbbr ? ', ' + stateAbbr : ''}</div>
          <h3 class="popup-card__title" style="font-size:18px;margin:0 0 6px;">${parcel.title}</h3>
          <div class="popup-card__row"><span>Acres</span><span>${fmtAcres(parcel.acres)}</span></div>
          <div class="popup-card__row"><span>Price</span><span>${fmtMoney(parcel.price)}</span></div>
          ${upc ? `<div class="popup-card__row"><span>${/^\d{13}$/.test(upc) ? 'UPC' : 'Parcel'}</span><span class="copyable" data-copy="${upc}" title="Click to copy" style="${monoStyle}">${upc}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
          ${coordsStr !== '—' ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
          <div class="actions">
            ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">Assessor ↗</a>` : ''}
            ${arcgisHref ? `<a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">ArcGIS ↗</a>` : ''}
          </div>
        </div></div>`;
      outerPoly.bindPopup(popupHtml, { maxWidth: 360 });
      outerPoly.on('add', () => {
        if (outerPoly._path) outerPoly._path.style.cursor = 'pointer';
      });

      const b = L.latLngBounds(ring);
      map.fitBounds(b, { padding: [30, 30], maxZoom: 16 });
    }

    // ---- Neighbor overlay (Taos County + Costilla County) ----
    // Taos's UPC is a 13-digit numeric assessor key; Costilla parcels are
    // identified by state_abbr since their parcel numbers are shorter and
    // not reliably distinguishable by digit count alone.
    const isTaos = /^\d{13}$/.test(String(parcel.upc || ''));
    const isCostilla = !isTaos && parcel.state_abbr === 'CO';
    if (!isTaos && !isCostilla) return;

    const neighborLayer = L.layerGroup().addTo(map);
    const seenNeighbors = new Set([String(parcel.upc)]);
    let fetchToken = 0;
    let fetchTimer = null;

    function fetchNeighbors() {
      if (map.getZoom() < NEIGHBOR_MIN_ZOOM) {
        neighborLayer.clearLayers();
        seenNeighbors.clear();
        seenNeighbors.add(String(parcel.upc));
        return;
      }
      const b = map.getBounds();
      const bbox = {
        xmin: b.getWest(), ymin: b.getSouth(),
        xmax: b.getEast(), ymax: b.getNorth(),
        spatialReference: { wkid: 4326 }
      };
      const token = ++fetchToken;

      if (isTaos) {
        const params = new URLSearchParams({
          geometry: JSON.stringify(bbox),
          geometryType: 'esriGeometryEnvelope',
          spatialRel: 'esriSpatialRelIntersects',
          outFields: 'UPC,NAME,acres,OwnerNum',
          outSR: '4326', f: 'geojson', returnGeometry: 'true', resultRecordCount: '300'
        });
        fetch(TAOS_LAYER + '?' + params.toString())
          .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
          .then((data) => {
            if (token !== fetchToken) return;
            const feats = (data && data.features) || [];
            feats.forEach((f) => {
              const props = f.properties || {};
              const upc = String(props.UPC || '');
              if (!upc || seenNeighbors.has(upc)) return;
              seenNeighbors.add(upc);
              const layer = L.geoJSON(f, {
                style: {
                  color: '#847866', weight: 1.1, opacity: 0.55,
                  fillColor: '#847866', fillOpacity: 0.04, interactive: true,
                  dashArray: '3 2'
                },
                onEachFeature: (feat, lyr) => {
                  const owner = (props.NAME || '(unknown owner)').toString();
                  const acres = (props.acres != null && !isNaN(props.acres))
                    ? (+props.acres).toFixed(2) + ' ac' : '—';
                  // (Address/city deliberately omitted — we don't surface neighbors'
                  // street addresses on parcel pages.)

                  // Compute centroid from this feature's geometry for the
                  // "copy / view in Google Maps" coord link.
                  let centroidLat = null, centroidLon = null;
                  try {
                    const bounds = lyr.getBounds();
                    const c = bounds.getCenter();
                    centroidLat = c.lat; centroidLon = c.lng;
                  } catch (_) {}

                  const arcgisHref = upcToArcgisUrl(upc);
                  const ownerNum = props.OwnerNum;
                  const assessorHref = ownerNum ? acctToAssessorUrl(ownerNum) : '';
                  const coordsStr = (centroidLat != null) ? `${centroidLat.toFixed(5)}, ${centroidLon.toFixed(5)}` : '—';
                  const googleMapsHref = (centroidLat != null) ? `https://www.google.com/maps/?q=${centroidLat},${centroidLon}` : '#';

                  const monoStyle = 'font-family:var(--mono);font-size:11px;';
                  lyr.bindPopup(
                    `<div class="popup-card"><div class="popup-card__body">
                      <div class="popup-card__county">Neighboring parcel</div>
                      <div style="font-size:13px;color:var(--ink);margin-bottom:6px;line-height:1.3;">${owner}</div>
                      <div class="popup-card__row"><span>Acres</span><span>${acres}</span></div>
                      <div class="popup-card__row"><span>UPC</span><span class="copyable" data-copy="${upc}" title="Click to copy" style="${monoStyle}">${upc}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>
                      ${centroidLat != null ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
                      <div class="actions">
                        ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">Assessor ↗</a>` : ''}
                        <a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">ArcGIS ↗</a>
                      </div>
                    </div></div>`,
                    { maxWidth: 320 }
                  );
                  lyr.on('mouseover', () => lyr.setStyle({ weight: 2, opacity: 0.9, fillOpacity: 0.12, dashArray: null }));
                  lyr.on('mouseout',  () => lyr.setStyle({ weight: 1.1, opacity: 0.55, fillOpacity: 0.04, dashArray: '3 2' }));
                }
              });
              neighborLayer.addLayer(layer);
            });
          })
          .catch(() => { /* swallow — silently degrade */ });
        return;
      }

      // ---- Costilla County ----
      const params = new URLSearchParams({
        geometry: JSON.stringify(bbox),
        geometryType: 'esriGeometryEnvelope',
        spatialRel: 'esriSpatialRelIntersects',
        outFields: 'ParcelNum,Owner_Name,Account_Number',
        outSR: '4326', f: 'geojson', returnGeometry: 'true', resultRecordCount: '300'
      });
      fetch(COSTILLA_LAYER + '?' + params.toString())
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((data) => {
          if (token !== fetchToken) return;
          const feats = (data && data.features) || [];
          feats.forEach((f) => {
            const props = f.properties || {};
            const parcelNum = String(props.ParcelNum || '');
            if (!parcelNum || seenNeighbors.has(parcelNum)) return;
            seenNeighbors.add(parcelNum);
            const layer = L.geoJSON(f, {
              style: {
                color: '#847866', weight: 1.1, opacity: 0.55,
                fillColor: '#847866', fillOpacity: 0.04, interactive: true,
                dashArray: '3 2'
              },
              onEachFeature: (feat, lyr) => {
                const owner = (props.Owner_Name || '(unknown owner)').toString();
                let acresVal = null;
                try { acresVal = polygonAcresFromLatLngs(lyr.getLatLngs()); } catch (_) {}
                const acres = (acresVal != null) ? acresVal.toFixed(2) + ' ac' : '—';

                let centroidLat = null, centroidLon = null;
                try {
                  const c = lyr.getBounds().getCenter();
                  centroidLat = c.lat; centroidLon = c.lng;
                } catch (_) {}

                const acct = props.Account_Number;
                const assessorHref = acct ? costillaAcctToAssessorUrl(acct) : '';
                const coordsStr = (centroidLat != null) ? `${centroidLat.toFixed(5)}, ${centroidLon.toFixed(5)}` : '—';

                const monoStyle = 'font-family:var(--mono);font-size:11px;';
                lyr.bindPopup(
                  `<div class="popup-card"><div class="popup-card__body">
                    <div class="popup-card__county">Neighboring parcel</div>
                    <div style="font-size:13px;color:var(--ink);margin-bottom:6px;line-height:1.3;">${owner}</div>
                    <div class="popup-card__row"><span>Acres</span><span>${acres}</span></div>
                    <div class="popup-card__row"><span>Parcel</span><span class="copyable" data-copy="${parcelNum}" title="Click to copy" style="${monoStyle}">${parcelNum}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>
                    ${centroidLat != null ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
                    <div class="actions">
                      ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">Assessor ↗</a>` : ''}
                      <a class="pill-arcgis" href="${COSTILLA_ARCGIS_URL}" target="_blank" rel="noopener">ArcGIS ↗</a>
                    </div>
                  </div></div>`,
                  { maxWidth: 320 }
                );
                lyr.on('mouseover', () => lyr.setStyle({ weight: 2, opacity: 0.9, fillOpacity: 0.12, dashArray: null }));
                lyr.on('mouseout',  () => lyr.setStyle({ weight: 1.1, opacity: 0.55, fillOpacity: 0.04, dashArray: '3 2' }));
              }
            });
            neighborLayer.addLayer(layer);
          });
        })
        .catch(() => { /* swallow — silently degrade */ });
    }

    // Debounce as the user pans/zooms
    map.on('moveend zoomend', () => {
      clearTimeout(fetchTimer);
      fetchTimer = setTimeout(fetchNeighbors, 250);
    });
    // Initial run
    fetchNeighbors();
  }

  // ---- FEATURED GRID (home page) -------------------------------------------
  function renderFeaturedGrid(dataset) {
    const grid = document.getElementById('featured-grid');
    if (!grid) return;

    // Featured grid only shows currently-available parcels. Sold and reserved
    // parcels still render as map pins (with status badges), but the grid below
    // the map is intended as a "what can I buy right now?" surface.
    const available = dataset.parcels.filter((p) => p.status === 'available');
    if (!available.length) {
      grid.innerHTML = '<div class="muted center" style="grid-column:1/-1;padding:60px 0;">No parcels currently available. <a href="contact.html">Send a note</a> to be notified about new listings.</div>';
      return;
    }
    grid.innerHTML = available.map((p) => {
      const photo = (p.photos && p.photos[0]) ? PATH_PREFIX + p.photos[0] : '';
      const statusBadge = p.status === 'available' ? '' :
        `<div class="parcel-card__status ${p.status}">${p.status}</div>`;
      const stateAbbr = p.state_abbr || (p.state || '').split(' ').map(w => w[0]).join('').toUpperCase();
      return `
        <a class="parcel-card" href="parcel/${p.slug}.html">
          <div class="parcel-card__media" style="background-image:url('${photo}')">${statusBadge}</div>
          <div class="parcel-card__body">
            <div class="parcel-card__county">${p.county}, ${stateAbbr}</div>
            <h3 class="parcel-card__title">${p.title}</h3>
            <p class="muted small mb-3" style="font-style:italic;">${p.tagline}</p>
            <dl class="parcel-card__specs">
              <div><dt>Acres</dt><dd>${p.acres}</dd></div>
              <div><dt>Elev.</dt><dd>${p.elevation_ft.toLocaleString()}'</dd></div>
              <div><dt>Sub-dist.</dt><dd>${p.subdistrict || '—'}</dd></div>
            </dl>
            <div class="parcel-card__footer">
              <div class="parcel-card__price">${fmtMoney(p.price)}</div>
              <div class="parcel-card__cta">View →</div>
            </div>
          </div>
        </a>`;
    }).join('');
  }

  // ---- INQUIRY FORM (per-parcel) -------------------------------------------
  function setupInquiryForm(parcel) {
    const form = document.getElementById('inquiry-form');
    if (!form) return;
    // Prefill the parcel reference
    const ref = form.querySelector('[name="parcel"]');
    if (ref) ref.value = `${parcel.title} (UPC ${parcel.upc})`;
  }

  // ---- PUBLIC API ----------------------------------------------------------
  window.TML = {
    loadData,
    initHomeMap,
    initInsetMap,
    renderFeaturedGrid,
    setupInquiryForm,
    fmtMoney,
    fmtAcres,
  };

  // Mobile nav toggle + back-button wiring (works on every page)
  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.querySelector('.nav');
    if (toggle && nav) {
      toggle.addEventListener('click', () => nav.classList.toggle('open'));
      // Auto-close the mobile menu when any nav link is tapped, so the
      // open menu doesn't briefly cover the next page during navigation.
      nav.querySelectorAll('a').forEach((a) => {
        a.addEventListener('click', () => nav.classList.remove('open'));
      });
    }

    // Back button: prefer browser history if we have any, else go to home.
    document.querySelectorAll('.nav-back').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (window.history.length > 1 && document.referrer && new URL(document.referrer).origin === window.location.origin) {
          window.history.back();
        } else {
          // Fall back to whatever the href is (set per-page to a sensible home link)
          const href = btn.getAttribute('href') || (window.location.pathname.includes('/parcel/') ? '../index.html' : 'index.html');
          window.location.href = href;
        }
      });
    });
  });
})();
