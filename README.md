# Percorso.run

**Draw running routes on a map and instantly get their distance.**

Percorso.run is a single-page web app that runs entirely in your browser: no backend, no account, no API keys. Tap the map to plot your run, and the distance and estimated time update as you draw. Your routes are saved in your browser.

## Features

- **Draw routes**: click or tap the map to add points.
  - Drag a point to move it, tap a point to remove it, tap the line to insert a point.
  - Undo (also <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>) and Clear.
  - **Close loop** (return to the start) and **Out & back** (run back the same way).
- **Snap to roads & paths** (on by default): the route follows the real curves of streets, footpaths, trails and cycleways, and tapped points jump onto the nearest path (up to 150 m away). It uses the free public [OSRM](https://project-osrm.org/) servers by [FOSSGIS](https://routing.openstreetmap.de/): the walking profile first, the cycling profile as a fallback. If routing is unavailable, the route falls back to straight lines.
- **Live distance** (2 decimals, haversine formula) and **estimated time** from your **planned pace**, entered right in the route panel in **min/km or min/mi** (switching converts it, e.g. 5:30/km → 8:51/mi).
- **Saved places** (🏠 Home, 💼 Work, ⭐ others), shown as pins on the map:
  - Add one by searching an address or city, with **Save my location**, or by **long-pressing** (right-clicking) the map.
  - Tap 🔍 in the top bar to see your places instantly, or search any address or city ([Nominatim](https://nominatim.org/), free, no key).
  - A place's popup has **Start here** / **Add to route**.
- **Start and finish markers**, plus optional distance markers every km (or mile).
- **Share a route as a link** (share button in the top bar, or "Share link"): uses the phone's share sheet, or copies the link. Opening the link shows the same route, ready to save.
- **Locate me**: on start (when no route is in progress) and with the button, the map centres on your position showing about 1 km around you.
- The route you're drawing is kept automatically, so a reload doesn't lose it.

### Menu (☰ in the top bar)

- **New route**.
- **My places**: go to, edit, delete, add.
- **My routes**: list with name, distance and date, plus total distance. Search, sort, load (the map zooms to fit), rename, download GPX, delete.
- **Settings**:
  - **Units**: km or miles (miles by default for US/UK browsers).
  - Distance markers on/off, and start on my location on/off.
  - **Map style**: **Trails & cycleways** ([CyclOSM](https://www.cyclosm.org), default: highlights footpaths, trails and cycle lanes), **Standard** (OpenStreetMap) or **Topographic** ([OpenTopoMap](https://opentopomap.org), contour lines for trail running).
  - **Theme**: auto (follows the system), light or dark.
  - **Language**: 31 languages — English, all official EU languages (Bulgarian, Croatian, Czech, Danish, Dutch, Estonian, Finnish, French, German, Greek, Hungarian, Irish, Italian, Latvian, Lithuanian, Maltese, Polish, Portuguese, Romanian, Slovak, Slovenian, Spanish, Swedish), plus Catalan, Norwegian, Serbian, Russian, Ukrainian and Chinese (Simplified and Traditional). Detected from the browser (English if none match); only the chosen language file is downloaded. Dates and decimal separators follow the language.
- **Backup**: export all routes as JSON, import JSON backups or a **GPX** track.
- **Delete all data**.

Layout is mobile-first: top bar with logo and menu, full-screen map, the route panel as a bottom sheet (swipe or tap to open) on phones, and a floating card on desktop.

## Tech

- Plain HTML, CSS and vanilla JavaScript, with no build step.
- [Leaflet](https://leafletjs.com/) 1.9.4 from the unpkg CDN (pinned with Subresource Integrity).
- Map tiles from [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Data stored in `localStorage`.

```
index.html   page structure
style.css    styles (mobile-first; colors are CSS variables at the top)
i18n.js      English strings, language detection and lazy loader
i18n/*.js    one file per language (loaded on demand)
app.js       all app logic (commented, organized in sections)
```

### Adding a language

Copy `i18n/it.js` to `i18n/<code>.js`, change the code in `I18N.add('<code>', …)`, translate the values (keep `{placeholders}` as they are), and add the code and native name to `LANGUAGE_NAMES` in `i18n.js`.

## Run locally

Open `index.html` in a browser. For geolocation to work (it needs a secure origin), serve the folder over `http://localhost` instead:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy on GitHub Pages

1. Push this repository to GitHub, with `index.html` at the repository root.
2. On GitHub, open the repository and go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Choose the branch (for example `main`) and the folder **`/ (root)`**, then click **Save**.
5. Wait a minute or two. The page shows your site address, usually `https://<your-username>.github.io/<repository-name>/`.
6. Open the link. GitHub Pages serves over HTTPS, so **Locate me** works.

Every push to that branch redeploys the site automatically.

**Custom domain (optional):** in **Settings → Pages → Custom domain**, enter your domain (for example `percorso.run`), add the DNS records GitHub shows you at your domain registrar, then enable **Enforce HTTPS**.

## Data & privacy

- Routes are stored only in your browser's `localStorage`. They are not uploaded anywhere. Clearing site data or using a different browser or device means you won't see them, so use **Export all (JSON)** to keep a backup and **Import** to restore it.
- Address search sends what you type (and the visible map area, to rank nearby results first) to OpenStreetMap's Nominatim service. Saving a place may also look up its address there. Nominatim is only called when you press Search or save a place.
- When **Snap to roads & paths** is on, the coordinates of your route points are sent to the public OSRM routing servers to compute the path.
- Map tiles are loaded from the CyclOSM, OpenStreetMap and OpenTopoMap tile servers, which are free community services. Please respect their usage policies (for example the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/)). For a high-traffic deployment, switch to a dedicated tile provider by changing `BASE_LAYERS` in `app.js`.

## Attribution

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Map styles by [CyclOSM](https://www.cyclosm.org) and [OpenTopoMap](https://opentopomap.org) (CC-BY-SA). Routing by [OSRM](https://project-osrm.org/) (public servers by [FOSSGIS](https://routing.openstreetmap.de/)). Map library [Leaflet](https://leafletjs.com/).
