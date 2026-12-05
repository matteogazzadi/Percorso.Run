/* ==========================================================================
   Percorso.run — draw running routes on a map and get their distance.
   Plain JavaScript, no build step. Depends only on Leaflet (global `L`).

   Data model (in memory):
     state.waypoints : [L.LatLng]        points the user placed (draggable)
     state.segments  : [Segment]         one per pair of consecutive waypoints
       Segment = {
         coords:  [[lat, lng], ...]      line geometry from waypoint i to i+1
         snapped: boolean                true if coords come from the router
         pending: boolean                waiting for a routing answer
         ver:     number                 bumped on every change to ignore stale answers
       }
   Everything the user creates is kept in localStorage (see STORAGE keys).
   ========================================================================== */
function main() {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------
  const STORAGE = {
    routes: 'percorso.routes.v1',     // array of saved routes
    settings: 'percorso.settings.v1', // toggles, pace, last map view
    draft: 'percorso.draft.v1',       // route being edited (survives reloads)
    places: 'percorso.places.v1',     // saved places (Home, Work, ...)
  };

  // Free OSRM servers by FOSSGIS, tried in order. The foot profile uses
  // footpaths, trails, tracks and cycleways; the bike profile is a fallback.
  // (Car routing is deliberately not used: it avoids paths and follows one-ways.)
  const ROUTERS = [
    'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
    'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
  ];

  // Map styles (all free, no API key). The default highlights trails and cycleways.
  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const BASE_LAYERS = {
    trails: {
      nameKey: 'mapTrails',
      url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
      options: {
        maxZoom: 20,
        subdomains: 'abc',
        attribution: '<a href="https://www.cyclosm.org">CyclOSM</a> | ' + OSM_ATTR,
      },
    },
    standard: {
      nameKey: 'mapStandard',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: { maxZoom: 19, attribution: OSM_ATTR },
    },
    topo: {
      nameKey: 'mapTopo',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      options: {
        maxZoom: 17,
        subdomains: 'abc',
        attribution: OSM_ATTR + ', SRTM | <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      },
    },
  };
  const ROUTE_TIMEOUT_MS = 10000;
  const SNAP_POINT_MAX_M = 150; // a tapped point jumps onto a path at most this far away
  const HISTORY_LIMIT = 100;
  const LOCATE_RADIUS_M = 1000; // "Locate me" shows about 1 km all around you
  const DEFAULT_VIEW = { lat: 46, lng: 11, zoom: 5 };
  const COLORS = { route: '#6d5dfc', casing: '#ffffff' };

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const t = (key, params) => window.I18N.t(key, params); // translate (see i18n.js)

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      toast(t('storageFull'));
      return false;
    }
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  const round6 = (x) => Math.round(x * 1e6) / 1e6;
  const toPair = (ll) => [round6(ll.lat), round6(ll.lng)];
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const isPair = (p) => Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]) &&
    Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

  /** Great-circle distance in metres between two [lat, lng] pairs (haversine). */
  function haversine(a, b) {
    const R = 6371008.8; // mean Earth radius (m)
    const rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad;
    const dLng = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /** Length in metres of a list of [lat, lng] points. */
  function lineLength(coords) {
    let d = 0;
    for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i]);
    return d;
  }

  // Distance units: kilometres or miles (chosen in the menu).
  const MILE = 1609.344;
  const unitLength = () => (settings.units === 'mi' ? MILE : 1000);
  const unitLabel = () => (settings.units === 'mi' ? 'mi' : 'km');

  /** Metres -> "12.34" in the chosen unit, with the language's decimal separator. */
  const formatDist = (m) => (m / unitLength()).toLocaleString(I18N.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function formatDuration(totalSec) {
    const s = Math.round(totalSec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }

  /** Parses a pace like "5:30", "5", "5.5" into seconds per km (or null). */
  /** Seconds per unit -> "m:ss". */
  function formatPace(sec) {
    const s = Math.round(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function parsePace(text) {
    const t = String(text || '').trim().replace(',', '.');
    let m = t.match(/^(\d{1,2}):([0-5]?\d)$/);
    if (m) return +m[1] * 60 + +m[2];
    m = t.match(/^\d{1,2}(\.\d+)?$/);
    if (m) return parseFloat(t) * 60;
    return null;
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString(I18N.lang, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function downloadFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function slugify(name) {
    return (name || 'route').normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route';
  }

  const escapeXml = (s) => String(s).replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

  let toastTimer = null;
  function toast(msg, ms = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const storedSettings = readJSON(STORAGE.settings, {}) || {};
  const settings = Object.assign(
    {
      snap: true, kmMarkers: true, pace: '6:00', view: null, panelOpen: true, sort: 'new', lang: null,
      baseLayer: 'trails', units: null, theme: 'auto', autoLocate: true,
    },
    storedSettings,
    { v: 2 }
  );
  // Settings saved by the first version: turn on snapping and the trails map once.
  if (!storedSettings.v || storedSettings.v < 2) {
    Object.assign(settings, { snap: true, baseLayer: 'trails' });
  }
  // First visit: miles for US/UK/Liberia/Myanmar browsers, km everywhere else.
  if (settings.units !== 'km' && settings.units !== 'mi') {
    settings.units = /^(en-(us|gb|lr)|my)\b/i.test(navigator.language || '') ? 'mi' : 'km';
  }
  const saveSettings = () => writeJSON(STORAGE.settings, settings);

  const state = {
    waypoints: [],
    segments: [],
    currentId: null,  // id of the saved route being edited (null = new route)
    dirty: false,     // unsaved changes?
  };

  const history = [];  // undo stack of snapshots
  let isDragging = false;
  let pendingCount = 0;
  let idleWaiters = [];

  function makeSegment(a, b) {
    return { coords: [[a.lat, a.lng], [b.lat, b.lng]], snapped: false, pending: false, ver: 0 };
  }

  /** Copy of the editable state, for undo. */
  function snapshot() {
    return {
      waypoints: state.waypoints.map((p) => [p.lat, p.lng]),
      segments: state.segments.map((s) => ({ coords: s.coords.slice(), snapped: s.snapped, pending: s.pending })),
      currentId: state.currentId,
      dirty: state.dirty,
    };
  }

  function pushHistory(snap) {
    history.push(snap || snapshot());
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function restore(snap) {
    state.waypoints = snap.waypoints.map((p) => L.latLng(p[0], p[1]));
    state.segments = snap.segments.map((s) => ({ coords: s.coords.slice(), snapped: s.snapped, pending: false, ver: 0 }));
    state.currentId = snap.currentId;
    state.dirty = snap.dirty;
    // Segments that were still waiting for the router get asked again.
    snap.segments.forEach((s, i) => { if (s.pending) requestRoute(state.segments[i]); });
  }

  function markChanged() {
    state.dirty = true;
    render();
  }

  // ---------------------------------------------------------------------------
  // Map setup
  // ---------------------------------------------------------------------------
  // (The language was already loaded by boot() at the end of this file.)

  const startView = settings.view || DEFAULT_VIEW;
  const map = L.map('map', { zoomControl: false, doubleClickZoom: false })
    .setView([startView.lat, startView.lng], startView.zoom);

  const zoomControl = L.control.zoom({ position: 'topright', zoomInTitle: t('zoomIn'), zoomOutTitle: t('zoomOut') }).addTo(map);

  // Base maps (chosen in the menu, remembered).
  const baseLayers = {};
  Object.keys(BASE_LAYERS).forEach((key) => {
    const def = BASE_LAYERS[key];
    baseLayers[key] = L.tileLayer(def.url, def.options);
  });
  if (!baseLayers[settings.baseLayer]) settings.baseLayer = 'trails';
  baseLayers[settings.baseLayer].addTo(map);

  function setBaseLayer(key) {
    if (!baseLayers[key] || key === settings.baseLayer) return;
    map.removeLayer(baseLayers[settings.baseLayer]);
    baseLayers[key].addTo(map);
    settings.baseLayer = key;
    saveSettings();
  }

  // A white "casing" under the coloured line makes the route readable on any
  // background. The casing is wide, so it is also the tap target for inserting points.
  const casingLine = L.polyline([], { color: COLORS.casing, weight: 10, opacity: 0.85, bubblingMouseEvents: false }).addTo(map);
  const routeLine = L.polyline([], { color: COLORS.route, weight: 5, opacity: 1, interactive: false }).addTo(map);
  const pendingLine = L.polyline([], { color: COLORS.route, weight: 4, opacity: 0.7, dashArray: '6 8', interactive: false }).addTo(map);
  const kmLayer = L.layerGroup().addTo(map);
  const markerLayer = L.layerGroup().addTo(map);
  const placesLayer = L.layerGroup().addTo(map);
  let searchMarker = null;
  let locateLayer = null;
  let locateButton = null;

  // Custom buttons under the zoom control: "locate me" and "fit route".
  const MapButtons = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const bar = L.DomUtil.create('div', 'leaflet-bar');
      const make = (titleKey, svg, onClick) => {
        const a = L.DomUtil.create('a', 'map-btn', bar);
        a.href = '#';
        a.dataset.i18nTitle = titleKey; // translated by I18N.translatePage
        a.title = t(titleKey);
        a.setAttribute('role', 'button');
        a.setAttribute('aria-label', a.title);
        a.innerHTML = svg;
        L.DomEvent.on(a, 'click', (e) => { L.DomEvent.preventDefault(e); onClick(a); });
        return a;
      };
      locateButton = make('locateMe',
        '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
        () => locateMe(false));
      make('zoomToRoute',
        '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
        () => fitRoute(true));
      L.DomEvent.disableClickPropagation(bar);
      return bar;
    },
  });
  new MapButtons().addTo(map);

  // Remember the last map position between visits.
  map.on('moveend', () => {
    const c = map.getCenter();
    settings.view = { lat: round6(c.lat), lng: round6(c.lng), zoom: map.getZoom() };
    saveSettings();
  });

  // Clicking the map adds a point — unless the click only closed a popup.
  let popupIsOpen = false;
  let ignoreNextClick = false;
  map.on('popupopen', () => { popupIsOpen = true; });
  map.on('popupclose', () => { popupIsOpen = false; });
  map.on('preclick', () => { ignoreNextClick = popupIsOpen; });
  // Long-press (phone) or right-click (desktop): save that spot as a place.
  map.on('contextmenu', (e) => {
    showSpotPopup(e.latlng, null, { name: '', address: '' });
  });

  map.on('click', (e) => {
    if (ignoreNextClick) { ignoreNextClick = false; return; }
    addWaypoint(e.latlng);
  });

  // Clicking the route line inserts a new point into that part of the route.
  casingLine.on('click', (e) => {
    L.DomEvent.stop(e);
    if (popupIsOpen) { map.closePopup(); return; }
    const i = nearestSegment(e.latlng);
    if (i >= 0) insertWaypoint(i, e.latlng);
  });

  // ---------------------------------------------------------------------------
  // Editing operations
  // ---------------------------------------------------------------------------
  function addWaypoint(latlng) {
    pushHistory();
    const prev = state.waypoints[state.waypoints.length - 1];
    state.waypoints.push(latlng);
    if (prev) {
      const seg = makeSegment(prev, latlng);
      state.segments.push(seg);
      if (settings.snap) requestRoute(seg);
    }
    markChanged();
  }

  function insertWaypoint(segIndex, latlng) {
    pushHistory();
    const a = state.waypoints[segIndex];
    const b = state.waypoints[segIndex + 1];
    state.waypoints.splice(segIndex + 1, 0, latlng);
    const s1 = makeSegment(a, latlng);
    const s2 = makeSegment(latlng, b);
    state.segments.splice(segIndex, 1, s1, s2);
    if (settings.snap) { requestRoute(s1); requestRoute(s2); }
    markChanged();
  }

  function removeWaypoint(i) {
    pushHistory();
    const n = state.waypoints.length;
    state.waypoints.splice(i, 1);
    if (n === 1) {
      state.segments = [];
    } else if (i === 0) {
      state.segments.shift();
    } else if (i === n - 1) {
      state.segments.pop();
    } else {
      // Join the two neighbours with a new segment.
      const seg = makeSegment(state.waypoints[i - 1], state.waypoints[i]);
      state.segments.splice(i - 1, 2, seg);
      if (settings.snap) requestRoute(seg);
    }
    map.closePopup();
    markChanged();
  }

  function undo() {
    const snap = history.pop();
    if (!snap) return;
    map.closePopup();
    restore(snap);
    render();
  }

  /** Empties the map and starts a new, unsaved route (undoable). */
  function clearRoute() {
    if (!state.waypoints.length && !state.currentId) return;
    pushHistory();
    state.waypoints = [];
    state.segments = [];
    state.currentId = null;
    state.dirty = false;
    $('nameInput').value = '';
    map.closePopup();
    render();
  }

  /** Adds the start point again at the end so the route returns home. */
  function closeLoop() {
    const wps = state.waypoints;
    if (wps.length < 2) return toast(t('needTwoPoints'));
    if (wps[0].equals(wps[wps.length - 1])) return toast(t('alreadyLoop'));
    addWaypoint(L.latLng(wps[0].lat, wps[0].lng));
  }

  /** Runs the route back to the start along the same way. */
  function outAndBack() {
    const n = state.waypoints.length;
    if (n < 2) return toast(t('needTwoPoints'));
    pushHistory();
    for (let i = n - 2; i >= 0; i--) {
      const src = state.segments[i];
      const p = state.waypoints[i];
      state.waypoints.push(L.latLng(p.lat, p.lng));
      if (src.pending) {
        const seg = makeSegment(state.waypoints[state.waypoints.length - 2], state.waypoints[state.waypoints.length - 1]);
        state.segments.push(seg);
        requestRoute(seg);
      } else {
        // Re-use the existing geometry, reversed: no routing request needed.
        state.segments.push({ coords: src.coords.slice().reverse(), snapped: src.snapped, pending: false, ver: 0 });
      }
    }
    markChanged();
  }

  /** Index of the segment closest (on screen) to a latlng. */
  function nearestSegment(latlng) {
    const p = map.latLngToLayerPoint(latlng);
    let best = -1;
    let bestDist = Infinity;
    state.segments.forEach((seg, i) => {
      for (let k = 1; k < seg.coords.length; k++) {
        const a = map.latLngToLayerPoint(seg.coords[k - 1]);
        const b = map.latLngToLayerPoint(seg.coords[k]);
        const d = L.LineUtil.pointToSegmentDistance(p, a, b);
        if (d < bestDist) { bestDist = d; best = i; }
      }
    });
    return best;
  }

  function setStraight(seg, i) {
    const a = state.waypoints[i];
    const b = state.waypoints[i + 1];
    seg.coords = [[a.lat, a.lng], [b.lat, b.lng]];
    seg.snapped = false;
  }

  // ---------------------------------------------------------------------------
  // Snap to roads/paths (OSRM)
  // ---------------------------------------------------------------------------
  let queue = Promise.resolve();
  let routerOrder = ROUTERS.slice();
  let lastRoutingWarning = 0;

  /** Runs routing requests one after another, to be gentle with free servers. */
  function enqueue(task) {
    queue = queue.then(task, task).catch(() => {});
    return queue;
  }

  async function fetchWithTimeout(url, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      return await fetch(url, { signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Asks the routing servers for a walking path from a to b.
   * Returns { line: [[lat, lng]], start: [lat, lng], end: [lat, lng] } where
   * start/end are a and b moved onto the nearest path.
   */
  async function fetchRoute(a, b) {
    if (a.equals(b)) return { line: [[a.lat, a.lng], [b.lat, b.lng]], start: [a.lat, a.lng], end: [b.lat, b.lng] };
    const coords = `${a.lng.toFixed(6)},${a.lat.toFixed(6)};${b.lng.toFixed(6)},${b.lat.toFixed(6)}`;
    for (const base of routerOrder.slice()) {
      try {
        const res = await fetchWithTimeout(`${base}/${coords}?overview=full&geometries=geojson&steps=false`, ROUTE_TIMEOUT_MS);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (data.code !== 'Ok' || !data.routes || !data.routes.length) throw new Error(data.code || 'No route');
        // Prefer the server that answered next time.
        routerOrder = [base].concat(routerOrder.filter((r) => r !== base));
        const line = data.routes[0].geometry.coordinates.map((c) => [c[1], c[0]]);
        if (line.length < 2) throw new Error('Empty route');
        return { line, start: line[0], end: line[line.length - 1] };
      } catch (e) {
        // try the next server
      }
    }
    throw new Error('Routing unavailable');
  }

  /** Replaces a segment's straight line with a snapped one (async). */
  function requestRoute(seg) {
    seg.ver++;
    seg.pending = true;
    const ver = seg.ver;
    pendingCount++;
    updateBusy();

    enqueue(async () => {
      try {
        let i = state.segments.indexOf(seg);
        if (i < 0 || seg.ver !== ver) return; // removed or superseded meanwhile
        const a = state.waypoints[i];
        const b = state.waypoints[i + 1];
        let result;
        try {
          result = await fetchRoute(a, b);
        } catch (err) {
          i = state.segments.indexOf(seg);
          if (i >= 0 && seg.ver === ver) setStraight(seg, i);
          const now = Date.now();
          if (now - lastRoutingWarning > 15000) {
            lastRoutingWarning = now;
            toast(t('snapUnavailable'), 3500);
          }
          return;
        }
        i = state.segments.indexOf(seg);
        if (i < 0 || seg.ver !== ver) return;
        if (!state.waypoints[i].equals(a) || !state.waypoints[i + 1].equals(b)) {
          if (!isDragging) requestRoute(seg); // a point moved meanwhile: ask again
          return;
        }
        seg.coords = attachEnds(i, result);
        seg.snapped = true;
      } finally {
        if (seg.ver === ver) seg.pending = false;
        pendingCount--;
        updateBusy();
        render();
      }
    });
  }

  /**
   * Makes the route sit on the path: a tapped point is moved onto the path when
   * that doesn't break the neighbouring segment (it has no neighbour, or the
   * neighbour is still waiting to be routed). Otherwise a short connector joins
   * the point to the path. Returns the segment geometry.
   */
  function attachEnds(i, result) {
    const coords = result.line.slice();
    const segs = state.segments;
    const canMove = (k, otherSeg, snapped) => !isDragging &&
      (!otherSeg || otherSeg.pending) &&
      haversine([state.waypoints[k].lat, state.waypoints[k].lng], snapped) <= SNAP_POINT_MAX_M;

    // Start point (waypoint i), shared with the previous segment.
    if (canMove(i, segs[i - 1], result.start)) {
      state.waypoints[i] = L.latLng(result.start[0], result.start[1]);
      if (segs[i - 1]) setStraight(segs[i - 1], i - 1);
    } else {
      coords.unshift([state.waypoints[i].lat, state.waypoints[i].lng]);
    }
    // End point (waypoint i + 1), shared with the next segment.
    if (canMove(i + 1, segs[i + 1], result.end)) {
      state.waypoints[i + 1] = L.latLng(result.end[0], result.end[1]);
      if (segs[i + 1]) setStraight(segs[i + 1], i + 1);
    } else {
      coords.push([state.waypoints[i + 1].lat, state.waypoints[i + 1].lng]);
    }
    return coords;
  }

  function updateBusy() {
    $('busy').hidden = pendingCount === 0;
    if (pendingCount === 0) {
      idleWaiters.forEach((resolve) => resolve());
      idleWaiters = [];
    }
  }

  /** Resolves once all routing requests have finished. */
  function routingIdle() {
    return pendingCount === 0 ? Promise.resolve() : new Promise((resolve) => idleWaiters.push(resolve));
  }

  function setSnap(on) {
    settings.snap = on;
    saveSettings();
    $('snapToggle').checked = on;
    if (!state.segments.length) return;
    pushHistory();
    state.segments.forEach((seg, i) => {
      if (on) {
        if (!seg.snapped) requestRoute(seg);
      } else {
        seg.ver++; // cancels answers still on their way
        seg.pending = false;
        setStraight(seg, i);
      }
    });
    markChanged();
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  /** Whole route as one list of [lat, lng] points. */
  function fullPath() {
    const out = [];
    state.segments.forEach((seg) => {
      seg.coords.forEach((c, k) => { if (k > 0 || !out.length) out.push(c); });
    });
    if (!out.length && state.waypoints.length) out.push([state.waypoints[0].lat, state.waypoints[0].lng]);
    return out;
  }

  function totalDistance() {
    return state.segments.reduce((sum, seg) => sum + lineLength(seg.coords), 0);
  }

  function renderLines() {
    const solid = [];
    const dashed = [];
    let run = [];
    state.segments.forEach((seg) => {
      if (seg.pending) {
        if (run.length > 1) solid.push(run);
        run = [];
        dashed.push(seg.coords);
      } else {
        run = run.length ? run.concat(seg.coords.slice(1)) : seg.coords.slice();
      }
    });
    if (run.length > 1) solid.push(run);
    routeLine.setLatLngs(solid);
    pendingLine.setLatLngs(dashed);
    casingLine.setLatLngs(solid.concat(dashed));
  }

  function waypointIcon(i, n) {
    // Big transparent box = comfortable touch target; the dot is drawn in CSS.
    if (i === 0) return L.divIcon({ className: 'wp wp-start', iconSize: [34, 34] });
    if (i === n - 1) return L.divIcon({ className: 'wp wp-end', iconSize: [34, 34] });
    return L.divIcon({ className: 'wp wp-mid', iconSize: [30, 30] });
  }

  function renderMarkers() {
    markerLayer.clearLayers();
    const n = state.waypoints.length;
    state.waypoints.forEach((ll, i) => {
      const marker = L.marker(ll, {
        icon: waypointIcon(i, n),
        draggable: true,
        autoPan: true,
        keyboard: false,
        bubblingMouseEvents: false,
        zIndexOffset: i === 0 ? 1000 : (i === n - 1 ? 500 : 0),
        title: i === 0 ? t('start') : (i === n - 1 ? t('finish') : t('point', { n: i + 1 })),
      });
      attachDrag(marker, i);
      marker.on('click', () => {
        const box = document.createElement('div');
        const btn = document.createElement('button');
        btn.className = 'popup-btn danger';
        btn.type = 'button';
        btn.textContent = t('removePoint');
        btn.addEventListener('click', () => removeWaypoint(i));
        box.appendChild(btn);
        L.popup({ offset: [0, -8], closeButton: false }).setLatLng(ll).setContent(box).openOn(map);
      });
      markerLayer.addLayer(marker);
    });
  }

  /** Dragging a point updates neighbouring segments live, then re-snaps them. */
  function attachDrag(marker, i) {
    let before = null;
    const neighbours = () => [i - 1, i].filter((k) => k >= 0 && k < state.segments.length);

    marker.on('dragstart', () => {
      isDragging = true;
      before = snapshot();
      map.closePopup();
    });
    marker.on('drag', () => {
      state.waypoints[i] = marker.getLatLng();
      neighbours().forEach((k) => {
        const seg = state.segments[k];
        seg.ver++;            // ignore answers for the old position
        seg.pending = settings.snap;
        setStraight(seg, k);
      });
      renderLines();
      renderStats();
    });
    marker.on('dragend', () => {
      isDragging = false;
      pushHistory(before);
      state.waypoints[i] = marker.getLatLng();
      neighbours().forEach((k) => {
        const seg = state.segments[k];
        setStraight(seg, k);
        if (settings.snap) requestRoute(seg); else seg.pending = false;
      });
      markChanged();
    });
  }

  function renderKmMarkers() {
    kmLayer.clearLayers();
    if (!settings.kmMarkers) return;
    const path = fullPath();
    const total = totalDistance();
    const unit = unitLength();
    if (total < unit) return;
    // One label per km (or mile); fewer labels on very long routes.
    const units = total / unit;
    const step = (units > 200 ? 10 : units > 60 ? 5 : 1) * unit;
    let next = step;
    let walked = 0;
    for (let k = 1; k < path.length && next < total; k++) {
      const a = path[k - 1];
      const b = path[k];
      const d = haversine(a, b);
      while (d > 0 && walked + d >= next && next < total) {
        const t = (next - walked) / d;
        const pos = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const label = String(Math.round(next / unit));
        const w = 14 + label.length * 7;
        kmLayer.addLayer(L.marker(pos, {
          icon: L.divIcon({ className: 'km-marker', html: label, iconSize: [w, 20] }),
          interactive: false,
          keyboard: false,
          zIndexOffset: -1000, // keep route points on top
        }));
        next += step;
      }
      walked += d;
    }
  }

  function renderStats() {
    const meters = totalDistance();
    $('distance').textContent = formatDist(meters);
    $('distUnit').textContent = unitLabel();
    const pace = parsePace(settings.pace);
    $('paceInput').setAttribute('aria-invalid', settings.pace && pace === null ? 'true' : 'false');
    $('duration').textContent = pace && meters > 0 ? formatDuration((meters / unitLength()) * pace) : '–';
    $('timeLabel').textContent = pace ? t('estTimeAt', { pace: `${formatPace(pace)}/${unitLabel()}` }) : t('estTime');
  }

  function renderControls() {
    const n = state.waypoints.length;
    $('undoBtn').disabled = history.length === 0;
    $('clearBtn').disabled = n === 0 && !state.currentId;
    $('loopBtn').disabled = n < 2;
    $('outBackBtn').disabled = n < 2;
    $('exportGpxBtn').disabled = n < 2;
    $('shareRouteBtn').disabled = n < 2;
    $('shareBtn').disabled = n < 2;
    $('hint').hidden = n >= 3;

    const current = state.currentId && loadRoutes().find((r) => r.id === state.currentId);
    if (current) {
      $('editingInfo').hidden = false;
      $('editingInfo').textContent = t('editing', { name: current.name }) + ' · ' + (state.dirty ? t('unsavedChanges') : t('saved'));
      $('saveBtn').textContent = t('update');
      $('saveAsNewBtn').hidden = false;
    } else {
      if (state.currentId) state.currentId = null; // route was deleted
      $('editingInfo').hidden = true;
      $('saveBtn').textContent = t('save');
      $('saveAsNewBtn').hidden = true;
    }
  }

  /** Redraws everything that depends on the route, and stores the draft. */
  function render() {
    renderLines();
    if (!isDragging) renderMarkers();
    renderKmMarkers();
    renderStats();
    renderControls();
    saveDraft();
  }

  function fitRoute(animate) {
    const path = fullPath();
    if (!path.length) return toast(t('drawFirst'));
    if (isMobile()) setPanelOpen(false);
    if (path.length === 1) return map.setView(path[0], Math.max(map.getZoom(), 15), { animate });
    fitBoundsClear(L.latLngBounds(path), { maxZoom: 17, animate });
  }

  /** fitBounds that keeps the area clear of the floating panel on desktop. */
  function fitBoundsClear(bounds, options, pad = 40) {
    const left = isMobile() ? pad : $('panel').offsetWidth + pad;
    map.fitBounds(bounds, Object.assign({ paddingTopLeft: [left, pad], paddingBottomRight: [pad + 20, pad] }, options));
  }

  // ---------------------------------------------------------------------------
  // Route (de)serialisation, draft and saved routes
  // ---------------------------------------------------------------------------
  function serializeRoute() {
    return {
      waypoints: state.waypoints.map(toPair),
      segments: state.segments.map((s) => s.coords.map((c) => [round6(c[0]), round6(c[1])])),
    };
  }

  /** Puts stored route data into the editor. Returns false if the data is unusable. */
  function applyRoute(data) {
    if (!data || !Array.isArray(data.waypoints) || !data.waypoints.every(isPair)) return false;
    state.waypoints = data.waypoints.map((p) => L.latLng(p[0], p[1]));
    const segs = Array.isArray(data.segments) ? data.segments : [];
    state.segments = [];
    for (let i = 0; i < state.waypoints.length - 1; i++) {
      const c = segs[i];
      if (Array.isArray(c) && c.length >= 2 && c.every(isPair)) {
        state.segments.push({ coords: c.map((p) => [p[0], p[1]]), snapped: c.length > 2, pending: false, ver: 0 });
      } else {
        state.segments.push(makeSegment(state.waypoints[i], state.waypoints[i + 1]));
      }
    }
    return true;
  }

  function saveDraft() {
    writeJSON(STORAGE.draft, Object.assign(serializeRoute(), {
      currentId: state.currentId,
      name: $('nameInput').value,
      dirty: state.dirty,
    }));
  }

  function loadRoutes() {
    const routes = readJSON(STORAGE.routes, []);
    return Array.isArray(routes) ? routes : [];
  }

  function storeRoutes(routes) {
    return writeJSON(STORAGE.routes, routes);
  }

  function defaultName() {
    return t('defaultName', { date: formatDate(Date.now()) });
  }

  async function saveRoute(asNew) {
    if (state.waypoints.length < 2) return toast(t('needTwoToSave'));
    if (pendingCount > 0) {
      toast(t('finishingSnap'));
      await routingIdle();
    }
    const routes = loadRoutes();
    const nameInput = $('nameInput');
    const name = nameInput.value.trim() || defaultName();
    nameInput.value = name;
    const now = Date.now();
    const data = Object.assign(serializeRoute(), { distance: Math.round(totalDistance()), updatedAt: now });
    const existing = !asNew && state.currentId ? routes.find((r) => r.id === state.currentId) : null;

    if (existing) {
      Object.assign(existing, data, { name });
    } else {
      const route = Object.assign({ id: uid(), name, createdAt: now }, data);
      routes.push(route);
      state.currentId = route.id;
    }
    if (!storeRoutes(routes)) return;
    state.dirty = false;
    render();
    renderList();
    toast(existing ? t('updatedRoute', { name }) : t('savedRoute', { name }));
  }

  function confirmDiscard() {
    return !state.dirty || state.waypoints.length === 0 ||
      confirm(t('discardConfirm'));
  }

  function loadRoute(id) {
    const route = loadRoutes().find((r) => r.id === id);
    if (!route || !confirmDiscard()) return;
    pushHistory();
    map.closePopup();
    if (!applyRoute(route)) return toast(t('damagedRoute'));
    state.currentId = route.id;
    state.dirty = false;
    $('nameInput').value = route.name;
    render();
    renderList();
    fitRoute(true);
  }

  function renameRoute(id) {
    const routes = loadRoutes();
    const route = routes.find((r) => r.id === id);
    if (!route) return;
    const name = prompt(t('renamePrompt'), route.name);
    if (name === null || !name.trim()) return;
    route.name = name.trim().slice(0, 80);
    route.updatedAt = Date.now();
    if (!storeRoutes(routes)) return;
    if (state.currentId === id) $('nameInput').value = route.name;
    renderControls();
    renderList();
    saveDraft();
  }

  function deleteRoute(id) {
    const routes = loadRoutes();
    const route = routes.find((r) => r.id === id);
    if (!route || !confirm(t('deleteConfirm', { name: route.name }))) return;
    storeRoutes(routes.filter((r) => r.id !== id));
    if (state.currentId === id) {
      // Keep the drawing on the map, but it is now an unsaved route.
      state.currentId = null;
      state.dirty = true;
    }
    render();
    renderList();
    toast(t('deletedRoute', { name: route.name }));
  }

  // Icons used in the list (inline SVG keeps the app dependency-free).
  const ICONS = {
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13 7 4 4"/></svg>',
    gpx: '<svg viewBox="0 0 24 24"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>',
  };

  function renderList() {
    const routes = loadRoutes();
    const q = $('searchInput').value.trim().toLowerCase();
    const sorters = {
      new: (a, b) => b.createdAt - a.createdAt,
      old: (a, b) => a.createdAt - b.createdAt,
      name: (a, b) => a.name.localeCompare(b.name),
      long: (a, b) => b.distance - a.distance,
      short: (a, b) => a.distance - b.distance,
    };
    const shown = routes
      .filter((r) => !q || String(r.name).toLowerCase().includes(q))
      .sort(sorters[settings.sort] || sorters.new);

    $('routeCount').textContent = routes.length ? `(${routes.length})` : '';
    const total = routes.reduce((sum, r) => sum + (r.distance || 0), 0);
    $('routeTotals').hidden = routes.length < 2;
    $('routeTotals').textContent = t('totalDistance', { dist: `${formatDist(total)} ${unitLabel()}` });
    $('emptyList').hidden = shown.length > 0;
    $('emptyList').textContent = routes.length ? t('noMatch') : t('noRoutes');

    const list = $('routeList');
    list.replaceChildren();
    shown.forEach((r) => {
      const li = document.createElement('li');
      li.className = 'route-item' + (r.id === state.currentId ? ' current' : '');

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'route-main';
      main.title = t('loadRoute');
      const name = document.createElement('span');
      name.className = 'route-name';
      name.textContent = r.name;
      const meta = document.createElement('span');
      meta.className = 'route-meta';
      meta.textContent = `${formatDist(r.distance || 0)} ${unitLabel()} · ${formatDate(r.createdAt)}`;
      main.append(name, meta);
      main.addEventListener('click', () => { closeDrawer(); loadRoute(r.id); });
      li.appendChild(main);

      const action = (cls, titleKey, icon, fn) => {
        const title = t(titleKey);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn ' + cls;
        b.title = title;
        b.setAttribute('aria-label', `${title}: ${r.name}`);
        b.innerHTML = icon;
        b.addEventListener('click', fn);
        li.appendChild(b);
      };
      action('', 'rename', ICONS.edit, () => renameRoute(r.id));
      action('', 'downloadGpx', ICONS.gpx, () => exportGpx(r.name, routePath(r)));
      action('del', 'delete', ICONS.del, () => deleteRoute(r.id));
      list.appendChild(li);
    });
  }

  /** Full path of a stored route (without loading it into the editor). */
  function routePath(route) {
    const out = [];
    (route.segments || []).forEach((c) => c.forEach((p, k) => { if (k > 0 || !out.length) out.push(p); }));
    return out.length ? out : (route.waypoints || []);
  }

  // ---------------------------------------------------------------------------
  // Import / export
  // ---------------------------------------------------------------------------
  function exportJson() {
    const routes = loadRoutes();
    if (!routes.length) return toast(t('nothingToExport'));
    const payload = { app: 'Percorso.run', version: 1, exportedAt: new Date().toISOString(), routes };
    const date = new Date().toISOString().slice(0, 10);
    downloadFile(`percorso-routes-${date}.json`, JSON.stringify(payload, null, 1), 'application/json');
  }

  function exportGpx(name, path) {
    if (!path || path.length < 2) return toast(t('needTwoGpx'));
    const pts = path.map((p) => `      <trkpt lat="${p[0]}" lon="${p[1]}"></trkpt>`).join('\n');
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Percorso.run" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escapeXml(name)}</name><time>${new Date().toISOString()}</time></metadata>
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
    downloadFile(`${slugify(name)}.gpx`, gpx, 'application/gpx+xml');
  }

  /** True if `segs` holds one valid line per pair of waypoints. */
  function validSegments(waypoints, segs) {
    return Array.isArray(segs) && segs.length === waypoints.length - 1 &&
      segs.every((c) => Array.isArray(c) && c.length >= 2 && c.every(isPair));
  }

  /** Merges routes from a JSON backup into the saved list. */
  function importJson(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return toast(t('invalidJson')); }
    const incoming = Array.isArray(data) ? data : (data && data.routes);
    if (!Array.isArray(incoming)) return toast(t('noRoutesInFile'));

    const routes = loadRoutes();
    const ids = new Set(routes.map((r) => r.id));
    let added = 0;
    let skipped = 0;
    incoming.forEach((r) => {
      if (!r || !Array.isArray(r.waypoints) || r.waypoints.length < 2 || !r.waypoints.every(isPair)) { skipped++; return; }
      const route = {
        id: r.id && typeof r.id === 'string' ? r.id : uid(),
        name: String(r.name || t('importedName')).slice(0, 80),
        createdAt: isNum(r.createdAt) ? r.createdAt : Date.now(),
        updatedAt: isNum(r.updatedAt) ? r.updatedAt : Date.now(),
        waypoints: r.waypoints,
        segments: validSegments(r.waypoints, r.segments) ? r.segments : [],
      };
      route.distance = Math.round(lineLength(routePath(route)));
      if (ids.has(route.id)) {
        const same = routes.find((x) => x.id === route.id);
        if (same && JSON.stringify(same.waypoints) === JSON.stringify(route.waypoints)) { skipped++; return; }
        route.id = uid(); // different route with a clashing id: keep both
      }
      ids.add(route.id);
      routes.push(route);
      added++;
    });
    if (added && !storeRoutes(routes)) return;
    renderList();
    let msg = added === 1 ? t('importedOne') : t('importedMany', { n: added });
    if (skipped) msg += ' (' + t('skipped', { n: skipped }) + ')';
    toast(msg);
  }

  /** Opens a GPX track in the editor as a new, unsaved route. */
  function importGpx(text, fileName) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) return toast(t('badGpx'));
    let nodes = doc.getElementsByTagName('trkpt');
    if (!nodes.length) nodes = doc.getElementsByTagName('rtept');
    const pts = Array.from(nodes)
      .map((n) => [parseFloat(n.getAttribute('lat')), parseFloat(n.getAttribute('lon'))])
      .filter(isPair);
    if (pts.length < 2) return toast(t('noTrack'));
    if (!confirmDiscard()) return;

    // Keep the full track as geometry, with an editable point about every km.
    const waypoints = [pts[0]];
    const segments = [];
    let current = [pts[0]];
    let acc = 0;
    for (let k = 1; k < pts.length; k++) {
      acc += haversine(pts[k - 1], pts[k]);
      current.push(pts[k]);
      if (acc >= 1000 || k === pts.length - 1) {
        waypoints.push(pts[k]);
        segments.push(current);
        current = [pts[k]];
        acc = 0;
      }
    }
    pushHistory();
    applyRoute({ waypoints, segments });
    state.currentId = null;
    state.dirty = true;
    const nameEl = doc.querySelector('trk > name, metadata > name, rte > name');
    $('nameInput').value = (nameEl && nameEl.textContent.trim()) || fileName.replace(/\.gpx$/i, '');
    render();
    renderList();
    fitRoute(true);
    toast(t('gpxLoaded'));
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (/\.gpx$/i.test(file.name) || /^\s*<\?xml|<gpx[\s>]/.test(text.slice(0, 500))) importGpx(text, file.name);
      else importJson(text);
    };
    reader.onerror = () => toast(t('readError'));
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------------------
  // Geolocation
  // ---------------------------------------------------------------------------
  /**
   * Centres the map on the user's position, showing ~1 km all around.
   * quiet = true is used at start-up: no messages if location is refused.
   */
  function locateMe(quiet) {
    const btn = locateButton;
    if (!navigator.geolocation) return quiet ? null : toast(t('noGeo'));
    btn.classList.add('active');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.classList.remove('active');
        const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
        if (locateLayer) map.removeLayer(locateLayer);
        locateLayer = L.layerGroup([
          L.circle(ll, { radius: pos.coords.accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.1, interactive: false }),
          L.marker(ll, { icon: L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), interactive: false, keyboard: false }),
        ]).addTo(map);
        if (isMobile()) setPanelOpen(false);
        fitBoundsClear(ll.toBounds(LOCATE_RADIUS_M * 2), {}, 8);
      },
      (err) => {
        btn.classList.remove('active');
        if (!quiet) toast(err.code === 1 ? t('geoDenied') : t('geoFailed'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  // ---------------------------------------------------------------------------
  // Panel (bottom sheet on mobile)
  // ---------------------------------------------------------------------------
  const isMobile = () => window.matchMedia('(max-width: 767px)').matches;

  function setPanelOpen(open) {
    settings.panelOpen = open;
    saveSettings();
    $('panel').classList.toggle('collapsed', !open);
    $('panelToggle').setAttribute('aria-expanded', String(open));
  }

  // Swipe up/down on the sheet header to open/close it on touch screens.
  function enableSwipe() {
    const head = document.querySelector('.panel-head');
    let startY = null;
    head.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; }, { passive: true });
    head.addEventListener('touchend', (e) => {
      if (startY === null || !isMobile()) return;
      const dy = e.changedTouches[0].clientY - startY;
      startY = null;
      if (dy < -30) setPanelOpen(true);
      else if (dy > 30) setPanelOpen(false);
    });
  }

  // ---------------------------------------------------------------------------
  // Language
  // ---------------------------------------------------------------------------
  /** Credits line: translated text with the OSM and OSRM links inside it. */
  function renderCredits() {
    const el = $('credits');
    el.replaceChildren();
    const links = {
      osm: ['OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
      osrm: ['OSRM', 'https://project-osrm.org/'],
      nominatim: ['Nominatim', 'https://nominatim.org/'],
    };
    [t('creditsMap'), ' ', t('creditsRouting'), ' ', t('creditsSearch')].forEach((text) => {
      text.split(/(\{\w+\})/).forEach((part) => {
        const key = part.replace(/[{}]/g, '');
        if (part.startsWith('{') && links[key]) {
          const a = document.createElement('a');
          a.textContent = links[key][0];
          a.href = links[key][1];
          a.target = '_blank';
          a.rel = 'noopener';
          el.appendChild(a);
        } else {
          el.appendChild(document.createTextNode(part));
        }
      });
    });
  }

  /** Switches language (null = follow the browser) and refreshes all text. */
  async function applyLanguage(code) {
    settings.lang = code || null;
    saveSettings();
    await I18N.setLanguage(settings.lang);
    const zc = zoomControl.getContainer();
    [['.leaflet-control-zoom-in', 'zoomIn'], ['.leaflet-control-zoom-out', 'zoomOut']].forEach(([sel, key]) => {
      const a = zc.querySelector(sel);
      a.title = t(key);
      a.setAttribute('aria-label', t(key));
    });
    renderMapStyles();
    renderCredits();
    render();
    renderList();
    renderPlaces();
  }

  function initLanguagePicker() {
    const select = $('langSelect');
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = 'Auto (' + I18N.names[I18N.detectLanguage()] + ')';
    select.appendChild(auto);
    Object.keys(I18N.names).sort((a, b) => I18N.names[a].localeCompare(I18N.names[b])).forEach((code) => {
      const o = document.createElement('option');
      o.value = code;
      o.textContent = I18N.names[code];
      select.appendChild(o);
    });
    select.value = settings.lang || '';
    select.addEventListener('change', (e) => applyLanguage(e.target.value));
    renderCredits();
  }

  // ---------------------------------------------------------------------------
  // Menu (drawer) and settings
  // ---------------------------------------------------------------------------
  function openDrawer() {
    const drawer = $('drawer');
    drawer.inert = false;
    drawer.setAttribute('aria-hidden', 'false');
    drawer.classList.add('open');
    $('scrim').hidden = false;
    requestAnimationFrame(() => $('scrim').classList.add('show'));
    $('menuBtn').setAttribute('aria-expanded', 'true');
    renderList();
    $('drawerClose').focus();
  }

  function closeDrawer() {
    const drawer = $('drawer');
    if (!drawer.classList.contains('open')) return;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.inert = true;
    $('scrim').classList.remove('show');
    setTimeout(() => { $('scrim').hidden = true; }, 200);
    $('menuBtn').setAttribute('aria-expanded', 'false');
    $('menuBtn').focus();
  }

  // Swipe left on the open drawer to close it.
  function enableDrawerSwipe() {
    const drawer = $('drawer');
    let x0 = null;
    let y0 = null;
    drawer.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    drawer.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (dx < -60 && Math.abs(dx) > Math.abs(dy)) closeDrawer();
    });
  }

  /** Map style choices in the menu (radio list). */
  function renderMapStyles() {
    const list = $('mapStyleList');
    list.replaceChildren();
    Object.keys(BASE_LAYERS).forEach((key) => {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'mapStyle';
      input.value = key;
      input.checked = settings.baseLayer === key;
      input.addEventListener('change', () => setBaseLayer(key));
      const text = document.createElement('span');
      text.textContent = t(BASE_LAYERS[key].nameKey);
      const small = document.createElement('small');
      small.textContent = t(BASE_LAYERS[key].nameKey + 'Desc');
      text.appendChild(small);
      label.append(input, text);
      list.appendChild(label);
    });
  }

  function applyTheme() {
    const root = document.documentElement;
    if (settings.theme === 'light' || settings.theme === 'dark') root.dataset.theme = settings.theme;
    else delete root.dataset.theme;
  }

  /** Radio groups (units, theme) bound to a setting. */
  function bindRadios(name, key, onChange) {
    document.querySelectorAll(`input[name="${name}"]`).forEach((input) => {
      input.checked = input.value === settings[key];
      input.addEventListener('change', () => {
        settings[key] = input.value;
        saveSettings();
        onChange();
      });
    });
  }

  function newRoute() {
    closeDrawer();
    clearRoute();
    if (isMobile()) setPanelOpen(false);
  }

  /** Deletes every route and setting stored by the app, after confirmation. */
  function wipeAllData() {
    if (!confirm(t('wipeConfirm'))) return;
    Object.values(STORAGE).forEach((key) => localStorage.removeItem(key));
    location.reload();
  }

  // ---------------------------------------------------------------------------
  // Units (km / miles). Switching converts the planned pace, e.g. 5:30/km -> 8:51/mi.
  // ---------------------------------------------------------------------------
  function syncUnitRadios() {
    document.querySelectorAll('input[name="units"], input[name="unitsPanel"]').forEach((input) => {
      input.checked = input.value === settings.units;
    });
  }

  function setUnits(units) {
    if (units !== 'km' && units !== 'mi') return;
    if (units !== settings.units) {
      const pace = parsePace(settings.pace);
      if (pace) {
        const converted = units === 'mi' ? pace * (MILE / 1000) : pace * (1000 / MILE);
        settings.pace = formatPace(converted);
        $('paceInput').value = settings.pace;
      }
      settings.units = units;
      saveSettings();
    }
    syncUnitRadios();
    render();
    renderList();
  }

  // ---------------------------------------------------------------------------
  // Saved places (Home, Work, ...): shown on the map and in search
  //   place = { id, name, type: 'home' | 'work' | 'other', lat, lng, address }
  // ---------------------------------------------------------------------------
  const PLACE_ICONS = { home: '🏠', work: '💼', other: '⭐' };
  const placeIcon = (type) => PLACE_ICONS[type] || PLACE_ICONS.other;

  function loadPlaces() {
    const places = readJSON(STORAGE.places, []);
    return Array.isArray(places) ? places.filter((p) => p && isPair([p.lat, p.lng])) : [];
  }

  const storePlaces = (places) => writeJSON(STORAGE.places, places);

  /** Small popup with actions for a spot on the map (place, search result, long-press). */
  function showSpotPopup(latlng, place, info) {
    const box = document.createElement('div');
    box.className = 'popup-box';
    const title = place ? `${placeIcon(place.type)} ${place.name}` : info.name;
    if (title) {
      const strong = document.createElement('strong');
      strong.textContent = title;
      box.appendChild(strong);
    }
    const address = place ? place.address : info.address;
    if (address) {
      const small = document.createElement('small');
      small.textContent = address;
      box.appendChild(small);
    }
    const actions = document.createElement('div');
    actions.className = 'popup-actions';
    const button = (label, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'popup-btn ' + cls;
      b.textContent = label;
      b.addEventListener('click', () => { map.closePopup(); fn(); });
      actions.appendChild(b);
    };
    // Start a route here, or add this spot to the current route.
    button(state.waypoints.length ? t('addToRoute') : t('startHere'), '', () => addWaypoint(L.latLng(latlng.lat, latlng.lng)));
    if (place) {
      button(t('edit'), 'ghost', () => openPlaceDialog(place));
    } else {
      button(t('saveAsPlace'), 'ghost', () => openPlaceDialog({ lat: latlng.lat, lng: latlng.lng, name: info.name, address: info.address }));
    }
    box.appendChild(actions);
    L.popup({ offset: [0, -12], maxWidth: 260 }).setLatLng(latlng).setContent(box).openOn(map);
  }

  /** Draws place pins on the map and the list in the menu. */
  function renderPlaces() {
    const places = loadPlaces();
    placesLayer.clearLayers();
    places.forEach((p) => {
      const m = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'place-marker', html: placeIcon(p.type), iconSize: [32, 32] }),
        title: p.name,
        keyboard: false,
        bubblingMouseEvents: false,
        zIndexOffset: -500,
      });
      m.on('click', () => showSpotPopup(L.latLng(p.lat, p.lng), p));
      placesLayer.addLayer(m);
    });

    const list = $('placeList');
    list.replaceChildren();
    $('emptyPlaces').hidden = places.length > 0;
    places.forEach((p) => {
      const li = document.createElement('li');
      li.className = 'route-item';
      const icon = document.createElement('span');
      icon.className = 'place-icon';
      icon.textContent = placeIcon(p.type);
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'route-main';
      main.title = t('goToPlace');
      const name = document.createElement('span');
      name.className = 'route-name';
      name.textContent = p.name;
      const meta = document.createElement('span');
      meta.className = 'route-meta';
      meta.textContent = p.address || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
      main.append(name, meta);
      main.addEventListener('click', () => { closeDrawer(); goToPlace(p); });
      li.append(icon, main);
      const action = (cls, titleKey, svg, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn ' + cls;
        b.title = t(titleKey);
        b.setAttribute('aria-label', `${t(titleKey)}: ${p.name}`);
        b.innerHTML = svg;
        b.addEventListener('click', fn);
        li.appendChild(b);
      };
      action('', 'edit', ICONS.edit, () => openPlaceDialog(p));
      action('del', 'delete', ICONS.del, () => deletePlace(p.id));
      list.appendChild(li);
    });
  }

  function goToPlace(p) {
    if (isMobile()) setPanelOpen(false);
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16));
    showSpotPopup(L.latLng(p.lat, p.lng), p);
  }

  function deletePlace(id) {
    const places = loadPlaces();
    const p = places.find((x) => x.id === id);
    if (!p || !confirm(t('deletePlaceConfirm', { name: p.name }))) return;
    storePlaces(places.filter((x) => x.id !== id));
    renderPlaces();
    toast(t('placeDeleted', { name: p.name }));
  }

  // The save/edit dialog. `draft` has lat/lng and optionally id, name, type, address.
  let placeDraft = null;

  function openPlaceDialog(draft) {
    placeDraft = Object.assign({ type: draft.id ? 'other' : null }, draft);
    const places = loadPlaces();
    // Suggest Home first, then Work, if they are not saved yet.
    if (!placeDraft.type) {
      placeDraft.type = !places.some((p) => p.type === 'home') ? 'home'
        : !places.some((p) => p.type === 'work') ? 'work' : 'other';
    }
    $('placeDialogTitle').textContent = draft.id ? t('editPlace') : t('savePlace');
    $('placeAddress').textContent = placeDraft.address || '';
    $('placeAddress').hidden = !placeDraft.address;
    document.querySelectorAll('input[name="placeType"]').forEach((r) => { r.checked = r.value === placeDraft.type; });
    $('placeName').value = draft.id ? draft.name
      : (placeDraft.type === 'other' ? (draft.name || '') : t(placeDraft.type === 'home' ? 'placeHome' : 'placeWork'));
    $('placeDialog').showModal();
    // Fill in the address in the background if we don't have it yet.
    if (!placeDraft.address) {
      const forDraft = placeDraft;
      reverseGeocode(forDraft.lat, forDraft.lng).then((addr) => {
        if (addr && placeDraft === forDraft && $('placeDialog').open) {
          forDraft.address = addr;
          $('placeAddress').textContent = addr;
          $('placeAddress').hidden = false;
        }
      });
    }
  }

  function initPlaceDialog() {
    const typeNames = () => [t('placeHome'), t('placeWork')];
    document.querySelectorAll('input[name="placeType"]').forEach((r) => {
      r.addEventListener('change', () => {
        placeDraft.type = r.value;
        // Swap the default name, but never overwrite one the user typed.
        const name = $('placeName').value.trim();
        if (!name || typeNames().includes(name)) {
          $('placeName').value = r.value === 'home' ? t('placeHome') : r.value === 'work' ? t('placeWork') : '';
          if (r.value === 'other') $('placeName').focus();
        }
      });
    });
    $('placeCancel').addEventListener('click', () => $('placeDialog').close());
    $('placeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('placeName').value.trim().slice(0, 60);
      if (!name || !placeDraft) return;
      const places = loadPlaces();
      const data = {
        name,
        type: placeDraft.type || 'other',
        lat: round6(placeDraft.lat),
        lng: round6(placeDraft.lng),
        address: placeDraft.address || '',
      };
      const existing = placeDraft.id && places.find((p) => p.id === placeDraft.id);
      if (existing) Object.assign(existing, data);
      else places.push(Object.assign({ id: uid(), createdAt: Date.now() }, data));
      if (!storePlaces(places)) return;
      $('placeDialog').close();
      if (searchMarker) { map.removeLayer(searchMarker); searchMarker = null; }
      renderPlaces();
      toast(t('placeSaved', { name }));
    });
  }

  /** "Use my location" in the menu: save where you are now as a place. */
  function addPlaceHere() {
    if (!navigator.geolocation) return toast(t('noGeo'));
    toast(t('locating'));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        closeDrawer();
        openPlaceDialog({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => toast(err.code === 1 ? t('geoDenied') : t('geoFailed')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  // ---------------------------------------------------------------------------
  // Address search (Nominatim, OpenStreetMap's free geocoder; no key needed).
  // Only runs when the user presses Search, as its usage policy asks.
  // ---------------------------------------------------------------------------
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  let searchMode = 'go'; // 'go' = fly there; 'add' = save the result as a place

  async function geocode(query) {
    const b = map.getBounds();
    const params = new URLSearchParams({
      format: 'jsonv2',
      q: query,
      limit: '6',
      'accept-language': I18N.lang,
      viewbox: [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map((x) => x.toFixed(4)).join(','),
    });
    const res = await fetchWithTimeout(`${NOMINATIM}/search?${params}`, ROUTE_TIMEOUT_MS);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    return (Array.isArray(data) ? data : []).map((r) => ({
      name: r.name || String(r.display_name || '').split(',')[0],
      address: r.display_name || '',
      lat: parseFloat(r.lat),
      lng: parseFloat(r.lon),
      bbox: Array.isArray(r.boundingbox) ? r.boundingbox.map(parseFloat) : null, // [south, north, west, east]
    })).filter((r) => isPair([r.lat, r.lng]));
  }

  /** Best-effort address for a point (null if unavailable). */
  async function reverseGeocode(lat, lng) {
    try {
      const params = new URLSearchParams({ format: 'jsonv2', lat: String(lat), lon: String(lng), zoom: '18', 'accept-language': I18N.lang });
      const res = await fetchWithTimeout(`${NOMINATIM}/reverse?${params}`, ROUTE_TIMEOUT_MS);
      if (!res.ok) return null;
      const data = await res.json();
      return data && data.display_name ? data.display_name : null;
    } catch (e) {
      return null;
    }
  }

  function openSearch(mode) {
    searchMode = mode || 'go';
    closeDrawer();
    $('searchBar').hidden = false;
    $('searchQuery').value = '';
    $('searchQuery').placeholder = searchMode === 'add' ? t('searchToAdd') : t('searchPlaceholder');
    renderSuggestions('');
    setTimeout(() => $('searchQuery').focus(), 50);
  }

  function closeSearch() {
    $('searchBar').hidden = true;
    $('searchStatus').hidden = true;
    $('searchList').replaceChildren();
  }

  function setSearchStatus(text) {
    $('searchStatus').hidden = !text;
    $('searchStatus').textContent = text || '';
  }

  /** One row in the search list. */
  function resultRow(icon, title, subtitle, onPick) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    const i = document.createElement('span');
    i.className = 'result-icon';
    i.textContent = icon;
    const txt = document.createElement('span');
    txt.className = 'result-text';
    const strong = document.createElement('b');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = subtitle || '';
    txt.append(strong, small);
    b.append(i, txt);
    b.addEventListener('click', onPick);
    li.appendChild(b);
    return li;
  }

  function heading(text) {
    const li = document.createElement('li');
    li.className = 'result-heading';
    li.textContent = text;
    return li;
  }

  /** Saved places that match what is typed (all of them when empty). */
  function renderSuggestions(query) {
    const list = $('searchList');
    list.replaceChildren();
    setSearchStatus('');
    if (searchMode === 'go') {
      const q = query.trim().toLowerCase();
      const places = loadPlaces().filter((p) => !q || p.name.toLowerCase().includes(q) || (p.address || '').toLowerCase().includes(q));
      if (places.length) {
        list.appendChild(heading(t('myPlaces')));
        places.forEach((p) => list.appendChild(resultRow(placeIcon(p.type), p.name, p.address, () => { closeSearch(); goToPlace(p); })));
      }
      if (!q && !places.length) setSearchStatus(t('searchHint'));
    } else if (!query.trim()) {
      setSearchStatus(t('searchHint'));
    }
  }

  async function runSearch(query) {
    const q = query.trim();
    if (q.length < 2) return;
    renderSuggestions(q);
    setSearchStatus(t('searching'));
    let results;
    try {
      results = await geocode(q);
    } catch (e) {
      setSearchStatus(t('searchFailed'));
      return;
    }
    if ($('searchQuery').value.trim() !== q) return; // user typed something else meanwhile
    setSearchStatus(results.length ? '' : t('noResults'));
    const list = $('searchList');
    if (results.length) list.appendChild(heading(t('searchResults')));
    results.forEach((r) => list.appendChild(resultRow('📍', r.name, r.address, () => pickResult(r))));
  }

  function pickResult(r) {
    closeSearch();
    if (isMobile()) setPanelOpen(false);
    if (r.bbox && r.bbox.every(isNum) && (r.bbox[1] - r.bbox[0] > 0.01 || r.bbox[3] - r.bbox[2] > 0.01)) {
      // A city or area: show all of it.
      map.fitBounds([[r.bbox[0], r.bbox[2]], [r.bbox[1], r.bbox[3]]], { maxZoom: 16 });
    } else {
      map.setView([r.lat, r.lng], Math.max(map.getZoom(), 16));
    }
    if (searchMarker) map.removeLayer(searchMarker);
    searchMarker = L.marker([r.lat, r.lng], {
      icon: L.divIcon({ className: 'search-pin', iconSize: [26, 26], iconAnchor: [13, 31] }),
      keyboard: false,
      bubblingMouseEvents: false,
    }).addTo(map);
    const ll = L.latLng(r.lat, r.lng);
    searchMarker.on('click', () => showSpotPopup(ll, null, r));
    if (searchMode === 'add') openPlaceDialog({ lat: r.lat, lng: r.lng, name: r.name, address: r.address });
    else showSpotPopup(ll, null, r);
  }

  // ---------------------------------------------------------------------------
  // Share a route as a link
  //   #r=<waypoints as an encoded polyline>&n=<name>&s=1 (s: snap to paths)
  // The receiver rebuilds the route from the waypoints (and re-snaps it).
  // ---------------------------------------------------------------------------
  /** Google "encoded polyline" format, 5 decimals (~1 m): compact for URLs. */
  function encodePolyline(points) {
    let out = '';
    let prevLat = 0;
    let prevLng = 0;
    const enc = (v) => {
      let n = v < 0 ? ~(v << 1) : v << 1;
      let str = '';
      while (n >= 0x20) {
        str += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
        n >>= 5;
      }
      return str + String.fromCharCode(n + 63);
    };
    points.forEach(([lat, lng]) => {
      const la = Math.round(lat * 1e5);
      const ln = Math.round(lng * 1e5);
      out += enc(la - prevLat) + enc(ln - prevLng);
      prevLat = la;
      prevLng = ln;
    });
    return out;
  }

  function decodePolyline(str) {
    const points = [];
    let i = 0;
    let lat = 0;
    let lng = 0;
    const next = () => {
      let result = 0;
      let shift = 0;
      let b;
      do {
        if (i >= str.length) throw new Error('Bad polyline');
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      return result & 1 ? ~(result >> 1) : result >> 1;
    };
    while (i < str.length) {
      lat += next();
      lng += next();
      points.push([lat / 1e5, lng / 1e5]);
    }
    return points;
  }

  function shareLink() {
    const params = new URLSearchParams();
    params.set('r', encodePolyline(state.waypoints.map((p) => [p.lat, p.lng])));
    const name = $('nameInput').value.trim();
    if (name) params.set('n', name);
    if (state.segments.some((seg) => seg.snapped)) params.set('s', '1');
    return location.origin + location.pathname + '#' + params.toString();
  }

  async function shareRoute() {
    if (state.waypoints.length < 2) return toast(t('needTwoPoints'));
    const url = shareLink();
    const name = $('nameInput').value.trim() || 'Percorso.run';
    const text = `${name}: ${formatDist(totalDistance())} ${unitLabel()}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: name, text, url });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return; // user closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(t('linkCopied'));
    } catch (e) {
      prompt(t('copyLink'), url);
    }
  }

  /** Opens a route received as a link (if the page URL carries one). */
  function openSharedRoute() {
    const params = new URLSearchParams(location.hash.slice(1));
    const encoded = params.get('r');
    if (!encoded) return false;
    window.history.replaceState(null, '', location.pathname + location.search); // clean the address bar
    let points;
    try {
      points = decodePolyline(encoded).filter(isPair);
    } catch (e) {
      points = [];
    }
    if (points.length < 2) { toast(t('badLink')); return false; }
    if (!confirmDiscard()) return false;
    pushHistory();
    applyRoute({ waypoints: points });
    state.currentId = null;
    state.dirty = true;
    $('nameInput').value = (params.get('n') || '').slice(0, 80);
    if (params.get('s') === '1') state.segments.forEach((seg) => requestRoute(seg));
    render();
    fitRoute(false);
    toast(t('sharedLoaded'), 3500);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Wire up the UI
  // ---------------------------------------------------------------------------
  function init() {
    // Restore toggles & inputs.
    $('snapToggle').checked = settings.snap;
    $('kmToggle').checked = settings.kmMarkers;
    $('autoLocateToggle').checked = settings.autoLocate;
    applyTheme();
    renderMapStyles();
    syncUnitRadios();
    document.querySelectorAll('input[name="units"], input[name="unitsPanel"]').forEach((input) => {
      input.addEventListener('change', () => setUnits(input.value));
    });
    bindRadios('theme', 'theme', applyTheme);
    // Follow system light/dark changes while on "Auto".
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
    $('autoLocateToggle').addEventListener('change', (e) => {
      settings.autoLocate = e.target.checked;
      saveSettings();
    });

    // Places & search
    initPlaceDialog();
    renderPlaces();
    $('searchBtn').addEventListener('click', () => openSearch('go'));
    $('addPlaceBtn').addEventListener('click', () => openSearch('add'));
    $('addHereBtn').addEventListener('click', addPlaceHere);
    $('searchClose').addEventListener('click', closeSearch);
    $('searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('searchQuery').value); });
    $('searchQuery').addEventListener('input', (e) => renderSuggestions(e.target.value));

    // Menu
    $('menuBtn').addEventListener('click', openDrawer);
    $('drawerClose').addEventListener('click', closeDrawer);
    $('scrim').addEventListener('click', closeDrawer);
    $('newRouteBtn').addEventListener('click', newRoute);
    $('wipeBtn').addEventListener('click', wipeAllData);
    $('shareBtn').addEventListener('click', shareRoute);
    $('shareRouteBtn').addEventListener('click', shareRoute);
    enableDrawerSwipe();
    $('paceInput').value = settings.pace;
    $('sortSelect').value = settings.sort;
    // Start with the sheet closed on phones so the map is visible.
    setPanelOpen(isMobile() ? false : settings.panelOpen);

    $('snapToggle').addEventListener('change', (e) => setSnap(e.target.checked));
    $('kmToggle').addEventListener('change', (e) => {
      settings.kmMarkers = e.target.checked;
      saveSettings();
      renderKmMarkers();
    });
    $('paceInput').addEventListener('input', (e) => {
      settings.pace = e.target.value;
      saveSettings();
      renderStats();
    });

    $('undoBtn').addEventListener('click', undo);
    $('clearBtn').addEventListener('click', clearRoute);
    $('loopBtn').addEventListener('click', closeLoop);
    $('outBackBtn').addEventListener('click', outAndBack);
    $('panelToggle').addEventListener('click', () => setPanelOpen($('panel').classList.contains('collapsed')));

    $('saveForm').addEventListener('submit', (e) => { e.preventDefault(); saveRoute(false); });
    $('saveAsNewBtn').addEventListener('click', () => saveRoute(true));
    $('nameInput').addEventListener('input', saveDraft);

    $('searchInput').addEventListener('input', renderList);
    $('sortSelect').addEventListener('change', (e) => {
      settings.sort = e.target.value;
      saveSettings();
      renderList();
    });

    $('exportJsonBtn').addEventListener('click', exportJson);
    $('exportGpxBtn').addEventListener('click', () => exportGpx($('nameInput').value.trim() || defaultName(), fullPath()));
    $('importBtn').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importFile(file);
      e.target.value = ''; // allow importing the same file again
    });

    // Esc closes the menu; Ctrl/Cmd+Z = undo (when not typing in a field).
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeDrawer(); closeSearch(); }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        undo();
      }
    });

    enableSwipe();
    initLanguagePicker();

    // Restore the route that was being drawn last time.
    const draft = readJSON(STORAGE.draft, null);
    if (draft && applyRoute(draft)) {
      state.currentId = draft.currentId || null;
      state.dirty = !!draft.dirty;
      $('nameInput').value = draft.name || '';
      if (!settings.view && state.waypoints.length) fitRoute(false);
    }
    render();
    renderList();

    // A shared link wins; otherwise, with no route in progress, start centred on
    // the user (1 km around them) if that setting is on.
    const fromLink = openSharedRoute();
    if (!fromLink && !state.waypoints.length && settings.autoLocate) locateMe(true);
    window.addEventListener('hashchange', openSharedRoute);
  }

  init();
}

// Start-up: load the user's language first (English needs no download), then run.
(function boot() {
  let lang = null;
  try {
    lang = (JSON.parse(localStorage.getItem('percorso.settings.v1')) || {}).lang || null;
  } catch (e) {
    // no saved settings
  }
  const run = () => {
    try {
      main();
    } finally {
      document.documentElement.classList.add('ready'); // show the page even if something failed
    }
  };
  I18N.setLanguage(lang).then(run, run);
})();
