/* ==========================================================================
   Percorso.run — translations
   English is built in (and is the fallback for any missing text). Every other
   language lives in its own file, i18n/<code>.js, loaded only when needed.

   The language is picked from the browser (navigator.languages) unless the
   user chose one in the menu.

   To add a language:
     1. copy i18n/it.js to i18n/<code>.js, translate the values and change
        the code in I18N.add('<code>', ...);
     2. add '<code>': '<native name>' to LANGUAGE_NAMES below.

   In index.html, elements are translated with attributes:
     data-i18n="key"              -> textContent
     data-i18n-placeholder="key"  -> placeholder (and aria-label)
     data-i18n-title="key"        -> title (and aria-label)
     data-i18n-label="key"        -> aria-label
   Values may contain {placeholders}, filled in by t(key, { name: ... }).
   ========================================================================== */
(function () {
  'use strict';

  // Every supported language, by code, with its name in that language.
  const LANGUAGE_NAMES = {
    bg: 'Български',
    ca: 'Català',
    cs: 'Čeština',
    da: 'Dansk',
    de: 'Deutsch',
    el: 'Ελληνικά',
    en: 'English',
    es: 'Español',
    et: 'Eesti',
    fi: 'Suomi',
    fr: 'Français',
    ga: 'Gaeilge',
    hr: 'Hrvatski',
    hu: 'Magyar',
    it: 'Italiano',
    lt: 'Lietuvių',
    lv: 'Latviešu',
    mt: 'Malti',
    nb: 'Norsk',
    nl: 'Nederlands',
    pl: 'Polski',
    pt: 'Português',
    ro: 'Română',
    ru: 'Русский',
    sk: 'Slovenčina',
    sl: 'Slovenščina',
    sr: 'Српски',
    sv: 'Svenska',
    uk: 'Українська',
    zh: '简体中文',
    'zh-Hant': '繁體中文',
  };

  const STRINGS = {
    en: {
    pageTitle: "Percorso.run — draw running routes, get the distance",
    pageDescription: "Draw running routes on a map and instantly get their distance. Free, no account, works in your browser.",
    mapLabel: "Map. Click or tap to add route points.",
    panelLabel: "Route controls",
    distance: "Distance",
    estTime: "Est. time",
    snapping: "Snapping to paths…",
    undo: "Undo (Ctrl+Z)",
    togglePanel: "Show / hide panel",
    hint: "Tap the map to add points. Drag a point to move it, tap it to remove it, tap the line to insert one.",
    snapToggle: "Snap to roads & paths",
    kmToggle: "Show distance markers",
    closeLoop: "Close loop",
    outBack: "Out & back",
    clear: "Clear",
    save: "Save",
    update: "Update",
    routeName: "Route name",
    saveAsNew: "Save as a new route",
    myRoutes: "My routes",
    searchRoutes: "Search routes",
    sortRoutes: "Sort routes",
    sortNew: "Newest",
    sortOld: "Oldest",
    sortName: "Name",
    sortLong: "Longest",
    sortShort: "Shortest",
    noRoutes: "No saved routes yet.",
    noMatch: "No routes match your search.",
    backup: "Backup",
    exportAll: "Export all (JSON)",
    import: "Import JSON / GPX",
    exportGpx: "Download GPX",
    backupHint: "Routes are stored only in this browser. Export them now and then to keep a backup.",
    language: "Language",
    creditsMap: "Map data © {osm} contributors.",
    creditsRouting: "Snapping by {osrm}.",
    locateMe: "Locate me",
    zoomToRoute: "Zoom to route",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    mapTrails: "Trails & cycleways",
    mapStandard: "Standard",
    mapTopo: "Topographic",
    start: "Start",
    finish: "Finish",
    point: "Point {n}",
    removePoint: "Remove point",
    editing: "Editing “{name}”",
    unsavedChanges: "unsaved changes",
    saved: "saved",
    loadRoute: "Load this route",
    rename: "Rename",
    downloadGpx: "Download GPX",
    delete: "Delete",
    defaultName: "Run {date}",
    importedName: "Imported route",
    storageFull: "Could not save: browser storage is full or disabled.",
    needTwoPoints: "Add at least two points first.",
    alreadyLoop: "The route is already a loop.",
    snapUnavailable: "Snapping unavailable right now: using straight lines.",
    drawFirst: "Draw a route first.",
    needTwoToSave: "Add at least two points to save a route.",
    finishingSnap: "Finishing snapping…",
    savedRoute: "Saved “{name}”",
    updatedRoute: "Updated “{name}”",
    discardConfirm: "Discard unsaved changes to the current route?",
    damagedRoute: "This route looks damaged and could not be loaded.",
    renamePrompt: "New name for this route:",
    deleteConfirm: "Delete “{name}”? This cannot be undone.",
    deletedRoute: "Deleted “{name}”",
    nothingToExport: "No saved routes to export yet.",
    needTwoGpx: "Draw a route with at least two points first.",
    invalidJson: "That file is not valid JSON.",
    noRoutesInFile: "No routes found in that file.",
    importedOne: "Imported 1 route.",
    importedMany: "Imported {n} routes.",
    skipped: "{n} skipped",
    badGpx: "That GPX file could not be read.",
    noTrack: "No track found in that GPX file.",
    gpxLoaded: "GPX loaded. Press Save to keep it.",
    readError: "Could not read that file.",
    noGeo: "Location is not available in this browser.",
    geoDenied: "Location permission denied.",
    geoFailed: "Could not find your location.",
    openMenu: "Menu",
    closeMenu: "Close menu",
    menu: "Menu",
    share: "Share route",
    shareRoute: "Share link",
    newRoute: "New route",
    settings: "Settings",
    units: "Units",
    autoLocate: "Start on my location",
    mapStyle: "Map style",
    theme: "Theme",
    themeAuto: "Auto",
    themeLight: "Light",
    themeDark: "Dark",
    wipeAll: "Delete all data",
    wipeConfirm: "Delete all saved routes and settings from this browser? This cannot be undone.",
    linkCopied: "Link copied: paste it wherever you like.",
    copyLink: "Copy this link:",
    sharedLoaded: "Shared route opened. Press Save to keep it.",
    badLink: "This route link is not valid.",
    totalDistance: "Total: {dist}",
    mapTrailsDesc: "Highlights footpaths, trails and cycle lanes",
    mapStandardDesc: "Classic OpenStreetMap",
    mapTopoDesc: "Contour lines and terrain, for trail running",
    search: "Search",
    closeSearch: "Close search",
    searchPlaceholder: "Search address, city or place",
    searchToAdd: "Address or city of the place to save",
    searchHint: "Type an address, a city or a place and press Search.",
    searching: "Searching…",
    searchFailed: "Search is not available right now. Try again later.",
    noResults: "No results found.",
    searchResults: "Results",
    myPlaces: "My places",
    noPlaces: "No saved places yet. Add Home, Work… or long-press the map.",
    addPlace: "Add place",
    useMyLocation: "Save my location",
    plannedPace: "Planned pace",
    estTimeAt: "Time at {pace}",
    startHere: "Start here",
    addToRoute: "Add to route",
    saveAsPlace: "Save as place",
    edit: "Edit",
    editPlace: "Edit place",
    savePlace: "Save place",
    placeName: "Name",
    placeHome: "Home",
    placeWork: "Work",
    placeOther: "Other",
    cancel: "Cancel",
    goToPlace: "Show on the map",
    deletePlaceConfirm: "Delete the place “{name}”?",
    placeDeleted: "Place “{name}” deleted",
    placeSaved: "Place “{name}” saved",
    locating: "Finding your location…",
    creditsSearch: "Address search by {nominatim}.",
    },
  };

  /** Maps a browser language tag (e.g. "pt-BR", "zh-TW", "no") to a supported code. */
  function matchTag(tag) {
    const t = String(tag || '').toLowerCase();
    const base = t.split('-')[0];
    if (base === 'zh') return /hant|-tw|-hk|-mo/.test(t) ? 'zh-Hant' : 'zh';
    if (base === 'no' || base === 'nn' || base === 'nb') return 'nb';
    if (base === 'sh' || base === 'bs' || base === 'cnr') return /cyrl/.test(t) ? 'sr' : 'hr'; // closest available
    if (base === 'sr') return /latn/.test(t) ? 'hr' : 'sr';
    return LANGUAGE_NAMES[base] ? base : null;
  }

  /** First supported language from the browser settings, else English. */
  function detectLanguage() {
    const prefs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (const tag of prefs) {
      const code = matchTag(tag);
      if (code) return code;
    }
    return 'en';
  }

  let lang = 'en';

  /** Translates a key, filling {placeholders}. Falls back to English, then the key. */
  function t(key, params) {
    let s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
    return s;
  }

  /** Called by each i18n/<code>.js file. */
  function add(code, strings) {
    STRINGS[code] = strings;
  }

  /** Loads i18n/<code>.js once. Always resolves (English is used if it fails). */
  const loading = {};
  function load(code) {
    if (STRINGS[code]) return Promise.resolve();
    if (!loading[code]) {
      loading[code] = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = 'i18n/' + code + '.js';
        s.onload = resolve;
        s.onerror = resolve;
        document.head.appendChild(s);
        setTimeout(resolve, 5000); // never block the app on a slow network
      });
    }
    return loading[code];
  }

  /** Translates the static page (elements marked with data-i18n attributes). */
  function translatePage(root) {
    const scope = root || document;
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang;
    document.title = t('pageTitle');
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = t('pageDescription');
    scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
      el.setAttribute('aria-label', el.placeholder);
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
      el.setAttribute('aria-label', el.title);
    });
    scope.querySelectorAll('[data-i18n-label]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nLabel));
    });
  }

  /** Switches language (unknown or empty code = follow the browser). Returns a Promise. */
  async function setLanguage(code) {
    const wanted = LANGUAGE_NAMES[code] ? code : detectLanguage();
    await load(wanted);
    lang = STRINGS[wanted] ? wanted : 'en';
    translatePage();
    return lang;
  }

  window.I18N = {
    t,
    add,
    setLanguage,
    detectLanguage,
    translatePage,
    names: LANGUAGE_NAMES,
    get lang() { return lang; },
  };
})();
