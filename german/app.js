/* TAsF – Travel and Surf · UI controller (prototype) */
(function () {
  'use strict';
  const DESTS = window.TASF_DESTINATIONS;
  const ORIGINS = window.TASF_ORIGINS;
  const P = window.TASF_PLANNER;
  const I18N = window.TASF_I18N;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const iso = d => d.toISOString().slice(0, 10);
  const today = new Date();
  const plus = n => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };

  const state = {
    lang: (localStorage.getItem('tasf-lang') || 'en'),
    step: 0, maxStep: 0,
    dateMode: 'flexible', anyTime: true, months: [], start: plus(30), end: plus(37), duration: 7, durationTouched: false,
    level: null, tripType: null, origin: 'MAD', budget: 1500, budgetSet: false, waves: [], waveQuery: '',
    selected: null,
    fcDayIdx: null,
    fsOpen: true,
    fsIndex: 0
  };
  let t = I18N[state.lang];
  const dname = d => P.displayName(d, state.lang);
  const cname = d => (t.countries && t.countries[d.country]) || d.country;

  /* ---------------- SURF FORECAST (Open-Meteo, refreshed daily by scripts/update_forecast.py) ----------------
   * forecast.js sets window.TASF_FORECAST so it works from file:// too. Over http(s) we also
   * fetch forecast.json and use it if it is newer. Older than 48 h → "forecast unavailable". */
  const FC_MAX_AGE = 48 * 3600e3;
  const localIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const SF_LINKS = (window.TASF_SF_LINKS && window.TASF_SF_LINKS.links) || {};
  let FC = null;
  const validFc = doc => doc && typeof doc === 'object' && doc.generatedAt && doc.spots && !isNaN(Date.parse(doc.generatedAt));
  if (validFc(window.TASF_FORECAST)) FC = window.TASF_FORECAST;
  function fcStatus() { return !FC ? 'missing' : (Date.now() - Date.parse(FC.generatedAt) > FC_MAX_AGE ? 'stale' : 'ok'); }
  function spotForecast(id) {
    if (fcStatus() !== 'ok') return null;
    const s = FC.spots[id]; if (!s || !Array.isArray(s.days)) return null;
    if (Date.now() - Date.parse(s.updatedAt || FC.generatedAt) > FC_MAX_AGE) return null;
    const todayIso = localIso(new Date());
    const days = s.days.filter(d => d.date >= todayIso).slice(0, 7);
    return days.length ? { ...s, days } : null;
  }
  const fcCtx = () => ({ spot: spotForecast, today: localIso(new Date()) });
  let evals = new Map();   // id -> evaluation
  let ranking = [];

  /* ---------------- MAP (Leaflet + free light base tiles) ----------------
   * Google-Maps-style map: smooth wheel / pinch zoom from the whole world down to street level,
   * drag to pan. Base layer: OpenStreetMap tiles in greyscale (or CARTO Positron with a key),
   * loaded on demand only (no prefetching). If tiles can't load (offline, blocked), a simple vector
   * world outline (vendor/land-50m.js) is drawn instead, so markers always have a background.
   * Destinations are season-coloured SVG markers inside Leaflet divIcons + a soft coloured zone
   * (L.circle, ~25 km) that becomes visible when you zoom in to regional level. */
  const CFG = window.TASF_CONFIG || {};
  const mapWrap = $('.map-wrap');
  const WORLD = L.latLngBounds([-54, -165], [68, 185]);
  const map = L.map('map', {
    zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 110, wheelDebounceTime: 20,
    minZoom: 1, maxZoom: 10, worldCopyJump: false, inertia: true,
    maxBounds: L.latLngBounds([-84, -100000], [86, 100000]), maxBoundsViscosity: 1
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a> · Natural Earth / world-atlas');

  const basePane = map.createPane('baseCountries'); basePane.style.zIndex = 200;
  const countryLblPane = map.createPane('countryLabels'); countryLblPane.style.zIndex = 260; countryLblPane.style.pointerEvents = 'none';
  const coastHaloPane = map.createPane('coastHalo'); coastHaloPane.style.zIndex = 340; coastHaloPane.style.pointerEvents = 'none';
  const coastPane = map.createPane('coastZones'); coastPane.style.zIndex = 380;
  const labelPane = map.createPane('zoneLabels'); labelPane.style.zIndex = 460;

  // Clean countries-only vector base map (zero city/road clutter)
  const baseRenderer = L.canvas({ pane: 'baseCountries', padding: 0.5 });
  const countriesGeo = window.COUNTRIES_TOPO
    ? topojson.feature(window.COUNTRIES_TOPO, window.COUNTRIES_TOPO.objects.countries)
    : topojson.feature(window.LAND_TOPO, window.LAND_TOPO.objects.land);

  // Render wrapped copies (-360, 0, +360) so panning across the date line stays seamless
  function shiftRing(ring, dx) { return ring.map(pt => [pt[0] + dx, pt[1]]); }
  function shiftGeo(fc, dx) {
    if (!dx) return fc;
    return {
      type: 'FeatureCollection',
      features: (fc.features || []).filter(f => f && f.geometry).map(f => ({
        ...f,
        geometry: f.geometry.type === 'Polygon'
          ? { type: 'Polygon', coordinates: f.geometry.coordinates.map(r => shiftRing(r, dx)) }
          : f.geometry.type === 'MultiPolygon'
            ? { type: 'MultiPolygon', coordinates: f.geometry.coordinates.map(p => p.map(r => shiftRing(r, dx))) }
            : f.geometry
      }))
    };
  }
  [-360, 0, 360].forEach(dx => {
    L.geoJSON(shiftGeo(countriesGeo, dx), {
      pane: 'baseCountries', interactive: false, renderer: baseRenderer,
      style: { fillColor: '#f3f1ea', fillOpacity: 1, color: '#c4d1da', weight: 0.85 }
    }).addTo(map);
  });
  let tileOk = 1, tileErr = 0, fallback = true;

  // Subtle country labels (only countries, zero cities)
  const COUNTRY_CENTERS = [
    ['Spain', 40.3, -3.7], ['Portugal', 39.6, -8.0], ['France', 46.6, 2.3], ['United Kingdom', 54.0, -2.5],
    ['Ireland', 53.3, -8.0], ['Iceland', 64.9, -18.8], ['Morocco', 31.8, -6.5], ['Senegal', 14.5, -14.5],
    ['Namibia', -22.2, 17.5], ['South Africa', -29.5, 24.5], ['Mozambique', -18.5, 35.5], ['Indonesia', -2.5, 118.0],
    ['Japan', 36.2, 138.3], ['Philippines', 12.5, 122.5], ['Sri Lanka', 7.8, 80.7], ['Australia', -25.0, 134.0],
    ['New Zealand', -41.5, 173.0], ['USA', 39.5, -98.5], ['Mexico', 23.6, -102.5], ['Costa Rica', 9.9, -84.1],
    ['Peru', -9.8, -75.0], ['Chile', -33.5, -70.6], ['Brazil', -14.2, -51.9]
  ];
  const countryMarkers = [];
  function buildCountryLabels() {
    countryMarkers.forEach(m => map.removeLayer(m));
    countryMarkers.length = 0;
    COUNTRY_CENTERS.forEach(([name, lat, lon]) => {
      const label = (t.countries && t.countries[name]) || name;
      const m = L.marker([lat, lon], {
        pane: 'countryLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'country-lbl', html: `<span>${esc(label)}</span>`, iconSize: null })
      }).addTo(map);
      countryMarkers.push(m);
    });
  }

  // Extract 50m coastline rings once from LAND_TOPO so each surf zone draws a real coastal relief outline
  const LAND_RINGS = [];
  if (window.LAND_TOPO) {
    const landFc = topojson.feature(window.LAND_TOPO, window.LAND_TOPO.objects.land);
    const pushGeom = g => {
      if (!g) return;
      if (g.type === 'Polygon') LAND_RINGS.push(g.coordinates[0]);
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => LAND_RINGS.push(p[0]));
      else if (g.type === 'GeometryCollection') g.geometries.forEach(pushGeom);
    };
    (landFc.features || [landFc]).forEach(f => pushGeom(f.geometry || f));
  }

  function extractCoastSegments(lat, lon, radiusDeg) {
    const cosLat = Math.max(0.25, Math.cos(lat * Math.PI / 180));
    const segs = [];
    for (let r = 0; r < LAND_RINGS.length; r++) {
      const ring = LAND_RINGS[r];
      let cur = [];
      for (let i = 0; i < ring.length; i++) {
        const pt = ring[i];
        const dy = pt[1] - lat;
        const dx = (pt[0] - lon) * cosLat;
        if (dx * dx + dy * dy <= radiusDeg * radiusDeg) {
          cur.push([pt[1], pt[0]]);
        } else if (cur.length >= 2) {
          segs.push(cur);
          cur = [];
        } else {
          cur = [];
        }
      }
      if (cur.length >= 2) segs.push(cur);
    }
    return segs;
  }

  function fallbackCoastArc(lat, lon, rDeg = 0.85) {
    const pts = [];
    const cosLat = Math.max(0.3, Math.cos(lat * Math.PI / 180));
    for (let a = -70; a <= 70; a += 14) {
      const rad = a * Math.PI / 180;
      pts.push([lat + Math.sin(rad) * rDeg * 0.65, lon + Math.cos(rad) * (rDeg / cosLat) * 0.55]);
    }
    return [pts];
  }

  let markers = {}, layers = {}, zones = {}, halos = {}, zoneSegs = {}, W = 0, H = 0;
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const SEASON_COL = [cssVar('--r0') || '#9aa6b2', cssVar('--r1') || '#eab308', cssVar('--r2') || '#43b659', cssVar('--r3') || '#0b7a3b'];
  const coastHaloRenderer = L.svg({ pane: 'coastHalo', padding: 0.4 });
  const coastRenderer = L.svg({ pane: 'coastZones', padding: 0.4 });

  function shortZoneLabel(d) {
    const n = dname(d).replace(/\s*\([^)]*\)/g, '').trim();
    const c = cname(d);
    return n.toLowerCase().includes(c.toLowerCase()) ? n : `${n} (${c})`;
  }

  function buildMarkers() {
    DESTS.forEach(d => {
      let segs = extractCoastSegments(d.lat, d.lon, 1.35);
      if (!segs.length) segs = extractCoastSegments(d.lat, d.lon, 2.3);
      if (!segs.length) segs = fallbackCoastArc(d.lat, d.lon, 0.9);
      zoneSegs[d.id] = segs;

      const halo = L.polyline(segs, {
        pane: 'coastHalo', renderer: coastHaloRenderer, interactive: false,
        color: SEASON_COL[0], weight: 14, opacity: 0.34, lineCap: 'round', lineJoin: 'round'
      }).addTo(map);
      const line = L.polyline(segs, {
        pane: 'coastZones', renderer: coastRenderer, interactive: true,
        color: SEASON_COL[0], weight: 5.5, opacity: 0.96, lineCap: 'round', lineJoin: 'round',
        className: 'coast-zone-line'
      }).addTo(map);

      line.on('mouseover', e => { if (state.selected !== d.id) showTip(d, e.originalEvent); });
      line.on('mousemove', e => { if (state.selected !== d.id) moveTip(e.originalEvent); });
      line.on('mouseout', hideTip);
      line.on('click', e => { L.DomEvent.stopPropagation(e); selectDest(d.id, { pan: 'ensure' }); });

      halos[d.id] = halo;
      zones[d.id] = line;

      // Zone label pill (replaces big dots; clickable & decluttered)
      const m = L.marker([d.lat, d.lon], {
        pane: 'zoneLabels',
        icon: L.divIcon({
          className: 'zlabel-wrap',
          html: `<button type="button" class="zlabel marker" data-id="${d.id}" aria-label="${esc(d.name)}, ${esc(d.country)}"><i class="zdot"></i><span class="ztxt">${esc(shortZoneLabel(d))}</span><b class="rank"></b></button>`,
          iconSize: null
        })
      }).addTo(map);
      const btn = m.getElement().querySelector('.zlabel');
      L.DomEvent.disableClickPropagation(btn);
      btn.addEventListener('mouseenter', e => { if (state.selected !== d.id) showTip(d, e); });
      btn.addEventListener('mousemove', moveTip);
      btn.addEventListener('mouseleave', hideTip);
      btn.addEventListener('click', e => { e.stopPropagation(); selectDest(d.id, { pan: 'ensure' }); });
      markers[d.id] = btn;
      layers[d.id] = m;
    });
  }

  function wrapMarkers(c = map.getCenter().lng) {
    let changed = false;
    DESTS.forEach(d => {
      const shift = 360 * Math.round((c - d.lon) / 360);
      const lon = d.lon + shift, m = layers[d.id];
      if (!m || Math.abs(m.getLatLng().lng - lon) < 1e-9) return;
      m.setLatLng([d.lat, lon]);
      const shiftedSegs = zoneSegs[d.id].map(seg => seg.map(([la, lo]) => [la, lo + shift]));
      zones[d.id].setLatLngs(shiftedSegs);
      halos[d.id].setLatLngs(shiftedSegs);
      changed = true;
    });
    return changed;
  }

  const markerG = () => Object.keys(markers).length > 0;
  function declutter() {
    if (!markerG()) return;
    const z = map.getZoom();
    const rankedSet = new Set(state.step === 4 ? topMatches().map(r => r.d.id) : []);
    // Priority order: selected > top-5 ranked > iconic/featured spots > higher season rating
    const priority = new Set(['canaries', 'basque', 'bali_bukit', 'japan', 'dakar_south', 'peniche', 'morocco', 'northshore', 'goldcoast', 'costarica', 'iceland', 'jbay', 'peru', 'brazil', 'norcal', 'mentawai', 'maldives_male']);
    const list = DESTS.map(d => {
      const e = evals.get(d.id) || { rating: 0 };
      const pt = map.latLngToContainerPoint(layers[d.id].getLatLng());
      const prio = (state.selected === d.id ? 1000 : 0) + (rankedSet.has(d.id) ? 500 : 0) + (priority.has(d.id) ? 100 : 0) + e.rating * 10;
      return { d, pt, prio, el: markers[d.id] };
    }).sort((a, b) => b.prio - a.prio);

    const placed = [];
    const padX = z >= 5 ? 6 : 12, padY = z >= 5 ? 4 : 8;
    list.forEach(item => {
      const el = item.el;
      if (!el) return;
      const inView = item.pt.x > -40 && item.pt.x < W + 40 && item.pt.y > -20 && item.pt.y < H + 20;
      if (!inView) { el.classList.add('zlabel-hidden'); return; }
      const estW = Math.min(185, Math.max(76, (el.querySelector('.ztxt')?.textContent.length || 12) * 6.3 + 22));
      const estH = 22;
      const box = { x0: item.pt.x - estW / 2 - padX, y0: item.pt.y - estH / 2 - padY, x1: item.pt.x + estW / 2 + padX, y1: item.pt.y + estH / 2 + padY };
      const collides = placed.some(b => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1));
      if (!collides || state.selected === item.d.id || rankedSet.has(item.d.id)) {
        el.classList.remove('zlabel-hidden');
        placed.push(box);
      } else {
        el.classList.add('zlabel-hidden');
      }
    });
    // Adjust coastal stroke thickness gently with zoom
    const wCore = Math.max(4.5, Math.min(8.5, 4.5 + (z - 2) * 0.7));
    const wHalo = wCore * 2.5;
    DESTS.forEach(d => {
      if (!zones[d.id]) return;
      const isSel = state.selected === d.id;
      zones[d.id].setStyle({ weight: isSel ? wCore + 2.5 : wCore });
      halos[d.id].setStyle({ weight: isSel ? wHalo + 6 : wHalo });
    });
  }
  function applyView() {
    if (!markerG()) return;
    declutter();
    mapWrap.classList.toggle('zoomed', map.getZoom() > map.getMinZoom() + 0.3);
  }
  function visibleRect() {
    const r = { x0: 0, y0: 0, x1: W, y1: H };
    if (card && !card.hidden) {
      const mb = mapWrap.getBoundingClientRect(), cb = card.getBoundingClientRect();
      if (cb.left - mb.left > W * 0.35) r.x1 = cb.left - mb.left - 8;
      else r.y1 = cb.top - mb.top - 8;
    }
    return r;
  }
  function centerFor(ll, z) {
    const v = visibleRect(), off = L.point((v.x0 + v.x1) / 2 - W / 2, (v.y0 + v.y1) / 2 - H / 2);
    return map.unproject(map.project(ll, z).subtract(off), z);
  }
  function focusDest(id, z = 6) {
    const m = layers[id]; if (!m) return;
    z = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), z));
    map.flyTo(centerFor(m.getLatLng(), z), z, { duration: 0.75 });
  }
  function fitResults(animate = true) {
    const ds = topMatches().map(r => r.d).filter(d => layers[d.id]);
    if (!ds.length) return;
    const norm = l => ((l % 360) + 540) % 360 - 180;
    const lons = ds.map(d => norm(d.lon)).sort((a, b) => a - b);
    let bi = lons.length - 1, bg = lons[0] + 360 - lons[lons.length - 1];
    for (let i = 0; i < lons.length - 1; i++) if (lons[i + 1] - lons[i] > bg) { bg = lons[i + 1] - lons[i]; bi = i; }
    const start = lons[(bi + 1) % lons.length];
    const adj = l => { l = norm(l); while (l < start - 1e-9) l += 360; return l; };
    const b = L.latLngBounds(ds.map(d => [d.lat, adj(d.lon)]));
    wrapMarkers(b.getCenter().lng);
    const mobile = window.innerWidth <= 900;
    const pad = mobile ? { l: 34, r: 52, t: 34, b: 44 } : { l: 60, r: 70, t: 64, b: 60 };
    map.fitBounds(b, { paddingTopLeft: [pad.l, pad.t], paddingBottomRight: [pad.r, pad.b], maxZoom: 5.5, animate, duration: 0.6 });
    applyView();
  }
  function ensureVisible(id) {
    const m = layers[id]; if (!m) return;
    const v = visibleRect(), p = map.latLngToContainerPoint(m.getLatLng());
    if (p.x > v.x0 + 20 && p.x < v.x1 - 20 && p.y > v.y0 + 20 && p.y < v.y1 - 20) return;
    map.panTo(centerFor(m.getLatLng(), map.getZoom()), { animate: true, duration: 0.5 });
  }
  function resetView(animate = true) { wrapMarkers(WORLD.getCenter().lng); map.fitBounds(WORLD, { animate }); }
  function updateSize() {
    const sz = map.getSize(); W = sz.x; H = sz.y;
    map.setMinZoom(Math.max(1, Math.floor((map.getBoundsZoom(WORLD) - 0.25) * 4) / 4));
  }
  map.on('zoomend', applyView);
  map.on('moveend', () => { if (wrapMarkers()) applyView(); else declutter(); });
  map.on('movestart zoomstart', hideTip);
  map.on('click', () => closeCard());
  $('#zoomIn').onclick = () => map.zoomIn(1);
  $('#zoomOut').onclick = () => map.zoomOut(1);
  $('#zoomReset').onclick = () => resetView(true);

  /* ---------------- SCORING + PAINT ---------------- */
  function originObj() { return ORIGINS.find(o => o.id === state.origin) || ORIGINS[0]; }
  function recompute() {
    ranking = P.rankAll(DESTS, state, originObj(), fcCtx());
    evals = new Map(ranking.map(r => [r.d.id, r.e]));
  }
  function paint() {
    if (!markerG()) return;
    const showRanks = state.step === 4;
    const top = topMatches().map(r => r.d.id);
    DESTS.forEach(d => {
      const btn = markers[d.id], e = evals.get(d.id); if (!btn || !e) return;
      const ri = top.indexOf(d.id);
      const isSel = state.selected === d.id;
      const lbl = shortZoneLabel(d);
      btn.setAttribute('aria-label', `${dname(d)}, ${cname(d)}`);
      btn.querySelector('.ztxt').textContent = lbl;
      btn.className = `zlabel marker r${e.rating}${isSel ? ' selected' : ''}${showRanks && ri >= 0 ? ' ranked' : ''}${btn.classList.contains('zlabel-hidden') ? ' zlabel-hidden' : ''}`;
      const rk = btn.querySelector('.rank');
      rk.textContent = showRanks && ri >= 0 ? `#${ri + 1}` : '';
      layers[d.id].setZIndexOffset(isSel ? 220000 : showRanks && ri >= 0 ? 200000 - ri * 1000 : e.rating * 100);
      const col = SEASON_COL[e.rating];
      zones[d.id].setStyle({ color: isSel ? '#061c28' : col, opacity: isSel ? 1 : 0.96 });
      halos[d.id].setStyle({ color: isSel ? '#ffe14a' : col, opacity: isSel ? 0.65 : (e.rating >= 2 ? 0.36 : 0.22) });
      if (isSel) { halos[d.id].bringToFront(); zones[d.id].bringToFront(); }
    });
    const lw = $('#legendWaves'); if (lw) lw.hidden = true;
    const n = ranking.filter(r => r.e.rating >= 2).length;
    const noDatesYet = state.step === 0 && state.dateMode === 'flexible' && state.anyTime;
    $('#matchCount').textContent = noDatesYet ? t.destCount(DESTS.length) : t.matches(n);
  }
  // Top 5 with regional diversity: at most one sub-destination per parent region (see planner.diversify).
  function topMatches() { return P.diversify(ranking, 5); }

  /* ---------------- TOOLTIP + CARD ---------------- */
  const tip = $('#tooltip');
  function monthStrip(season) {
    return `<div class="mstrip">${season.map((v, i) => `<span class="m r${v}" title="${t.monthsLong[i]}: ${t.seasonLabel[v]}"><i>${t.months[i][0]}</i></span>`).join('')}</div>`;
  }
  function lvlRange(d) { return d.lvl[0] === d.lvl[1] ? t.levelShort[d.lvl[0] - 1] : `${t.levelShort[d.lvl[0] - 1]} → ${t.levelShort[d.lvl[1] - 1]}`; }
  function showTip(d, e) {
    const ev = evals.get(d.id);
    tip.innerHTML = `<div class="tt-head"><b>${esc(dname(d))}</b><span>${esc(cname(d))}</span></div>
      <div class="pill r${ev.rating}">${t.seasonLabel[ev.rating]}</div>
      <div class="tt-sub">${t.ttMonths}</div>${monthStrip(ev.season)}
      <div class="tt-row"><span>${t.ttLevel}</span><b>${lvlRange(d)}</b></div>
      <div class="tt-hint">${t.ttClick}</div>`;
    tip.hidden = false; moveTip(e);
  }
  function moveTip(e) {
    const r = mapWrap.getBoundingClientRect();
    let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > r.width - 8) x = e.clientX - r.left - tw - 14;
    if (y + th > r.height - 8) y = e.clientY - r.top - th - 14;
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  function hideTip() { tip.hidden = true; }

  const card = $('#destCard');
  function reasonText(code) {
    if (code.startsWith('fc:')) { const [, k, r] = code.split(':'); return t.rsFc[k](r); }
    if (code.startsWith('wave:')) return t.rsWave(code.slice(5));
    if (code.startsWith('tag:')) return t.rsTag[code.slice(4)];
    if (code.startsWith('contest:')) { const d = DESTS.find(x => x.id === code.slice(8)); return t.rsContest(d && d.contest ? (d.contest[state.lang] || d.contest.en) : ''); }
    return t[code] || code;
  }
  function costText(c) { return `€${c.lo.toLocaleString()}–€${c.hi.toLocaleString()}`; }
  function hoursText(c) { return c.hours < 0.1 ? '—' : `~${Math.round(c.hours)}${t.h}`; }
  /* Forecast stamps are stored in UTC (ISO, 'Z'); show them in the visitor's own browser time zone,
   * in the UI locale, with the zone label (e.g. "29 oct, 11:42 CET"). */
  function fmtUpdated(iso) {
    const d = new Date(iso); if (isNaN(d)) return iso;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', ...(tz ? { timeZone: tz } : {}) }).format(d);
    } catch (e) { return d.toLocaleString(); }
  }
  const compassT = deg => deg == null ? '—' : t.compass[Math.round((deg % 360) / 22.5) % 16];
  function sfLink(id) {
    return SF_LINKS[id] ? `<a class="fc-link" href="${esc(SF_LINKS[id])}" target="_blank" rel="noopener noreferrer">${t.fcSF}</a>` : '';
  }
  const WATER_TEMPS = window.TASF_WATER_TEMPS || {};
  const WATER_GEAR = window.TASF_WATER_GEAR || (c => ({ key: c >= 23 ? 'warm' : c >= 19 ? 'mild' : c >= 13 ? 'cold' : 'very_cold', tempC: c }));
  const DEST_VIDEOS = window.TASF_DEST_VIDEOS || {};

  function selectedMonthIndices() {
    if (state.dateMode === 'fixed' && state.start && state.end) {
      const s = new Date(state.start + 'T12:00:00'), e = new Date(state.end + 'T12:00:00');
      const set = new Set();
      if (!isNaN(s) && !isNaN(e) && e >= s) {
        for (let d = new Date(s); d <= e && set.size < 12; d.setDate(d.getDate() + 1)) set.add(d.getMonth());
        return [...set];
      }
    }
    if (state.dateMode === 'flexible' && !state.anyTime && state.months.length) return [...state.months].sort((a, b) => a - b);
    return [new Date().getMonth()];
  }

  function waterTempInfo(id, fcDay) {
    if (fcDay && fcDay.waterTempC != null) {
      const g = WATER_GEAR(Math.round(fcDay.waterTempC));
      return { tempC: Math.round(fcDay.waterTempC), key: g.key, live: true, months: [new Date().getMonth()], all: WATER_TEMPS[id] || null };
    }
    const arr = WATER_TEMPS[id];
    const ms = selectedMonthIndices();
    const avg = arr ? Math.round(ms.reduce((a, m) => a + arr[m], 0) / ms.length) : 18;
    const g = WATER_GEAR(avg);
    return { tempC: avg, key: g.key, live: false, months: ms, all: arr || null };
  }

  function waterGearSvg(key) {
    if (key === 'warm') {
      return `<svg class="wg-svg" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M9 11h22l2 18h-9l-4-9-4 9H7l2-18z" fill="#ff9f1c" stroke="#061c28" stroke-width="2" stroke-linejoin="round"/>
        <path d="M9 15h22" stroke="#061c28" stroke-width="1.8"/>
        <path d="M18 11v5m4-5v5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    }
    if (key === 'mild') {
      return `<svg class="wg-svg" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M15 7h10l7 5-3 5-4-2v9l2 8h-6l-1-6-1 6h-6l2-8v-9l-4 2-3-5 7-5z" fill="#2a9d8f" stroke="#061c28" stroke-width="2" stroke-linejoin="round"/>
        <path d="M20 9v10" stroke="#ffe14a" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    }
    if (key === 'cold') {
      return `<svg class="wg-svg" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M15 6h10l9 7-3 4-5-3v10l2 12h-6l-2-10-2 10h-6l2-12V14l-5 3-3-4 9-7z" fill="#1d4e89" stroke="#061c28" stroke-width="2" stroke-linejoin="round"/>
        <path d="M20 8v12" stroke="#ffe14a" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    }
    return `<svg class="wg-svg" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="7.5" r="4" fill="#0b2b3a" stroke="#061c28" stroke-width="1.8"/>
      <path d="M15 11h10l9 6-3 4-5-3v8l2 10h-6l-2-9-2 9h-6l2-10v-8l-5 3-3-4 9-6z" fill="#0b2b3a" stroke="#061c28" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="6.5" cy="19.5" r="2.2" fill="#ffe14a" stroke="#061c28" stroke-width="1.3"/>
      <circle cx="33.5" cy="19.5" r="2.2" fill="#ffe14a" stroke="#061c28" stroke-width="1.3"/>
      <rect x="11" y="34" width="6" height="3.2" rx="1.4" fill="#ffe14a" stroke="#061c28" stroke-width="1.2"/>
      <rect x="23" y="34" width="6" height="3.2" rx="1.4" fill="#ffe14a" stroke="#061c28" stroke-width="1.2"/>
    </svg>`;
  }

  function waterTempBadge(id) {
    const wt = waterTempInfo(id);
    const g = (t.waterGear && t.waterGear[wt.key]) || { label: wt.key, gear: '' };
    const monthLabel = wt.months.length === 1
      ? t.monthsLong[wt.months[0]]
      : wt.months.map(m => t.months[m]).join(', ');
    const srcNote = wt.live ? t.waterLive : t.waterAvg(monthLabel);
    const strip = wt.all ? `<div class="wt-strip-wrap">
      <div class="wt-strip-lbl">${esc(t.waterMonthsTitle || 'Water temp by month')}</div>
      <div class="wt-strip">${wt.all.map((c, i) => {
        const tier = WATER_GEAR(c).key;
        const on = wt.months.includes(i);
        return `<span class="wt-m wt-${tier}${on ? ' on' : ''}" title="${esc(t.monthsLong[i])}: ${c}°C"><i>${t.months[i][0]}</i><em>${c}°</em></span>`;
      }).join('')}</div>
    </div>` : '';
    return `<div class="wt-card wt-${wt.key}">
      <div class="wt-row">
        <div class="wt-icon">${waterGearSvg(wt.key)}</div>
        <div class="wt-body">
          <div class="wt-top"><b>${wt.tempC}°C</b><span class="wt-tag">${esc(g.label)}</span></div>
          <div class="wt-gear">${esc(g.gear)}</div>
          <div class="wt-meta">${esc(srcNote)}</div>
        </div>
      </div>
      ${strip}
    </div>`;
  }

  // 4-colour condition mapping: grey (poor/flat), yellow (fair/small), green (good), red (too big/strong for level)
  function dayCondColor(d) {
    const L = state.level || 4; // default B2 if user hasn't picked level yet
    const wMax = d.waveMax || 0;
    const wind = d.windKmh || 0;
    const gust = d.gustKmh || 0;
    const tooHeavy = (L <= 2 && wMax >= 2.0) || (L <= 4 && wMax >= 3.0) || (wMax >= 4.2) || (wind >= 42) || (gust >= 58);
    if (tooHeavy) return 'red';
    const r = Math.max(1, Math.min(5, Math.round(d.rating || 1)));
    if (r <= 1) return 'grey';
    if (r <= 3) return 'yellow';
    return 'green';
  }

  function starBadgeSvg(rating, cond) {
    const r = Math.max(1, Math.min(5, Math.round(rating || 1)));
    return `<span class="fc-star-badge c-${cond}" aria-label="${t.fcRating} ${r}/5">
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <path d="M18 2.8l4.5 9.1 10.1 1.5-7.3 7.1 1.7 10.1L18 25.8 9 30.6l1.7-10.1-7.3-7.1 10.1-1.5L18 2.8z"/>
      </svg>
      <b>${r}</b>
    </span>`;
  }

  function destVideoBlock(id, inPlanner) {
    const v = DEST_VIDEOS[id];
    if (!v) return '';
    const cap = v.label[state.lang] || v.label.en;
    const credit = (v.credit && (v.credit[state.lang] || v.credit.en)) || '';
    return `<div class="dest-vid${inPlanner ? ' in-planner' : ''}">
      <div class="dest-vid-frame">
        <video autoplay muted loop playsinline webkit-playsinline preload="metadata" poster="${esc(v.poster)}">
          <source src="${esc(v.src)}" type="video/mp4" />
        </video>
        <div class="dest-vid-overlay">
          <span class="dest-vid-cap">${esc(cap)}</span>
          <button type="button" class="dest-vid-btn" data-vtoggle aria-label="${esc(t.videoPlayPause)}" title="${esc(t.videoPlayPause)}">❚❚</button>
        </div>
      </div>
      ${credit ? `<div class="dest-vid-note">${esc(credit)}</div>` : ''}
    </div>`;
  }

  function bindVideoToggles(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-vtoggle]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const vid = btn.closest('.dest-vid').querySelector('video');
        if (!vid) return;
        if (vid.paused) { vid.play().catch(() => {}); btn.textContent = '❚❚'; }
        else { vid.pause(); btn.textContent = '▶'; }
      };
    });
  }

  function renderDayDetail(id, d, f) {
    const dt = new Date(d.date + 'T12:00:00');
    const rel = d.windRel ? t.fcRel[d.windRel] : '';
    const wt = waterTempInfo(id, d);
    const g = (t.waterGear && t.waterGear[wt.key]) || { label: '', gear: '' };
    const wRange = d.waveMax != null ? (d.waveMin === d.waveMax ? `${d.waveMax} m` : `${d.waveMin}–${d.waveMax} m`) : '—';
    const dayTitle = `${t.wdays[dt.getDay()]} ${dt.getDate()} ${t.months[dt.getMonth()]}`;
    const cond = dayCondColor(d);
    return `<div class="fc-detail c-${cond}">
      <div class="fc-detail-head">
        <div><strong>${esc(dayTitle)}</strong> <span class="fc-detail-spot">· ${esc(f.spot)}</span></div>
        <button type="button" class="link fc-detail-close" data-fc-close>${esc(t.fcDetailClose)} ×</button>
      </div>
      <div class="fc-detail-grid">
        <div><span>${esc(t.fcWaveHeight)}</span><b>${wRange}</b></div>
        <div><span>${esc(t.fcSwellInfo)}</span><b>${d.swellPeriod != null ? d.swellPeriod + ' s' : '—'} · ${compassT(d.swellDir)}</b></div>
        <div><span>${esc(t.fcWindInfo)}</span><b>${d.windKmh != null ? d.windKmh + ' km/h' : '—'} ${compassT(d.windDir)}${rel ? ' (' + rel + ')' : ''}${d.gustKmh ? ' · ' + t.fcGust + ' ' + d.gustKmh : ''}</b></div>
        <div><span>${esc(t.fcWaterInfo)}</span><b>${wt.tempC}°C · ${esc(g.gear)}</b></div>
      </div>
      <div class="fc-units">
        <div class="fc-units-title">${esc(t.fcUnitsTitle)}</div>
        <ul>${(t.fcUnits || []).map(([u, desc]) => `<li><b>${esc(u)}:</b> ${esc(desc)}</li>`).join('')}</ul>
      </div>
    </div>`;
  }

    function forecastStrip(id, compact) {
    const head = compact ? '' : `<div class="tt-sub fc-head-row"><span>${t.fcTitle}</span><span class="fc-tap-hint">${esc(t.fcTapHint)}</span></div>`;
    const f = spotForecast(id);
    if (!f) {
      const st = fcStatus();
      const why = st === 'missing' ? t.fcMissing : st === 'stale' ? t.fcStale : '';
      return `${head}<div class="fc fc-off${compact ? ' compact' : ''}" role="note"><b>${t.fcUnavailable}</b>${why ? `<span>${why}</span>` : ''}${compact ? '' : sfLink(id)}</div>`;
    }
    const days = f.days.slice(0, 5);
    const scale = Math.max(3, ...days.map(d => d.waveMax || 0));
    const pct = v => Math.max(12, Math.round((v || 0) / scale * 100));
    const activeIdx = !compact && state.fcDayIdx != null && days[state.fcDayIdx] ? state.fcDayIdx : null;
    const cols = days.map((d, idx) => {
      const dt = new Date(d.date + 'T12:00:00');
      const r = Math.max(1, Math.min(5, Math.round(d.rating || 1)));
      const cond = dayCondColor(d);
      const rel = d.windRel ? t.fcRel[d.windRel] : '';
      const title = `${t.wdays[dt.getDay()]} ${dt.getDate()}: ${d.waveMin}–${d.waveMax} m · ${d.swellPeriod ?? '—'} s · ${d.windKmh ?? '—'} km/h ${compassT(d.windDir)}${rel ? ' (' + rel + ')' : ''} · ${r}/5`;
      const tag = compact ? 'div' : 'button';
      const extra = compact ? '' : ` type="button" data-fc-day="${idx}" aria-expanded="${activeIdx === idx}"`;
      return `<${tag} class="fc-day c-${cond}${activeIdx === idx ? ' active' : ''}"${extra} title="${esc(title)}">
        <span class="fc-wd">${t.wdays[dt.getDay()]}<em>${dt.getDate()}</em></span>
        ${starBadgeSvg(r, cond)}
        <span class="fc-bar" aria-hidden="true"><i style="height:${pct(d.waveMax)}%"></i><b style="height:${pct(d.waveMin)}%"></b></span>
        <span class="fc-h">${d.waveMax != null ? (d.waveMin === d.waveMax ? d.waveMax + 'm' : `${d.waveMin}–${d.waveMax}m`) : '—'}</span>
        <span class="fc-p">${d.swellPeriod != null ? d.swellPeriod + 's' : '—'}</span>
        <span class="fc-w ${d.windRel || ''}">${d.windDir != null ? `<i style="transform:rotate(${d.windDir}deg)">↓</i>` : ''}${d.windKmh ?? '—'}</span>
      </${tag}>`;
    }).join('');
    const detailHtml = activeIdx != null ? renderDayDetail(id, days[activeIdx], f) : '';
    const colorLegend = !compact && t.fcColorsLegend
      ? `<div class="fc-color-legend">${t.fcColorsLegend.map(([c, lbl]) => `<span><i class="fc-dot c-${c}"></i>${esc(lbl)}</span>`).join('')}</div>`
      : '';
    return `${head}<div class="fc fc5${compact ? ' compact' : ''}">
      <div class="fc-grid fc-grid-5">${cols}</div>
      ${colorLegend}
      ${detailHtml}
      ${compact ? '' : `<div class="fc-foot"><span>${t.fcUpdated(fmtUpdated(f.updatedAt || FC.generatedAt))} · ${t.fcSource}</span>${sfLink(id)}</div>`}
    </div>`;
  }

    /** opts.pan: 'focus' = pan/zoom to it (default, e.g. from the results list),
   *  'ensure' = only pan if hidden under the card (map clicks), 'none' = re-render only. */
  function selectDest(id, opts = {}) {
    const pan = opts.pan || 'focus';
    const switched = state.selected !== id;
    if (switched) state.fcDayIdx = null;
    state.selected = id; hideTip();
    const d = DESTS.find(x => x.id === id), ev = evals.get(id);
    const prevScroll = !card.hidden && card.dataset.id === id ? (card.querySelector('.card-scroll') || {}).scrollTop || 0 : 0;
    card.dataset.id = id;
    card.innerHTML = `<button class="card-close" aria-label="Close">×</button>
      <div class="card-scroll">
      <div class="card-head"><div><h3>${esc(dname(d))}</h3><span class="muted">${esc(cname(d))}</span></div><span class="pill r${ev.rating}">${t.seasonLabel[ev.rating]}</span></div>
      ${destVideoBlock(d.id, false)}
      <div class="tt-sub">${t.ttMonths}</div>${monthStrip(ev.season)}
      <p class="notes">${esc(d.notes[state.lang] || d.notes.en)}</p>
      ${waterTempBadge(d.id)}
      ${forecastStrip(d.id, false)}
      <div class="kv"><span>${t.ttLevel}</span><b>${lvlRange(d)}</b></div>
      ${d.contest ? `<div class="kv"><span>${t.contestLabel}</span><b class="kv-small">${esc(d.contest[state.lang] || d.contest.en)}</b></div>` : ''}
      <div class="kv"><span>${t.budgetBand}</span><b>${costText(ev.cost)} <small>${t.approx}</small></b></div>
      <div class="kv"><span>${t.flight} (${esc(originObj().name)})</span><b>${hoursText(ev.cost)} <small>${t.approx}</small></b></div>
      <div class="tt-sub">${t.ttWaves}</div>
      <div class="chips small">${d.waves.map(w => `<span class="chip static ${state.waves.includes(w.name) ? 'on' : ''}">${esc(w.name)} <em>${t.levelShort[w.level - 1]}</em></span>`).join('')}</div>
      ${ev.blockers.length ? `<div class="blockers">${ev.blockers.map(b => `<span>⚠ ${reasonText(b)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="card-foot"><button class="btn primary full" data-plan="${d.id}">${t.planAI}</button></div>`;
    card.hidden = false; mapWrap.classList.add('card-open');
    card.querySelector('.card-scroll').scrollTop = prevScroll;
    card.querySelector('.card-close').onclick = closeCard;
    card.querySelector('[data-plan]').onclick = () => openPlan(d.id);
    card.querySelectorAll('[data-fc-day]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const idx = +btn.dataset.fcDay;
        state.fcDayIdx = state.fcDayIdx === idx ? null : idx;
        selectDest(id, { pan: 'none' });
      };
    });
    const fcClose = card.querySelector('[data-fc-close]');
    if (fcClose) fcClose.onclick = () => { state.fcDayIdx = null; selectDest(id, { pan: 'none' }); };
    bindVideoToggles(card);
    // Sync Step 0 ("When can you go?") when the user picks a destination on the map
    if (state.step === 0 && opts.syncDates !== false) {
      body.innerHTML = renderDates();
      bindStep();
    }
    paint();
    if (pan === 'focus') focusDest(id, opts.z || Math.max(map.getZoom(), 7));
    else if (pan === 'ensure') ensureVisible(id);
  }
  function closeCard() {
    if (!card.hidden) {
      card.hidden = true;
      mapWrap.classList.remove('card-open');
      state.selected = null;
      state.fcDayIdx = null;
      if (state.step === 0) { body.innerHTML = renderDates(); bindStep(); }
      paint();
    }
  }

  /* ---------------- STEPS ---------------- */
  const body = $('#stepBody');
  const STEP_RENDER = [renderDates, renderLevel, renderTrip, renderBudget, renderResults];

  function renderStepper() {
    $('#stepper').innerHTML = t.steps.map((s, i) => `<button class="st ${i === state.step ? 'cur' : ''} ${i <= state.maxStep ? 'ok' : ''}" data-step="${i}" ${i > state.maxStep ? 'disabled' : ''}><span class="n">${i + 1}</span><span class="l">${s}</span></button>`).join('<span class="bar"></span>');
    $('#stepper').querySelectorAll('[data-step]').forEach(b => b.onclick = () => go(+b.dataset.step));
  }
  function go(i) {
    state.step = Math.max(0, Math.min(4, i));
    state.maxStep = Math.max(state.maxStep, state.step);
    if (state.step >= 3) state.budgetSet = true;
    renderAll();
    body.scrollTop = 0;
    if (state.step === 4) { state.fsOpen = true; state.fsIndex = 0; setTimeout(() => fitResults(true), 120); }
  }
  function renderAll() {
    recompute();
    renderStepper();
    document.body.classList.toggle('on-results', state.step === 4);
    body.classList.remove('enter'); void body.offsetWidth; body.classList.add('enter');
    body.innerHTML = STEP_RENDER[state.step]();
    bindStep();
    $('#backBtn').style.visibility = state.step === 0 ? 'hidden' : 'visible';
    const nb = $('#nextBtn');
    nb.textContent = state.step === 3 ? t.seeResults : state.step === 4 ? t.restart : t.next;
    nb.disabled = (state.step === 1 && !state.level) || (state.step === 2 && !state.tripType);
    $('#backBtn').textContent = t.back;
    paint();
    applyView();   // re-run declutter: ranked badges get more room on the results step
    if (state.selected) selectDest(state.selected, { pan: 'none', syncDates: false });
    renderFullscreenMatches();
  }
  function update() { recompute(); paint(); if (state.selected) selectDest(state.selected, { pan: 'none' }); refreshNext(); }
  function refreshNext() { $('#nextBtn').disabled = (state.step === 1 && !state.level) || (state.step === 2 && !state.tripType); }

  function renderDates() {
    const durs = [3, 5, 7, 10, 14, 21];
    const selDest = state.selected ? DESTS.find(x => x.id === state.selected) : null;
    const selHero = selDest ? `<div class="dates-dest-hero">
      ${destVideoBlock(selDest.id, true)}
      <div class="dates-dest-bar">
        <span class="dates-dest-tag">${esc(dname(selDest))} · ${esc(cname(selDest))}</span>
        <button type="button" class="link" id="clearFocusDest">${esc(t.destDatesClear)}</button>
      </div>
    </div>` : '';
    const title = selDest ? t.destDatesTitle(dname(selDest)) : t.datesTitle;
    const lead = selDest ? t.destDatesLead(cname(selDest)) : t.datesLead;
    return `${selHero}<h2>${esc(title)}</h2><p class="lead">${esc(lead)}</p>
      <div class="seg" role="tablist">
        <button class="${state.dateMode === 'fixed' ? 'on' : ''}" data-mode="fixed">${t.fixed}</button>
        <button class="${state.dateMode === 'flexible' ? 'on' : ''}" data-mode="flexible">${t.flexible}</button>
      </div>
      ${state.dateMode === 'fixed' ? `
        <div class="dates">
          <label>${t.from}<input type="date" id="dStart" value="${state.start}" min="${iso(today)}"></label>
          <label>${t.to}<input type="date" id="dEnd" value="${state.end}" min="${state.start}"></label>
        </div>
        <p class="muted small">${t.nights(P.tripDays(state))}</p>` : `
        <h4>${t.pickMonths}</h4>
        <div class="months">
          <button class="chip wide ${state.anyTime ? 'on' : ''}" data-any>${t.anyTime}</button>
          ${t.months.map((m, i) => `<button class="chip ${!state.anyTime && state.months.includes(i) ? 'on' : ''}" data-month="${i}">${m}</button>`).join('')}
        </div>
        <h4>${t.duration}</h4>
        <div class="chips">${durs.map(n => `<button class="chip ${state.duration === n ? 'on' : ''}" data-dur="${n}">${t.days(n)}</button>`).join('')}</div>`}
      <p class="disclaimer">${t.disclaimer}</p>`;
  }
  function renderLevel() {
    const codes = P.LEVEL_CODES;
    return `<h2>${t.levelTitle}</h2><p class="lead">${t.levelLead}</p>
      <div class="cards levels8" role="radiogroup" aria-label="${esc(t.levelTitle)}">${t.levels.map((l, i) => `<button class="opt lvl ${state.level === i + 1 ? 'on' : ''}" data-level="${i + 1}" role="radio" aria-checked="${state.level === i + 1}"><span class="lvl-code g${codes[i][0]}">${codes[i]}</span><span class="lvl-txt">${esc(l)}</span><span class="lvl-check" aria-hidden="true">${state.level === i + 1 ? '✓' : ''}</span></button>`).join('')}</div>`;
  }
  function renderTrip() {
    const icons = { once: '🌍', weekend: '⚡', boys: '🍻', chill: '🌅', camp: '🏄' };
    return `<h2>${t.tripTitle}</h2><p class="lead">${t.tripLead}</p>
      <div class="cards">${Object.keys(t.trips).map(k => `<button class="opt ${state.tripType === k ? 'on' : ''}" data-trip="${k}"><span class="emo">${icons[k]}</span><span><b>${t.trips[k]}</b><small>${t.tripHints[k]}</small></span></button>`).join('')}</div>
      <label class="field">${t.origin}<select id="origin">${ORIGINS.map(o => `<option value="${o.id}" ${o.id === state.origin ? 'selected' : ''}>${o.name}</option>`).join('')}</select></label>`;
  }
  function tierIdx(b) { return b < 800 ? 0 : b < 1600 ? 1 : b < 3000 ? 2 : 3; }
  function renderBudget() {
    return `<h2>${t.budgetTitle}</h2><p class="lead">${t.budgetLead}</p>
      <div class="budget">
        <div class="budget-val"><span id="bVal">€${state.budget.toLocaleString()}</span><small>${t.perPerson} · ${t.days(P.tripDays(state))}</small></div>
        <input type="range" id="budget" min="300" max="6000" step="50" value="${state.budget}" aria-label="Budget">
        <div class="tiers">${t.tiers.map((x, i) => `<button class="tier ${tierIdx(state.budget) === i ? 'on' : ''}" data-tier="${[500, 1200, 2200, 4000][i]}">${x}</button>`).join('')}</div>
      </div>
      <p class="disclaimer">${t.approx} · ${t.disclaimer}</p>`;
  }
  function allWaves() {
    const out = [];
    DESTS.forEach(d => d.waves.forEach(w => out.push({ ...w, dest: d })));
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  function renderWaves() {
    return `<h2>${t.wavesTitle}</h2><p class="lead">${t.wavesLead}</p>
      <input class="search" id="waveQ" type="search" placeholder="${t.wavesSearch}" value="${esc(state.waveQuery)}" autocomplete="off">
      <div id="waveSel"></div>
      <div class="chips wave-list" id="waveList"></div>`;
  }
  function renderWaveLists() {
    const q = state.waveQuery.trim().toLowerCase();
    const list = allWaves().filter(w => !q || w.name.toLowerCase().includes(q) || [w.dest.name, w.dest.nameEs || '', w.dest.country, cname(w.dest)].some(s => s.toLowerCase().includes(q)));
    $('#waveSel').innerHTML = state.waves.length ? `<div class="sel-head"><span>${t.wavesSelected} (${state.waves.length})</span><button class="link" id="waveClear">${t.clear}</button></div>
      <div class="chips">${state.waves.map(w => `<button class="chip on" data-wave="${esc(w)}">${esc(w)} ×</button>`).join('')}</div>` : '';
    $('#waveList').innerHTML = list.length ? list.map(w => `<button class="chip ${state.waves.includes(w.name) ? 'on' : ''}" data-wave="${esc(w.name)}" title="${esc(dname(w.dest))}">${esc(w.name)} <em>${esc(cname(w.dest))} · ${t.levelShort[w.level - 1]}</em></button>`).join('') : `<p class="muted">${t.wavesNone}</p>`;
    document.querySelectorAll('[data-wave]').forEach(b => b.onclick = () => {
      const n = b.dataset.wave; const i = state.waves.indexOf(n);
      i >= 0 ? state.waves.splice(i, 1) : state.waves.push(n);
      renderWaveLists(); update();
      if (i < 0) { const d = DESTS.find(x => x.waves.some(w => w.name === n)); if (d) focusDest(d.id, 5); }
    });
    const c = $('#waveClear'); if (c) c.onclick = () => { state.waves = []; renderWaveLists(); update(); };
  }
  function renderResults() {
    const top = topMatches();
    if (!top.length) return `<h2>${t.resultsTitle}</h2><p class="lead">${t.noResults}</p>`;
    const L = state.level;
    const fcUsed = top.some(r => r.e.forecast);
    return `<div class="res-top-bar"><h2>${t.resultsTitle}</h2><button type="button" class="btn primary small-fs-btn" id="reopenFsBtn">${esc(t.fsFullscreen || 'Full-screen matches')}</button></div><p class="lead">${t.resultsLead}</p>
      ${fcUsed ? `<p class="fc-rank-note">${t.fcRankNote}</p>` : ''}
      <ol class="results">${top.map((r, i) => {
        const d = r.d, e = r.e;
        const lf = P.levelFit(d, L); const fit = lf ? `${lvlRange(d)} · ${{ heavy: t.rsTooHeavy, stretch: t.rsStretch, mellow: t.rsMellow, ok: t.rsLevel }[lf]}` : lvlRange(d);
        return `<li class="res" data-res="${d.id}" style="animation-delay:${i * 70}ms">
          <div class="res-head"><span class="rk">${i + 1}</span><div><h3>${esc(dname(d))}</h3><span class="muted">${esc(cname(d))}</span></div><span class="pill r${e.rating}">${t.seasonLabel[e.rating]}</span></div>
          <div class="tt-sub">${t.why}</div>
          <ul class="why">${e.reasons.slice(0, 4).map(c => `<li>${esc(reasonText(c))}</li>`).join('')}</ul>
          <div class="facts">
            <div><span>${t.bestMonths}</span><b>${e.bestMonths.map(m => t.months[m]).join(', ') || '—'}</b></div>
            <div><span>${t.levelFit}</span><b>${fit}</b></div>
            <div><span>${t.budgetBand}</span><b>${costText(e.cost)}</b></div>
            <div><span>${t.flight}</span><b>${hoursText(e.cost)}</b></div>
          </div>
          ${r.siblings && r.siblings.length ? `<p class="also">${t.alsoRegion(r.siblings.map(s => `<button class="link" data-sib="${s.id}">${esc(dname(s))}</button>`).join(', '))}</p>` : ''}
          ${forecastStrip(d.id, true)}
          <div class="res-actions"><button class="btn primary" data-plan="${d.id}">${t.planAI}</button><button class="btn ghost" data-guide>${t.talkGuide}</button></div>
        </li>`;
      }).join('')}</ol>`;
  }

  const matchesFs = $('#matchesFs');
  const MATCH_MEDIA = window.TASF_MATCH_MEDIA || (() => ({ type: 'image', src: '../assets/img/matches/sunset-bay.jpg', credit: { en: '', es: '' } }));

  function renderFullscreenMatches() {
    if (!matchesFs) return;
    const show = state.step === 4 && state.fsOpen;
    matchesFs.hidden = !show;
    document.body.classList.toggle('fs-matches-open', show);
    if (!show) return;
    const top = topMatches();
    if (!top.length) { matchesFs.hidden = true; return; }
    const idx = Math.max(0, Math.min(top.length - 1, state.fsIndex));
    state.fsIndex = idx;
    const L = state.level;

    const slides = top.map((r, i) => {
      const d = r.d, e = r.e;
      const media = MATCH_MEDIA(d);
      const wt = waterTempInfo(d.id);
      const wg = (t.waterGear && t.waterGear[wt.key]) || { label: '', gear: '' };
      const credit = (media.credit && (media.credit[state.lang] || media.credit.en)) || '';
      const bg = media.type === 'video'
        ? `<video class="fs-bg-media" autoplay muted loop playsinline webkit-playsinline poster="${esc(media.poster)}"><source src="${esc(media.src)}" type="video/mp4" /></video>`
        : `<img class="fs-bg-media" src="${esc(media.src)}" alt="${esc(dname(d))}" />`;
      const lf = P.levelFit(d, L);
      const fit = lf ? `${lvlRange(d)} · ${{ heavy: t.rsTooHeavy, stretch: t.rsStretch, mellow: t.rsMellow, ok: t.rsLevel }[lf]}` : lvlRange(d);
      return `<article class="fs-slide" data-fs-idx="${i}">
        ${bg}
        <div class="fs-scrim" aria-hidden="true"></div>
        <div class="fs-content">
          <div class="fs-badges">
            <span class="fs-rank-pill">#${i + 1} · ${esc(t.fsMatchOf ? t.fsMatchOf(i + 1, top.length) : `#${i + 1}`)}</span>
            <span class="pill r${e.rating}">${t.seasonLabel[e.rating]}</span>
          </div>
          <h2 class="fs-title">${esc(dname(d))}</h2>
          <p class="fs-country">${esc(cname(d))}</p>
          <ul class="fs-reasons">${e.reasons.slice(0, 3).map(c => `<li>${esc(reasonText(c))}</li>`).join('')}</ul>
          <div class="fs-meta-grid">
            <div class="fs-meta-box"><span>${t.bestMonths}</span><b>${e.bestMonths.map(m => t.months[m]).join(', ') || '—'}</b></div>
            <div class="fs-meta-box"><span>${t.budgetBand}</span><b>${costText(e.cost)}</b></div>
            <div class="fs-meta-box"><span>${t.flight}</span><b>${hoursText(e.cost)}</b></div>
            <div class="fs-meta-box fs-meta-wt"><span class="fs-wt-ico">${waterGearSvg(wt.key)}</span><div><span>${wt.tempC}°C · ${esc(wg.label)}</span><b>${esc(wg.gear)}</b></div></div>
          </div>
          <div class="fs-fc-wrap">${forecastStrip(d.id, true)}</div>
          <div class="fs-actions">
            <button type="button" class="btn primary fs-cta" data-fs-plan="${d.id}">${t.planAI}</button>
            <button type="button" class="btn fs-ghost" data-fs-spot="${d.id}">${esc(t.fsOpenSpot || 'Spot details')}</button>
            <button type="button" class="btn fs-ghost" data-fs-guide>${t.talkGuide}</button>
          </div>
          ${credit ? `<div class="fs-credit">${esc(credit)}</div>` : ''}
        </div>
      </article>`;
    }).join('');

    matchesFs.innerHTML = `
      <div class="fs-topbar">
        <div class="fs-topbar-left">
          <button type="button" class="fs-nav-btn" id="fsEditBtn">${esc(t.fsBack || '← Edit filters')}</button>
          <button type="button" class="fs-nav-btn" id="fsMapBtn">${esc(t.fsMapView || 'Map view')}</button>
        </div>
        <div class="fs-pills" role="tablist">${top.map((r, i) => `<button type="button" class="fs-pill${i === idx ? ' on' : ''}" data-fs-go="${i}"><b>#${i + 1}</b> <span>${esc(dname(r.d).split('(')[0].trim())}</span></button>`).join('')}</div>
        <div class="fs-arrows">
          <button type="button" class="fs-arrow" id="fsPrev" aria-label="Previous" ${idx === 0 ? 'disabled' : ''}>←</button>
          <button type="button" class="fs-arrow" id="fsNext" aria-label="Next" ${idx === top.length - 1 ? 'disabled' : ''}>→</button>
        </div>
      </div>
      <div class="fs-track" id="fsTrack">${slides}</div>`;

    const track = $('#fsTrack');
    const scrollToIdx = (n, smooth = true) => {
      state.fsIndex = Math.max(0, Math.min(top.length - 1, n));
      const slide = track.children[state.fsIndex];
      if (slide) slide.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant', inline: 'start', block: 'nearest' });
      matchesFs.querySelectorAll('.fs-pill').forEach((p, i) => p.classList.toggle('on', i === state.fsIndex));
      const pr = $('#fsPrev'), nx = $('#fsNext');
      if (pr) pr.disabled = state.fsIndex === 0;
      if (nx) nx.disabled = state.fsIndex === top.length - 1;
    };
    scrollToIdx(idx, false);

    $('#fsEditBtn').onclick = () => { state.fsOpen = false; go(3); };
    $('#fsMapBtn').onclick = () => { state.fsOpen = false; renderFullscreenMatches(); setTimeout(() => fitResults(true), 80); };
    $('#fsPrev').onclick = () => scrollToIdx(state.fsIndex - 1);
    $('#fsNext').onclick = () => scrollToIdx(state.fsIndex + 1);
    matchesFs.querySelectorAll('[data-fs-go]').forEach(b => b.onclick = () => scrollToIdx(+b.dataset.fsGo));
    matchesFs.querySelectorAll('[data-fs-plan]').forEach(b => b.onclick = () => openPlan(b.dataset.fsPlan));
    matchesFs.querySelectorAll('[data-fs-spot]').forEach(b => b.onclick = () => {
      state.fsOpen = false; renderFullscreenMatches(); selectDest(b.dataset.fsSpot, { pan: 'focus', z: 6 });
    });
    matchesFs.querySelectorAll('[data-fs-guide]').forEach(b => b.onclick = () => toast(t.guideToast));
    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (i !== state.fsIndex && i >= 0 && i < top.length) {
        state.fsIndex = i;
        matchesFs.querySelectorAll('.fs-pill').forEach((p, k) => p.classList.toggle('on', k === i));
        $('#fsPrev').disabled = i === 0;
        $('#fsNext').disabled = i === top.length - 1;
      }
    }, { passive: true });
  }

  function bindStep() {
    const cfd = $('#clearFocusDest'); if (cfd) cfd.onclick = () => closeCard();
    bindVideoToggles(body);
    body.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.dateMode = b.dataset.mode; renderAll(); });
    const ds = $('#dStart'), de = $('#dEnd');
    if (ds) ds.onchange = () => { state.start = ds.value; if (state.end < state.start) state.end = state.start; renderAll(); };
    if (de) de.onchange = () => { state.end = de.value; renderAll(); };
    const any = body.querySelector('[data-any]');
    if (any) any.onclick = () => { state.anyTime = true; state.months = []; renderAll(); };
    body.querySelectorAll('[data-month]').forEach(b => b.onclick = () => {
      const m = +b.dataset.month; state.anyTime = false;
      const i = state.months.indexOf(m); i >= 0 ? state.months.splice(i, 1) : state.months.push(m);
      if (!state.months.length) state.anyTime = true;
      renderAll();
    });
    body.querySelectorAll('[data-dur]').forEach(b => b.onclick = () => { state.duration = +b.dataset.dur; state.durationTouched = true; renderAll(); });
    body.querySelectorAll('[data-level]').forEach(b => b.onclick = () => { state.level = +b.dataset.level; renderAll(); });
    body.querySelectorAll('[data-trip]').forEach(b => b.onclick = () => {
      state.tripType = b.dataset.trip;
      if (!state.durationTouched && state.dateMode === 'flexible') state.duration = { once: 14, weekend: 3, boys: 7, chill: 10, camp: 7 }[state.tripType];
      renderAll();
    });
    const o = $('#origin'); if (o) o.onchange = () => { state.origin = o.value; update(); };
    const br = $('#budget');
    if (br) br.oninput = () => {
      state.budget = +br.value; $('#bVal').textContent = `€${state.budget.toLocaleString()}`;
      body.querySelectorAll('.tier').forEach((x, i) => x.classList.toggle('on', i === tierIdx(state.budget)));
      update();
    };
    body.querySelectorAll('[data-tier]').forEach(b => b.onclick = () => { state.budget = +b.dataset.tier; renderAll(); });
    const rfs = $('#reopenFsBtn'); if (rfs) rfs.onclick = () => { state.fsOpen = true; renderFullscreenMatches(); };
    body.querySelectorAll('[data-res]').forEach(li => li.onclick = e => { if (e.target.closest('button, a')) return; selectDest(li.dataset.res, { pan: 'focus', z: 7 }); if (window.innerWidth <= 900) window.scrollTo({ top: 0, behavior: 'smooth' }); });
    body.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => openPlan(b.dataset.plan));
    body.querySelectorAll('[data-sib]').forEach(b => b.onclick = e => { e.stopPropagation(); selectDest(b.dataset.sib, { pan: 'focus', z: 8 }); if (window.innerWidth <= 900) window.scrollTo({ top: 0, behavior: 'smooth' }); });
    body.querySelectorAll('[data-guide]').forEach(b => b.onclick = () => toast(t.guideToast));
  }

  $('#nextBtn').onclick = () => {
    if (state.step === 4) {
      Object.assign(state, { step: 0, maxStep: 0, level: null, tripType: null, budgetSet: false, waves: [], waveQuery: '', selected: null, dateMode: 'flexible', anyTime: true, months: [], duration: 7, durationTouched: false });
      card.hidden = true; mapWrap.classList.remove('card-open'); resetView(true); renderAll(); return;
    }
    go(state.step + 1);
  };
  $('#backBtn').onclick = () => go(state.step - 1);

  /* ---------------- AI PLAN (stub) ---------------- */
  const modal = $('#modal');
  function openPlan(id) {
    const d = DESTS.find(x => x.id === id), ev = evals.get(id);
    const content = $('#modalContent');
    content.innerHTML = `<div class="thinking"><span></span><span></span><span></span></div>`;
    modal.hidden = false;
    // LLM PLUG-IN POINT → see planner.js generateItinerary() and README.
    setTimeout(() => {
      const it = P.generateItinerary(d, ev, state, state.lang, t);
      content.innerHTML = `<div class="demo-flag">${t.itinDemo}</div>
        <h2 id="modalTitle">${esc(it.title)}</h2>
        <div class="tt-sub">${t.itinSummary}</div>
        <ul class="sum">${it.summary.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        <ol class="days">${it.days.map(day => `<li><b>${esc(day.title)}</b><ul>${day.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></li>`).join('')}</ol>
        <section class="tv" id="tvBox" aria-label="${esc(t.tvTitle)}"></section>
        <div class="tt-sub">${t.itinNext}</div>
        <ul class="sum">${t.itinNextList.map(s => `<li>${s}</li>`).join('')}</ul>
        <div class="res-actions"><button class="btn primary" data-guide>${t.requestQuote}</button></div>`;
      content.querySelector('[data-guide]').onclick = () => toast(t.guideToast);
      plan = { id, travellers: TV.defaultTravellers(state.tripType), maxNight: null, live: null, liveKey: '' };
      renderTravel();
    }, 900);
  }

  /* ---------------- FLIGHTS & STAYS (inside the plan modal) ----------------
   * No live prices: prefilled searches on Google Flights / Skyscanner / Kayak and Booking.com / Airbnb,
   * a transparent stay budget (editable), and lodging categories. See travel.js for the link formats
   * and the LIVE OFFERS PLUG-IN POINT (window.TASF_CONFIG.offersEndpoint → server/offers-proxy.example.mjs). */
  const TV = window.TASF_TRAVEL;
  let plan = null;
  const fmtDate = s => new Date(s + 'T12:00:00').toLocaleDateString(t.locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const extA = (href, label, cls = 'btn ghost sm') => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  function renderTravel() {
    const box = $('#tvBox'); if (!box || !plan) return;
    const d = DESTS.find(x => x.id === plan.id), ev = evals.get(plan.id), o = originObj();
    const win = TV.tripWindow(d, ev, state);
    const sb = TV.stayBudget(d, state, o, win, plan.travellers);
    const maxNight = plan.maxNight != null ? plan.maxNight : (sb.ok ? sb.groupNight : 0);
    const dest = d.airports[0], same = d.airports.includes(o.iata) || d.airports.includes(o.id);
    const fl = TV.flightLinks(o, dest, win, plan.travellers, state.lang);
    const st = TV.stayLinks(d, win, plan.travellers, maxNight, state.lang);
    const types = TV.lodgingTypes(d, state, sb);
    const dates = win.mode === 'fixed' ? t.tvDatesFixed(fmtDate(win.start), fmtDate(win.end), win.nights) : t.tvDatesSuggested(fmtDate(win.start), fmtDate(win.end), win.nights, t.monthsLong[win.month]);
    const stops = TV.stopsCode(sb.km);
    const alt = d.airports.slice(1);
    const altLinks = alt.map(a => { const l = TV.flightLinks(o, a, win, plan.travellers, state.lang); return `<a href="${esc(l.google)}" target="_blank" rel="noopener noreferrer">${a}</a>`; }).join(', ');
    box.innerHTML = `<h3 class="tv-h">${t.tvTitle}</h3>
      <div class="demo-flag tv-flag" role="note">${t.tvNotLive}</div>
      <div class="tv-ctrl">
        <label>${t.tvFrom}<select id="tvOrigin">${ORIGINS.map(x => `<option value="${x.id}" ${x.id === state.origin ? 'selected' : ''}>${esc(x.name)} (${x.iata})</option>`).join('')}</select></label>
        <label>${t.tvTravellers}<input type="number" id="tvPax" min="1" max="12" step="1" value="${plan.travellers}" inputmode="numeric"></label>
      </div>
      <p class="tv-dates">${esc(dates)}</p>
      <div class="tv-block">
        <div class="tt-sub">✈ ${t.tvFlights}</div>
        <div class="kv"><span>${t.tvAirport}</span><b>${esc(t.tvRoute(o.iata, dest))}</b></div>
        ${alt.length ? `<div class="kv"><span>${t.tvAirportAlt}</span><b class="kv-small">${altLinks}</b></div>` : ''}
        <p class="tv-note">${same ? t.tvSameAirport : stops === 'none' ? t.tvNoFlight : esc(t.tvFlightEst(Math.max(1, Math.round(sb.km / 800 + (sb.km > 3500 ? 2.5 : 0.7))), t.tvStops[stops]))}</p>
        ${same ? '' : `<div class="tv-links"><span>${t.tvSearchOn}</span>${extA(fl.google, 'Google Flights ↗')}${extA(fl.skyscanner, 'Skyscanner ↗')}${extA(fl.kayak, 'Kayak ↗')}</div>`}
      </div>
      <div class="tv-block">
        <div class="tt-sub">⌂ ${t.tvStays}</div>
        <div class="kv"><span>${t.tvArea}</span><b>${esc(d.stay)}</b></div>
        <details class="tv-how"${sb.ok ? '' : ' open'}><summary>${t.tvBudgetHow}</summary>
          <ul class="sum">${t.tvBudgetLines(sb).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          ${sb.ok ? '' : `<p class="tv-note warn">${t.tvBudgetLow}</p>`}
        </details>
        <label class="tv-max">${t.tvMaxNight}<input type="number" id="tvMax" min="0" step="5" value="${maxNight || ''}" inputmode="numeric"></label>
        ${sb.ok ? `<p class="tv-note">${esc(t.tvMaxHint(sb.groupNight))}</p>` : ''}
        <div class="tv-links"><span>${t.tvSearchOn}</span>${extA(st.booking, 'Booking.com ↗')}${extA(st.airbnb, 'Airbnb ↗')}</div>
        <div class="tt-sub">${t.tvTypes}</div>
        <ul class="tv-types">${types.map(k => `<li>${esc(t.tvType[k])}</li>`).join('')}</ul>
        <div class="tv-links small">${types.includes('camp') ? extA(st.camps, t.tvFindCamps, 'link') : ''}${types.includes('hostel') ? extA(st.hostels, t.tvFindHostels, 'link') : ''}${types.includes('charter') ? extA(st.charter, t.tvFindCharter, 'link') : ''}</div>
        <p class="tv-note">${t.tvTypesNote}</p>
      </div>
      <div id="tvLive"></div>`;
    $('#tvOrigin').onchange = e => { state.origin = e.target.value; plan.maxNight = null; update(); renderTravel(); };
    $('#tvPax').onchange = e => { plan.travellers = Math.max(1, Math.min(12, Math.round(+e.target.value) || 1)); plan.maxNight = null; renderTravel(); };
    $('#tvMax').onchange = e => { const v = Math.round(+e.target.value); plan.maxNight = v > 0 ? v : 0; renderTravel(); };
    // LIVE OFFERS PLUG-IN POINT: only runs when window.TASF_CONFIG.offersEndpoint is set (not in this prototype).
    if (CFG.offersEndpoint) {
      const req = TV.liveRequest(d, o, win, plan.travellers, maxNight), key = JSON.stringify(req);
      if (plan.liveKey === key && plan.live) return renderLive(plan.live);
      plan.liveKey = key; $('#tvLive').innerHTML = `<div class="thinking"><span></span><span></span><span></span></div>`;
      TV.fetchLiveOffers(req, CFG).then(j => { if (plan && plan.liveKey === key) { plan.live = j; renderLive(j); } })
        .catch(() => { if (plan && plan.liveKey === key) $('#tvLive').innerHTML = `<p class="tv-note warn">${t.tvLiveErr}</p>`; });
    }
  }
  /** Renders ONLY what the live endpoint returned (names, flight numbers, prices come from the API). */
  function renderLive(j) {
    const n = $('#tvLive'); if (!n || !j) return;
    const eur = v => v == null ? '—' : `€${Math.round(+v).toLocaleString()}`;
    const leg = l => l ? `${esc(l.depart || '')} → ${esc(l.arrive || '')} · ${t.tvStopsN(+l.stops || 0)}` : '';
    n.innerHTML = `<div class="tv-block live"><div class="tt-sub">${esc(t.tvLive(j.source, fmtUpdated(j.fetchedAt)))}</div>
      ${(j.flights || []).length ? `<b>${t.tvLiveFlights}</b><ul class="tv-offers">${j.flights.slice(0, 5).map(f => `<li><span>${esc((f.carriers || []).join(', '))} ${esc((f.flightNumbers || []).join(' / '))}<small>${leg(f.outbound)}${f.inbound ? '<br>' + leg(f.inbound) : ''}</small></span><b>${eur(f.totalPrice)} <small>${t.tvTotal}</small></b>${f.url ? extA(f.url, '↗', 'link') : ''}</li>`).join('')}</ul>` : ''}
      ${(j.stays || []).length ? `<b>${t.tvLiveStays}</b><ul class="tv-offers">${j.stays.slice(0, 5).map(h => `<li><span>${esc(h.name || '')}${h.rating ? ` <small>★ ${esc(h.rating)}</small>` : ''}</span><b>${eur(h.pricePerNight)} <small>${t.tvPerNight}</small></b>${h.url ? extA(h.url, '↗', 'link') : ''}</li>`).join('')}</ul>` : ''}
    </div>`;
  }
  const closeModal = () => { modal.hidden = true; plan = null; };
  $('#modalClose').onclick = closeModal;
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeCard(); } });

  function toast(msg) {
    let n = $('.toast'); if (!n) { n = document.createElement('div'); n.className = 'toast'; document.body.appendChild(n); }
    n.textContent = msg; n.classList.add('show'); clearTimeout(n._t); n._t = setTimeout(() => n.classList.remove('show'), 4200);
  }

  /* ---------------- I18N ---------------- */
  function setLang(l) {
    state.lang = l; t = I18N[l]; localStorage.setItem('tasf-lang', l);
    document.documentElement.lang = l;
    document.querySelectorAll('[data-i18n]').forEach(n => { const v = t[n.dataset.i18n]; if (typeof v === 'string') n.textContent = v; });
    document.querySelectorAll('.lang button').forEach(b => b.classList.toggle('active', b.dataset.lang === l));
    buildCountryLabels();
    setLegend(!legend.classList.contains('collapsed'));
    renderAll();
    if (plan && !modal.hidden) openPlan(plan.id);
  }
  document.querySelectorAll('.lang button').forEach(b => b.onclick = () => setLang(b.dataset.lang));

  /* Legend: compact and collapsed by default on small screens so it never hides markers. */
  const legend = $('#legend'), legendToggle = $('#legendToggle');
  const isMobile = () => window.matchMedia('(max-width: 900px)').matches;
  function setLegend(open) {
    legend.classList.toggle('collapsed', !open);
    legendToggle.setAttribute('aria-expanded', String(open));
    legendToggle.querySelector('.lt-label').textContent = open ? t.legendHide : t.legendBtn;
  }
  legendToggle.onclick = () => setLegend(legend.classList.contains('collapsed'));
  $('#legendBody').addEventListener('click', () => { if (isMobile()) setLegend(false); });

  /* ---------------- INIT ---------------- */
  recompute();
  updateSize();
  map.fitBounds(WORLD, { animate: false });
  buildMarkers();
  applyView();
  if (isMobile()) legend.classList.add('collapsed');
  setLang(state.lang);
  // Over http(s): pick up a newer forecast.json (file:// usually blocks fetch → forecast.js is used).
  if (/^https?:$/.test(location.protocol) && window.fetch) {
    fetch((document.documentElement.dataset.root || '') + 'forecast.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(doc => {
      if (validFc(doc) && (!FC || Date.parse(doc.generatedAt) > Date.parse(FC.generatedAt))) { FC = doc; renderAll(); }
    }).catch(() => { /* keep forecast.js data or the unavailable state */ });
  }
  // The map area changes size on window resize and on mobile when the results step starts (shorter map).
  let rz, lastSz = '';
  new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => {
    const sz = mapWrap.clientWidth + 'x' + mapWrap.clientHeight; if (sz === lastSz) return; lastSz = sz;
    map.invalidateSize({ animate: false }); updateSize();
    if (state.step === 4) fitResults(false); else applyView();
  }, 120); }).observe(mapWrap);
  window.TASF_APP = { state, openPlan, plan: () => plan, evals: () => evals, ranking: () => ranking, top: () => topMatches(), go, forecast: () => FC, fcStatus, selectDest, setLang, fitResults, map, view: () => ({ k: map.getZoom(), center: map.getCenter(), W, H }), tiles: () => ({ ok: tileOk, err: tileErr, fallback: !!fallback }), markerPos: () => Object.fromEntries(Object.entries(markers).map(([k, g]) => [k, g.getBoundingClientRect()])) };
})();
