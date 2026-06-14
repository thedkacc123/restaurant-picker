# Restaurant Picker — Design

- Date: 2026-06-14
- Status: Approved pending spec review
- Author: brainstormed with user (beyondchloe123@gmail.com)

## Overview

A single web page that randomly suggests **up to 5 restaurants** near the user,
filtered by distance, cuisine, price, open-now, and dietary options. The user
clicks "Surprise me" and gets a small random shortlist instead of an
overwhelming list — a decision aid for "where should we eat?"

All restaurant data comes from **OpenStreetMap** via the free Overpass API. No
API key, no billing, works anywhere.

## Goals

- Auto-detect the user's location and suggest nearby restaurants.
- Randomly pick up to 5 from the places matching the active filters.
- Filters: distance, cuisine, price (proxy), open-now, dietary.
- Re-roll ("shuffle again") for a different random 5 without re-querying.
- Show results as cards plus a map with pins.
- Zero paid services, zero accounts, no build toolchain.

## Non-goals

- No real price data (OSM doesn't have it reliably — see Price proxy).
- No reviews/ratings (not in OSM).
- No accounts, favourites, or history (could be added later).
- No native app — browser only.

## Data sources (all free, no key)

- **Overpass API** — restaurant data near coordinates. Primary endpoint
  `https://overpass-api.de/api/interpreter`, with a fallback
  `https://overpass.kumi.systems/api/interpreter` on error/timeout.
- **Nominatim** (`https://nominatim.openstreetmap.org/search`) — geocodes a
  typed address into coordinates, used only for the manual-location fallback.
- **OSM tiles** (`https://{s}.tile.openstreetmap.org/...`) — map background,
  rendered via Leaflet (CDN).
- **opening_hours.js** (CDN) — parses OSM `opening_hours` strings for the
  open-now filter.

Usage-policy notes (all are light, occasional, personal use — within limits):
Nominatim ≤ 1 req/sec and only on explicit address submit (no
autocomplete-spam); Overpass uses a 25s timeout and handles 429/504 by showing
an error + offering retry/fallback; OSM tiles include the required attribution.

## Architecture

A small static site, no build step. Logic is split so the pure parts are
unit-testable in Node and the rest is thin DOM/network wiring.

```
index.html        markup + inline CSS, loads ui.mjs as a module
logic.mjs         pure functions (no DOM, no network) — the testable core
ui.mjs            controller: geolocation, fetch, filters wiring, Leaflet, render
test/logic.test.mjs   node --test suite for logic.mjs
package.json      optional: { "scripts": { "test": "node --test" } }
```

The app needs to run over `http(s)` (geolocation requires a secure context and
ES modules need it too). Recommended local run: `python -m http.server` then
open `http://localhost:8000`. Can be hosted free (e.g. GitHub Pages) later.

### Module responsibilities

- **logic.mjs** (pure, deterministic, dependency-free):
  - `buildOverpassQuery(lat, lon, radiusMeters)` → Overpass QL string.
  - `normalizeElement(osmElement)` → `{ id, name, amenity, cuisines[], lat, lon, tags }` or `null` (drops unnamed / coordinate-less).
  - `haversineMeters(a, b)` → distance in metres.
  - `formatDistance(meters, unit)` → e.g. `"650 m"`, `"1.4 km"`, `"0.9 mi"`.
  - `priceTier(amenity)` → 1–4 (see Price proxy).
  - `matchesCuisine(cuisines, selectedKey)` → bool (token match; see Cuisine).
  - `matchesDiet(tags, selectedDiets)` → bool.
  - `decideOpenInclusion(isOpenResult)` → bool (include open + unknown, drop confirmed-closed).
  - `applyFilters(places, filters)` → filtered list.
  - `sampleN(list, n, rng = Math.random)` → up to n random items (Fisher–Yates; `rng` injectable for tests).
  - `directionsUrl(place)` → `https://www.google.com/maps/dir/?api=1&destination=LAT,LON` (Google Maps directions; free, no key, universal navigation). Coordinates only, so it works whether or not the place has an address.
- **ui.mjs** (impure):
  - Resolve location: `navigator.geolocation.getCurrentPosition` → on
    deny/unavailable, reveal the address box and geocode via Nominatim.
  - Read filter controls; call `buildOverpassQuery`; POST to Overpass (with
    fallback endpoint + timeout); map results through `normalizeElement`.
  - For open-now: run each place's `opening_hours` through opening_hours.js to
    get an isOpen/unknown result, then `decideOpenInclusion`.
  - `applyFilters` → cache the filtered list → `sampleN(5)` → render cards + map.
  - "Shuffle again" re-runs `sampleN` on the cached filtered list (no re-fetch).
  - Manage loading / empty / error UI states.

## Location detection

1. On "Surprise me" (and once on load), request `navigator.geolocation`.
2. Granted → use those coordinates; show "auto-detected".
3. Denied or unavailable (incl. insecure context) → reveal an "Enter address"
   text box; on submit, geocode with Nominatim and use the first result.
4. Remember the resolved location for the session so re-rolls don't re-prompt.

## Filters

### Distance
Slider 0.5–10 km, default 2 km, step 0.5. A km/mi toggle changes the displayed
unit and slider scale; internally converted to metres for the Overpass radius.

### Cuisine
Dropdown of curated options; each maps to a set of match tokens checked against
OSM's free-form, semicolon-separated, lowercase `cuisine` tag.

| UI option        | Match tokens |
|------------------|--------------|
| Any cuisine      | (no filter)  |
| Italian          | italian, pizza, pasta |
| Japanese         | japanese, sushi, ramen |
| Chinese          | chinese, dim_sum |
| Indian           | indian |
| Mexican          | mexican, tex-mex, taco, burrito |
| Thai             | thai |
| Korean           | korean |
| Vietnamese       | vietnamese, pho |
| American / Burger| american, burger, steak_house, bbq, barbecue |
| Pizza            | pizza |
| Coffee / Café    | coffee_shop, coffee, cafe |
| Dessert / Bakery | dessert, ice_cream, bakery, cake |
| Middle Eastern   | kebab, turkish, lebanese, falafel, shawarma |
| Seafood          | seafood, fish |

Matching is case-insensitive token/substring. When a specific cuisine is
selected, places with no `cuisine` tag are **excluded** (can't confirm a match).
"Any cuisine" includes everything.

### Price (proxy — labelled "approx.")
OSM has no reliable price data, so price is derived from venue type:

| Tier | OSM amenity         |
|------|---------------------|
| `$`    | fast_food         |
| `$$`   | cafe              |
| `$$$`  | restaurant        |
| `$$$$` | bar, pub          |

The UI lets the user pick one or more tiers, or "Any". The Overpass query only
ever fetches these five amenities.

### Open now (optional, chosen)
When on, each place's `opening_hours` is evaluated with opening_hours.js:
- confirmed open → included,
- confirmed closed → excluded,
- no/invalid hours data → **included** but flagged "hours unknown" on the card
  (we can't confirm it's closed; excluding all unknowns would empty most areas).

### Dietary (optional, chosen)
Checkboxes: Vegetarian, Vegan, Halal → OSM tags `diet:vegetarian`,
`diet:vegan`, `diet:halal` with value `yes` or `only`. When one or more is
selected, a place must carry the matching tag(s) to be included. Coverage
varies by region; this is best-effort and stated in the UI.

## The pick (flow)

1. Resolve location → `{ lat, lon }`.
2. `buildOverpassQuery(lat, lon, radiusMeters)`:
   ```
   [out:json][timeout:25];
   nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub)$"](around:RADIUS,LAT,LON);
   out center tags;
   ```
   (`nwr` = nodes+ways+relations; `out center` gives ways/relations a point.)
3. POST to Overpass (fallback endpoint on failure/timeout).
4. `normalizeElement` each result; drop unnamed / coordinate-less; compute
   `haversineMeters` to the user.
5. `applyFilters` (price, cuisine, open-now, dietary). Cache this filtered list.
6. `sampleN(filtered, 5)` → render.
7. "Shuffle again" → `sampleN` again on the cached list.

## Results display

- Cards (responsive grid): name, cuisine, price proxy, distance, optional
  "hours unknown" note, website/phone when present, and a Directions link
  (`directionsUrl` → opens the spot in a maps app).
- Leaflet map below the cards: a marker for the user plus up to 5 result
  markers (popup = name / cuisine / price); map auto-fits to the markers.
  OSM attribution shown.

## States

- **Loading** — spinner/disabled button while fetching.
- **No matches** — friendly message suggesting a wider radius or fewer filters.
- **Error / timeout** — message + "try again" (auto-tries fallback endpoint
  once before showing this).
- **Location denied** — reveal address entry (not an error).

## Testing

Pure functions in `logic.mjs` are covered by `test/logic.test.mjs` using Node's
built-in `node --test` (no dependencies):

- `haversineMeters` — known coordinate pairs within tolerance.
- `formatDistance` — m vs km thresholds, km↔mi conversion, rounding.
- `priceTier` — each amenity → expected tier.
- `matchesCuisine` — token hits, misses, missing-tag exclusion, "Any".
- `matchesDiet` — yes/only match, missing tag, multi-select.
- `decideOpenInclusion` — open / closed / unknown handling.
- `applyFilters` — combined filters on a small fixture set.
- `sampleN` — returns ≤ n, no duplicates, respects an injected seeded `rng`;
  empty/short inputs.
- `normalizeElement` — node vs way (`center`), missing name → null.
- `buildOverpassQuery` — radius/coords substituted, amenity regex present.

Network, geolocation, Leaflet, and opening_hours.js parsing are treated as
trusted boundaries and verified by running the page manually. The open-now
*decision* is testable because parsing (opening_hours.js) is separated from the
include/exclude logic (`decideOpenInclusion`).

## Future (not now)

Favourites/exclude-list, share-a-pick link, ratings via a different source,
"open in N hours", richer price data via a paid API.
