# Percorso.run

**Draw running routes on a map and instantly get their distance.**

Percorso.run is a single-page web app that runs entirely in your browser: no backend, no account, no API keys. Tap the map to plot your run, and the distance and estimated time update as you draw. Your routes are saved in your browser.

## Features

- **Draw routes**: click or tap the map to add points.
  - Drag a point to move it, tap a point to remove it, tap the line to insert a point.
  - Undo (also <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>) and Clear.
  - **Close loop** (return to the start) and **Out & back** (run back the same way).
- **Snap to roads & paths** (on by default): the route follows the real curves of streets, footpaths, trails and cycleways, and tapped points jump onto the nearest path (up to 150 m away). It uses the free public [OSRM](https://project-osrm.org/) servers by [FOSSGIS](https://routing.openstreetmap.de/): the walking profile first, the cycling profile as a fallback. If routing is unavailable, the route falls back to straight lines.
- **Map styles** (layers button, top right): **Trails & cycleways** ([CyclOSM](https://www.cyclosm.org), default: highlights footpaths, trails and cycle lanes), **Standard** (OpenStreetMap) and **Topographic** ([OpenTopoMap](https://opentopomap.org), contour lines). The choice is remembered.
- **Live distance** in km (2 decimals), computed with the haversine formula.
- **Estimated time** from your pace (min/km, e.g. `5:30`).
- **Start and finish markers**, plus optional **km markers** along the route.
- **Saved routes**: save with a name, then list (name, distance, date), search, sort, load (the map zooms to fit), rename, update, or delete.
- **Backup**: export all routes as JSON, import JSON backups, export any route as **GPX**, and import a **GPX** track.
- **Locate me**: on start (when no route is in progress) and with the button, the map centres on your position showing about 1 km around you.
- The route you're drawing is kept automatically, so a reload doesn't lose it.
- Mobile-first: full-screen map with a bottom sheet (swipe or tap to open), and a floating panel on desktop. Supports dark mode.
- **5 languages**: English, Italiano, Deutsch, Français, Español. The language is detected from your browser (English if none match) and can be changed from the **Language** menu at the bottom of the panel. Dates and decimal separators follow the chosen language.

## Tech

- Plain HTML, CSS and vanilla JavaScript, with no build step.
- [Leaflet](https://leafletjs.com/) 1.9.4 from the unpkg CDN (pinned with Subresource Integrity).
- Map tiles from [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Data stored in `localStorage`.

```
index.html   page structure
style.css    styles (mobile-first; colors are CSS variables at the top)
i18n.js      translations and language detection
app.js       all app logic (commented, organized in sections)
```

### Adding a language

Open `i18n.js`, copy the `en` block, translate the values, and add the language code and name to `LANGUAGE_NAMES`.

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
- When **Snap to roads & paths** is on, the coordinates of your route points are sent to the public OSRM routing servers to compute the path.
- Map tiles are loaded from the CyclOSM, OpenStreetMap and OpenTopoMap tile servers, which are free community services. Please respect their usage policies (for example the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/)). For a high-traffic deployment, switch to a dedicated tile provider by changing `BASE_LAYERS` in `app.js`.

## Attribution

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Map styles by [CyclOSM](https://www.cyclosm.org) and [OpenTopoMap](https://opentopomap.org) (CC-BY-SA). Routing by [OSRM](https://project-osrm.org/) (public servers by [FOSSGIS](https://routing.openstreetmap.de/)). Map library [Leaflet](https://leafletjs.com/).
