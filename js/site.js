/* Taos Mesa Land — shared site JS
   Draws the maps from the parcel data that build_parcels.py puts in the page,
   and runs the phone menu and the contact forms.
*/
(function () {
  'use strict';

  // Listing pages sit one folder down (/parcel/foo.html), so their paths need ../
  const PATH_PREFIX = window.location.pathname.includes('/parcel/') ? '../' : '';

  // Taos County's public map, linked from taoscounty.org (Assessor, GIS). It
  // opens on the whole county, not on one parcel. The county's older map
  // (taoscountygis.maps.arcgis.com), which did, asks for a login as of
  // December 2026, so don't go back to it without checking.
  const TAOS_MAP_URL = 'https://experience.arcgis.com/experience/96fa9bb631a24599b679960320b8558a';

  // Assessor lookup deep-link works only if we have the owner-account number (acct field).
  // The lookup portal expects "<acct>.0" with leading zeros stripped.
  const acctToAssessorUrl = (acct) => {
    const num = String(parseInt(acct, 10)) + '.0';
    return 'https://lookup.taoscounty.org/assessor.aspx?source=assessor&page=optOwner'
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

  // Costilla County shows a login page before a record. Visitors don't need an
  // account, but nothing on that page makes it obvious.
  const CO_HINT = '<p class="popup-card__hint">For the record, press Login under Public Users. It’s free, with no account.</p>';

  // The map's own buttons and key sit on top of its pop-ups. While a pop-up is
  // open, hide the ones in its way: all of them on a small map, and only the
  // map-style buttons and scale on a big one.
  function clearRoomForPopups(map, frame) {
    if (!frame) return;
    map.on('popupopen', () => {
      frame.classList.add('popup-open');
      frame.classList.toggle('popup-open--small', frame.offsetWidth < 900);
    });
    map.on('popupclose', () => frame.classList.remove('popup-open', 'popup-open--small'));
  }

  const fmtMoney = (n) => (Number(n) > 0) ? '$' + Number(n).toLocaleString('en-US') : 'No price yet';
  const STATUS_LABEL = { reserved: 'Pending', sold: 'Sold', info: 'Information only' };
  const STATUS_COLOR = { reserved: '#9A4A24', sold: '#1F1B17', info: '#2E364D' };
  const fmtAcres = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ac';

  // The build script writes the parcel data into <script id="tml-data">.
  function readData() {
    const el = document.getElementById('tml-data');
    if (!el) return null;
    try { return JSON.parse(el.textContent); }
    catch (e) { console.error('Parcel data could not be read:', e); return null; }
  }

  function mapUnavailable(el) {
    el.innerHTML = '<p style="padding:24px;font-size:16px;">The map could not load. Every parcel is still listed on this site, with its coordinates.</p>';
  }

  // ---- HOME MAP ------------------------------------------------------------
  function initHomeMap(dataset) {
    const mapEl = document.getElementById('map');
    if (!mapEl) return;
    if (typeof L === 'undefined') { mapUnavailable(mapEl); return; }

    // Center on Taos Mesa (roughly 36.46, -105.78)
    const map = L.map('map', {
      center: [36.475, -105.81],
      zoom: 12,
      scrollWheelZoom: false,  // off until user clicks in; prevents scroll-jacking
      zoomControl: false,  // default top-left control disabled; added bottom-right below
    });
    clearRoomForPopups(map, mapEl.closest('.map-frame'));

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
      const photoUrl = p.photo ? PATH_PREFIX + p.photo : '';
      const statusRow = STATUS_LABEL[p.status]
        ? `<div class="popup-card__row"><span>Status</span><span>${STATUS_LABEL[p.status]}</span></div>` : '';
      const upc = String(p.upc || '');
      const isTaos = /^\d{13}$/.test(upc);
      const isCostilla = p.state_abbr === 'CO';
      const coordsStr = (p.lat != null && p.lon != null)
        ? `${(+p.lat).toFixed(5)}, ${(+p.lon).toFixed(5)}` : '';
      const stateAbbr = p.state_abbr || (p.state || '').split(' ').map(w => w[0]).join('').toUpperCase();
      const arcgisHref = isTaos ? TAOS_MAP_URL : (isCostilla ? COSTILLA_ARCGIS_URL : '');
      const assessorHref = isTaos ? (p.acct ? acctToAssessorUrl(p.acct) : '') : (isCostilla ? (p.assessor_link || '') : '');
      const monoStyle = 'font-family:var(--mono);font-size:11px;';

      const popupHtml = `
        <div class="popup-card">
          ${photoUrl ? `<div class="popup-card__media" style="background-image:url('${photoUrl}')"><span class="photo-tag">Photo of the area, not this lot</span></div>` : ''}
          <div class="popup-card__body">
            <div class="popup-card__county">${p.county}, ${stateAbbr}</div>
            <h3 class="popup-card__title">${p.title}</h3>
            <div class="popup-card__row"><span>Acres</span><span>${fmtAcres(p.acres)}</span></div>
            <div class="popup-card__row"><span>Price</span><span>${fmtMoney(p.price)}</span></div>
            ${statusRow}
            ${upc ? `<div class="popup-card__row"><span>${isTaos ? 'UPC' : 'Parcel'}</span><span class="copyable" data-copy="${upc}" title="Click to copy" style="${monoStyle}">${upc}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
            ${coordsStr ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
            <div class="actions">
              ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">County record ↗</a>` : ''}
              ${arcgisHref ? `<a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">County map ↗</a>` : ''}
            </div>
            ${isCostilla ? CO_HINT : ''}
            <a class="popup-card__cta" href="${PATH_PREFIX}parcel/${p.slug}.html" style="display:block;margin-top:12px;">View parcel</a>
          </div>
        </div>`;
      const popupOpts = { maxWidth: 360, autoPan: true };

      // Polygon outline — interactive, with hover + click popup
      if (p.rings && p.rings.length) {
        const ring = p.rings[0];
        const color = STATUS_COLOR[p.status] || '#7A5A2E';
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
      const marker = L.marker([p.lat, p.lon], { icon, title: p.title, alt: p.title }).addTo(map);
      marker.bindPopup(popupHtml, popupOpts);
    });

    // Fit ALL parcels (Taos + Costilla) in view, keeping pins clear of the
    // editorial overlay card that floats over the top-left of the map.
    function fitAllParcels() {
      if (!bounds.isValid()) return;
      const ov = document.querySelector('.map-overlay');
      // On phones the card sits above the map instead of over it.
      const ovVisible = ov && getComputedStyle(ov).position === 'absolute';
      // Push the fitted area right, past the overlay card.
      // Never let the overlay padding eat more than half the map's width
      // (narrow-but-desktop windows), or fitBounds has no room to work with.
      const maxPad = Math.max(40, mapEl.offsetWidth / 2 - 40);
      // On a phone, also keep the pins below the map-style buttons and scale,
      // and above the key.
      const padTL = ovVisible ? [Math.min(ov.offsetWidth + 60, maxPad), 40] : [40, 120];
      map.fitBounds(bounds, {
        paddingTopLeft: padTL,
        paddingBottomRight: ovVisible ? [40, 40] : [40, 110],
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
        if (getComputedStyle(overlayEl).position !== 'absolute') return;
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
    if (!el) return;
    if (typeof L === 'undefined') { mapUnavailable(el); return; }

    const map = L.map('inset-map', {
      center: [parcel.lat, parcel.lon],
      zoom: 14,
      scrollWheelZoom: false,
      zoomControl: true,
    });

    clearRoomForPopups(map, el.closest('.inset-map-wrapper'));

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
      const color = STATUS_COLOR[parcel.status] || '#7A5A2E';
      // Two-stroke effect: thick bronze outer + cream inner for legibility
      const outerPoly = L.polygon(ring, {
        color,
        weight: 5,
        fillColor: color,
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

      // Same county links as the home map popups, plus the center point.
      const upc = String(parcel.upc || '');
      const centroidLat = parcel.lat;
      const centroidLon = parcel.lon;
      const coordsStr = (centroidLat != null && centroidLon != null)
        ? `${(+centroidLat).toFixed(5)}, ${(+centroidLon).toFixed(5)}` : '—';
      const isCostillaParcel = parcel.state_abbr === 'CO';
      const arcgisHref = /^\d{13}$/.test(upc) ? TAOS_MAP_URL : (isCostillaParcel ? COSTILLA_ARCGIS_URL : '');
      const assessorHref = parcel.acct ? acctToAssessorUrl(parcel.acct) : (isCostillaParcel ? (parcel.assessor_link || '') : '');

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
            ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">County record ↗</a>` : ''}
            ${arcgisHref ? `<a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">County map ↗</a>` : ''}
          </div>
          ${isCostillaParcel ? CO_HINT : ''}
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

                  const arcgisHref = TAOS_MAP_URL;
                  const ownerNum = props.OwnerNum;
                  const assessorHref = ownerNum ? acctToAssessorUrl(ownerNum) : '';
                  const coordsStr = (centroidLat != null) ? `${centroidLat.toFixed(5)}, ${centroidLon.toFixed(5)}` : '—';

                  const monoStyle = 'font-family:var(--mono);font-size:11px;';
                  lyr.bindPopup(
                    `<div class="popup-card"><div class="popup-card__body">
                      <div class="popup-card__county">Neighboring parcel</div>
                      <div style="font-size:13px;color:var(--ink);margin-bottom:6px;line-height:1.3;">${owner}</div>
                      <div class="popup-card__row"><span>Acres</span><span>${acres}</span></div>
                      <div class="popup-card__row"><span>UPC</span><span class="copyable" data-copy="${upc}" title="Click to copy" style="${monoStyle}">${upc}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>
                      ${centroidLat != null ? `<div class="popup-card__row"><span>Coords</span><span class="copyable" data-copy="${coordsStr}" title="Click to copy" style="${monoStyle}">${coordsStr}<svg class="copy-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="9" height="10" rx="1.2"/><path d="M3 11V3a1 1 0 0 1 1-1h7"/></svg></span></div>` : ''}
                      <div class="actions">
                        ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">County record ↗</a>` : ''}
                        <a class="pill-arcgis" href="${arcgisHref}" target="_blank" rel="noopener">County map ↗</a>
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
                      ${assessorHref ? `<a class="pill-assessor" href="${assessorHref}" target="_blank" rel="noopener">County record ↗</a>` : ''}
                      <a class="pill-arcgis" href="${COSTILLA_ARCGIS_URL}" target="_blank" rel="noopener">County map ↗</a>
                    </div>
                    ${assessorHref ? CO_HINT : ''}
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

  // ---- CONTACT FORMS -------------------------------------------------------
  // Each form asks the server whether it can send mail before letting anyone
  // type a long note for nothing. If it can't, Send stays off and the page says
  // so. If a message fails, the text stays in the form and an error shows.
  function setupForm(form) {
    const button = form.querySelector('[type="submit"]');
    const status = form.querySelector('.form-status');
    const url = form.getAttribute('action');
    const say = (text, isError) => {
      status.textContent = text;
      status.classList.toggle('is-error', !!isError);
    };
    const close = () => {
      button.disabled = true;
      say('Messages aren’t open yet. Please check back soon.');
    };

    fetch(url, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : { ready: false }))
      .then((d) => { if (!d || d.ready !== true) close(); })
      .catch(close);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      say('Sending…');
      fetch(url, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
        .then((r) => r.json().catch(() => ({})).then((d) => ({ ok: r.ok && d.ok === true, error: d.error })))
        .then((res) => {
          if (res.ok) { window.location.href = PATH_PREFIX + 'thanks.html'; return; }
          throw new Error(res.error || '');
        })
        .catch((err) => {
          button.disabled = false;
          const detail = err && err.message && !/fetch|network|load failed/i.test(err.message) ? err.message + ' ' : '';
          say('Your message didn’t go through. ' + detail + 'It’s still in the form, so you can try again.', true);
        });
    });
  }

  // ---- PHONE MENU ----------------------------------------------------------
  function setupMenu() {
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.querySelector('.nav');
    if (!toggle || !nav) return;
    const set = (open) => {
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => set(!nav.classList.contains('open')));
    nav.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => set(false)));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); toggle.focus(); }
    });
    document.addEventListener('click', (e) => {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) set(false);
    });
  }

  // A link to one FAQ answer (how-it-works.html#abroad) opens that answer.
  function openLinkedAnswer() {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const el = id && document.getElementById(id);
    if (el && el.tagName === 'DETAILS') { el.open = true; el.scrollIntoView(); }
  }

  function start() {
    setupMenu();
    document.querySelectorAll('form[data-inquiry]').forEach(setupForm);
    document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
    openLinkedAnswer();
    window.addEventListener('hashchange', openLinkedAnswer);

    const data = readData();
    if (!data) return;
    if (document.getElementById('map')) initHomeMap(data);
    const inset = document.getElementById('inset-map');
    if (inset) {
      const parcel = data.parcels.find((p) => p.slug === inset.getAttribute('data-slug'));
      if (parcel) initInsetMap(parcel);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
