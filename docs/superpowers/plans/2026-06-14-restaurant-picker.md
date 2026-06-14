# Restaurant Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single static web page that auto-detects the user's location and randomly suggests up to 5 nearby restaurants, filtered by distance, cuisine, price (proxy), open-now, and dietary options, shown as cards plus a map.

**Architecture:** Static site, no build step. All pure logic (distance, filtering, sampling, parsing) lives in `logic.mjs` and is unit-tested with Node's built-in test runner. `ui.mjs` is thin glue: geolocation, Overpass/Nominatim fetches, Leaflet, and DOM rendering — verified by running the page. Data comes live from OpenStreetMap (Overpass API); no key, no billing.

**Tech Stack:** Vanilla JavaScript (ES modules), HTML, CSS. Leaflet + opening_hours.js via CDN. OpenStreetMap Overpass + Nominatim APIs. `node --test` for unit tests (Node 18+).

---

## File structure

```
index.html              markup + inline CSS + CDN <script> tags, loads ui.mjs
logic.mjs               pure, dependency-free, testable functions (the core)
ui.mjs                  controller: geolocation, fetch, filters, Leaflet, rendering
test/logic.test.mjs     node --test suite for logic.mjs
package.json            { "scripts": { "test": "node --test" } }
.gitignore
README.md               how to run and test
```

Responsibilities are split so the deterministic core is fully testable and the I/O glue stays thin. `logic.mjs` never touches the DOM or network; `ui.mjs` imports from it.

### Canonical data shapes (used across tasks — keep names consistent)

Normalized place (from `normalizeElement`, enriched by `ui.mjs`):
```js
{
  id: "node/123",          // `${type}/${id}`
  name: "Trattoria Lina",
  amenity: "restaurant",   // restaurant | fast_food | cafe | bar | pub
  cuisines: ["italian","pizza"], // lowercased tokens from the cuisine tag
  lat: 51.5, lon: -0.12,
  tags: { /* raw OSM tags: opening_hours, website, phone, diet:* ... */ },
  distanceMeters: 612,     // added by ui.mjs (haversine)
  openState: true          // added by ui.mjs: true=open, false=closed, null=unknown
}
```

Filters object (from `readFilters`):
```js
{ priceTiers: [1,2], cuisineKey: "italian", diets: ["vegan"], openNow: true }
// priceTiers [] = any; cuisineKey "any"/"" = any; diets [] = any; openNow false = ignore
```

> **Note for the executor:** the test file imports the whole module namespace
> (`import * as logic from "../logic.mjs"`) on purpose. With named imports, a
> test referencing a not-yet-implemented function would crash the entire file at
> load time (ESM checks named exports statically), breaking the red/green TDD
> loop. Namespace import lets each new test fail in isolation. Do **not** convert
> these to named imports.

---

## Task 1: Scaffold + first function (haversineMeters)

**Files:**
- Create: `package.json`, `.gitignore`, `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "restaurant-picker",
  "version": "1.0.0",
  "private": true,
  "description": "Randomly suggest up to 5 nearby restaurants from OpenStreetMap.",
  "scripts": {
    "test": "node --test"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

```
node_modules/
.DS_Store
Thumbs.db
```

- [ ] **Step 3: Create `logic.mjs` with a placeholder export**

```js
export {};
```

- [ ] **Step 4: Create `test/logic.test.mjs` with the harness and the first failing test**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import * as logic from "../logic.mjs";

test("haversineMeters: ~0 for identical points", () => {
  const p = { lat: 51.5, lon: -0.12 };
  assert.ok(logic.haversineMeters(p, p) < 1);
});

test("haversineMeters: known short distance within tolerance", () => {
  const a = { lat: 51.5033, lon: -0.1196 };
  const b = { lat: 51.5007, lon: -0.1246 };
  const d = logic.haversineMeters(a, b);
  assert.ok(d > 400 && d < 800, `expected ~600m, got ${d}`);
});
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `node --test`
Expected: FAIL — `logic.haversineMeters is not a function`.

- [ ] **Step 6: Implement `haversineMeters` in `logic.mjs`** (replace the placeholder)

```js
export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `node --test`
Expected: PASS — 2 tests passing.

- [ ] **Step 8: Commit**

```bash
git add package.json .gitignore logic.mjs test/logic.test.mjs
git commit -m "feat: scaffold project and add haversineMeters with tests"
```

---

## Task 2: formatDistance

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests to `test/logic.test.mjs`**

```js
test("formatDistance: metres under 1km", () => {
  assert.equal(logic.formatDistance(650, "km"), "650 m");
});
test("formatDistance: km to one decimal", () => {
  assert.equal(logic.formatDistance(1430, "km"), "1.4 km");
});
test("formatDistance: miles to one decimal", () => {
  assert.equal(logic.formatDistance(1609.344, "mi"), "1.0 mi");
});
test("formatDistance: short miles fall back to feet", () => {
  assert.equal(logic.formatDistance(30, "mi"), "98 ft");
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.formatDistance is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function formatDistance(meters, unit) {
  if (unit === "mi") {
    const mi = meters / 1609.344;
    if (mi < 0.1) return `${Math.round(meters / 0.3048)} ft`;
    return `${mi.toFixed(1)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add formatDistance"
```

---

## Task 3: priceTier + directionsUrl

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("priceTier maps amenities to tiers", () => {
  assert.equal(logic.priceTier("fast_food"), 1);
  assert.equal(logic.priceTier("cafe"), 2);
  assert.equal(logic.priceTier("restaurant"), 3);
  assert.equal(logic.priceTier("bar"), 4);
  assert.equal(logic.priceTier("pub"), 4);
});
test("priceTier defaults unknown amenity to 3", () => {
  assert.equal(logic.priceTier("food_court"), 3);
});
test("directionsUrl builds a Google Maps directions url from coords", () => {
  assert.equal(
    logic.directionsUrl({ lat: 1.23, lon: 4.56 }),
    "https://www.google.com/maps/dir/?api=1&destination=1.23,4.56"
  );
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.priceTier is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export const PRICE_TIERS = { fast_food: 1, cafe: 2, restaurant: 3, bar: 4, pub: 4 };

export function priceTier(amenity) {
  return PRICE_TIERS[amenity] ?? 3;
}

export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`;
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add priceTier and directionsUrl"
```

---

## Task 4: CUISINES map + matchesCuisine

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("matchesCuisine: 'any' (or empty) matches everything", () => {
  assert.equal(logic.matchesCuisine([], "any"), true);
  assert.equal(logic.matchesCuisine(["sushi"], "any"), true);
  assert.equal(logic.matchesCuisine(["sushi"], ""), true);
});
test("matchesCuisine: token hit including substring", () => {
  assert.equal(logic.matchesCuisine(["italian", "pizza"], "italian"), true);
  assert.equal(logic.matchesCuisine(["coffee_shop"], "coffee"), true);
});
test("matchesCuisine: miss", () => {
  assert.equal(logic.matchesCuisine(["thai"], "italian"), false);
});
test("matchesCuisine: empty cuisines never matches a specific key", () => {
  assert.equal(logic.matchesCuisine([], "italian"), false);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.matchesCuisine is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export const CUISINES = {
  italian: ["italian", "pizza", "pasta"],
  japanese: ["japanese", "sushi", "ramen"],
  chinese: ["chinese", "dim_sum"],
  indian: ["indian"],
  mexican: ["mexican", "tex-mex", "taco", "burrito"],
  thai: ["thai"],
  korean: ["korean"],
  vietnamese: ["vietnamese", "pho"],
  american: ["american", "burger", "steak_house", "bbq", "barbecue"],
  pizza: ["pizza"],
  coffee: ["coffee_shop", "coffee", "cafe"],
  dessert: ["dessert", "ice_cream", "bakery", "cake"],
  middle_eastern: ["kebab", "turkish", "lebanese", "falafel", "shawarma"],
  seafood: ["seafood", "fish"],
};

export function matchesCuisine(cuisines, key) {
  if (!key || key === "any") return true;
  const tokens = CUISINES[key] || [key];
  return tokens.some((t) => cuisines.some((c) => c.includes(t)));
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add cuisine map and matchesCuisine"
```

---

## Task 5: matchesDiet + decideOpenInclusion

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("matchesDiet: empty selection matches all", () => {
  assert.equal(logic.matchesDiet({}, []), true);
});
test("matchesDiet: 'yes' or 'only' counts as a match", () => {
  assert.equal(logic.matchesDiet({ "diet:vegan": "yes" }, ["vegan"]), true);
  assert.equal(logic.matchesDiet({ "diet:vegan": "only" }, ["vegan"]), true);
});
test("matchesDiet: missing or 'no' fails", () => {
  assert.equal(logic.matchesDiet({}, ["vegan"]), false);
  assert.equal(logic.matchesDiet({ "diet:vegan": "no" }, ["vegan"]), false);
});
test("matchesDiet: requires ALL selected diets", () => {
  assert.equal(logic.matchesDiet({ "diet:vegan": "yes" }, ["vegan", "halal"]), false);
  assert.equal(
    logic.matchesDiet({ "diet:vegan": "yes", "diet:halal": "yes" }, ["vegan", "halal"]),
    true
  );
});
test("decideOpenInclusion: include open and unknown, drop confirmed-closed", () => {
  assert.equal(logic.decideOpenInclusion(true), true);
  assert.equal(logic.decideOpenInclusion(null), true);
  assert.equal(logic.decideOpenInclusion(undefined), true);
  assert.equal(logic.decideOpenInclusion(false), false);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.matchesDiet is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function matchesDiet(tags, diets) {
  return diets.every((d) => {
    const v = tags[`diet:${d}`];
    return v === "yes" || v === "only";
  });
}

export function decideOpenInclusion(isOpenResult) {
  return isOpenResult !== false;
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add matchesDiet and decideOpenInclusion"
```

---

## Task 6: normalizeElement

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("normalizeElement: node with tags", () => {
  const el = {
    type: "node", id: 1, lat: 51.5, lon: -0.1,
    tags: { name: "Pizza Place", amenity: "restaurant", cuisine: "Italian;Pizza" },
  };
  const n = logic.normalizeElement(el);
  assert.equal(n.id, "node/1");
  assert.equal(n.name, "Pizza Place");
  assert.equal(n.amenity, "restaurant");
  assert.deepEqual(n.cuisines, ["italian", "pizza"]);
  assert.equal(n.lat, 51.5);
  assert.equal(n.lon, -0.1);
});
test("normalizeElement: way uses center and tolerates missing cuisine", () => {
  const el = { type: "way", id: 2, center: { lat: 1, lon: 2 }, tags: { name: "Cafe", amenity: "cafe" } };
  const n = logic.normalizeElement(el);
  assert.equal(n.id, "way/2");
  assert.equal(n.lat, 1);
  assert.equal(n.lon, 2);
  assert.deepEqual(n.cuisines, []);
});
test("normalizeElement: drops unnamed or coordinate-less elements", () => {
  assert.equal(logic.normalizeElement({ type: "node", id: 3, lat: 1, lon: 2, tags: {} }), null);
  assert.equal(logic.normalizeElement({ type: "node", id: 4, tags: { name: "X" } }), null);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.normalizeElement is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function normalizeElement(el) {
  const tags = el.tags || {};
  const name = tags.name;
  if (!name) return null;
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  const cuisines = (tags.cuisine || "")
    .toLowerCase()
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  return { id: `${el.type}/${el.id}`, name, amenity: tags.amenity || "", cuisines, lat, lon, tags };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add normalizeElement"
```

---

## Task 7: buildOverpassQuery

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("buildOverpassQuery: contains json, radius, coords, amenity regex, out center", () => {
  const q = logic.buildOverpassQuery(51.5, -0.12, 1500);
  assert.match(q, /\[out:json\]\[timeout:25\];/);
  assert.match(q, /around:1500,51.5,-0.12/);
  assert.match(q, /restaurant\|fast_food\|cafe\|bar\|pub/);
  assert.match(q, /out center tags;/);
});
test("buildOverpassQuery: rounds the radius to an integer", () => {
  assert.match(logic.buildOverpassQuery(0, 0, 1499.7), /around:1500,/);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.buildOverpassQuery is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function buildOverpassQuery(lat, lon, radiusMeters) {
  const r = Math.round(radiusMeters);
  return `[out:json][timeout:25];
nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub)$"](around:${r},${lat},${lon});
out center tags;`;
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add buildOverpassQuery"
```

---

## Task 8: sampleN

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
test("sampleN: returns at most n items", () => {
  assert.equal(logic.sampleN([1, 2, 3, 4, 5], 3).length, 3);
  assert.equal(logic.sampleN([1, 2], 5).length, 2);
});
test("sampleN: returns the same members with no duplicates when n >= length", () => {
  const out = logic.sampleN([1, 2, 3, 4, 5], 5);
  assert.deepEqual([...out].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
});
test("sampleN: does not mutate the input array", () => {
  const input = [1, 2, 3];
  logic.sampleN(input, 2);
  assert.deepEqual(input, [1, 2, 3]);
});
test("sampleN: uses an injected rng deterministically", () => {
  let i = 0;
  const rng = () => [0.99, 0.0, 0.5][i++ % 3];
  const out = logic.sampleN([10, 20, 30], 2, rng);
  assert.equal(out.length, 2);
});
test("sampleN: empty input returns empty", () => {
  assert.deepEqual(logic.sampleN([], 3), []);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.sampleN is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function sampleN(list, n, rng = Math.random) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add sampleN"
```

---

## Task 9: applyFilters (integrates Tasks 3-6)

**Files:**
- Modify: `logic.mjs`, `test/logic.test.mjs`

- [ ] **Step 1: Add failing tests**

```js
const fixturePlaces = [
  { name: "FF", amenity: "fast_food", cuisines: ["burger"], tags: {}, openState: true },
  { name: "Caf", amenity: "cafe", cuisines: ["coffee_shop"], tags: {}, openState: null },
  { name: "Res", amenity: "restaurant", cuisines: ["italian"], tags: { "diet:vegan": "yes" }, openState: false },
  { name: "Bar", amenity: "bar", cuisines: [], tags: {}, openState: true },
];

test("applyFilters: empty filters returns everything", () => {
  assert.equal(logic.applyFilters(fixturePlaces, {}).length, 4);
});
test("applyFilters: price tiers", () => {
  const out = logic.applyFilters(fixturePlaces, { priceTiers: [1, 2] });
  assert.deepEqual(out.map((p) => p.name), ["FF", "Caf"]);
});
test("applyFilters: cuisine", () => {
  const out = logic.applyFilters(fixturePlaces, { cuisineKey: "italian" });
  assert.deepEqual(out.map((p) => p.name), ["Res"]);
});
test("applyFilters: diet", () => {
  const out = logic.applyFilters(fixturePlaces, { diets: ["vegan"] });
  assert.deepEqual(out.map((p) => p.name), ["Res"]);
});
test("applyFilters: open now drops only confirmed-closed", () => {
  const out = logic.applyFilters(fixturePlaces, { openNow: true });
  assert.deepEqual(out.map((p) => p.name), ["FF", "Caf", "Bar"]);
});
test("applyFilters: combined filters", () => {
  const out = logic.applyFilters(fixturePlaces, { priceTiers: [1], cuisineKey: "any", openNow: true });
  assert.deepEqual(out.map((p) => p.name), ["FF"]);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test`
Expected: FAIL — `logic.applyFilters is not a function`.

- [ ] **Step 3: Add the implementation to `logic.mjs`**

```js
export function applyFilters(places, filters) {
  const { priceTiers = [], cuisineKey = "any", diets = [], openNow = false } = filters;
  return places.filter((p) => {
    if (priceTiers.length && !priceTiers.includes(priceTier(p.amenity))) return false;
    if (cuisineKey && cuisineKey !== "any" && !matchesCuisine(p.cuisines, cuisineKey)) return false;
    if (diets.length && !matchesDiet(p.tags, diets)) return false;
    if (openNow && !decideOpenInclusion(p.openState)) return false;
    return true;
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `node --test`
Expected: PASS — all logic tests green.

- [ ] **Step 5: Commit**

```bash
git add logic.mjs test/logic.test.mjs
git commit -m "feat: add applyFilters combining all filters"
```

---

## Task 10: index.html (static markup + CSS)

**Files:**
- Create: `index.html`

- [ ] **Step 1: Create `index.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Restaurant roulette</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    :root { --bg:#f7f7f5; --card:#fff; --ink:#1c1c1a; --muted:#6b6b66; --line:#e3e3df; --accent:#1d6fe0; --accent-bg:#e9f1fd; }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
    main { max-width:760px; margin:0 auto; padding:24px 16px 48px; }
    h1 { font-size:24px; font-weight:600; margin:0 0 4px; }
    .sub { color:var(--muted); margin:0 0 20px; }
    .panel { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px 18px; }
    .loc-row { display:flex; align-items:center; gap:10px; margin-bottom:12px; font-size:14px; color:var(--muted); }
    .loc-row button { margin-left:auto; }
    button { font:inherit; padding:6px 12px; border:1px solid var(--line); background:#fff; border-radius:8px; cursor:pointer; }
    button:hover { border-color:#c9c9c4; }
    button.active { background:var(--accent-bg); border-color:var(--accent); color:var(--accent); }
    #address-row { display:flex; gap:8px; margin-bottom:12px; }
    #address-input { flex:1; padding:8px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; }
    .filter-row { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin:12px 0; }
    .filter-row > label:first-child { min-width:64px; color:var(--muted); font-size:14px; }
    input[type=range] { flex:1; min-width:140px; }
    #distance-out { min-width:60px; font-weight:600; }
    select { padding:7px 10px; border:1px solid var(--line); border-radius:8px; background:#fff; font:inherit; }
    .unit-toggle, .price { display:flex; gap:6px; }
    .price button { min-width:42px; }
    .chk { display:flex; align-items:center; gap:6px; font-size:14px; color:var(--ink); }
    .primary { width:100%; margin-top:6px; padding:11px; font-size:16px; font-weight:600; background:var(--accent); color:#fff; border-color:var(--accent); }
    .primary:hover { background:#185fc4; }
    .primary:disabled { opacity:.6; cursor:default; }
    .status { margin:18px 2px; color:var(--muted); }
    .results-head { display:flex; align-items:center; margin:22px 2px 12px; }
    .results-head span { font-weight:600; }
    .results-head button { margin-left:auto; }
    .cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:12px; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px 16px; }
    .card-top { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
    .card .name { font-weight:600; }
    .card .price { font-weight:600; color:var(--muted); }
    .card .meta { color:var(--muted); font-size:14px; margin-top:3px; }
    .card .dist { font-size:14px; margin-top:8px; color:var(--muted); }
    .card .closed { color:#c0392b; }
    .card .unknown { color:#b8860b; }
    .card .links { margin-top:10px; display:flex; gap:14px; font-size:14px; }
    .card .links a { color:var(--accent); text-decoration:none; }
    #map { height:300px; margin-top:18px; border:1px solid var(--line); border-radius:12px; }
    footer { margin-top:28px; color:var(--muted); font-size:12px; }
    a { color:var(--accent); }
  </style>
</head>
<body>
  <main>
    <h1>Restaurant roulette</h1>
    <p class="sub">Can't decide? Get up to 5 random picks near you.</p>

    <section class="panel">
      <div class="loc-row">
        <span id="loc-status">Detecting your location…</span>
        <button id="use-address" type="button">Enter address instead</button>
      </div>
      <div id="address-row" hidden>
        <input id="address-input" type="text" placeholder="Type an address or area">
        <button id="address-go" type="button">Find</button>
      </div>

      <div class="filter-row">
        <label for="distance">Distance</label>
        <input id="distance" type="range" min="0.5" max="10" step="0.5" value="2">
        <span id="distance-out">2.0 km</span>
        <div class="unit-toggle">
          <button id="unit-km" class="active" type="button">km</button>
          <button id="unit-mi" type="button">mi</button>
        </div>
      </div>

      <div class="filter-row">
        <label for="cuisine">Cuisine</label>
        <select id="cuisine">
          <option value="any">Any cuisine</option>
          <option value="italian">Italian</option>
          <option value="japanese">Japanese</option>
          <option value="chinese">Chinese</option>
          <option value="indian">Indian</option>
          <option value="mexican">Mexican</option>
          <option value="thai">Thai</option>
          <option value="korean">Korean</option>
          <option value="vietnamese">Vietnamese</option>
          <option value="american">American / Burger</option>
          <option value="pizza">Pizza</option>
          <option value="coffee">Coffee / Café</option>
          <option value="dessert">Dessert / Bakery</option>
          <option value="middle_eastern">Middle Eastern</option>
          <option value="seafood">Seafood</option>
        </select>
        <label>Price</label>
        <div id="price" class="price">
          <button data-tier="1" type="button">$</button>
          <button data-tier="2" type="button">$$</button>
          <button data-tier="3" type="button">$$$</button>
          <button data-tier="4" type="button">$$$$</button>
        </div>
      </div>

      <div class="filter-row">
        <label>Options</label>
        <label class="chk"><input type="checkbox" id="open-now"> Open now</label>
        <label class="chk"><input type="checkbox" id="diet-vegetarian"> Vegetarian</label>
        <label class="chk"><input type="checkbox" id="diet-vegan"> Vegan</label>
        <label class="chk"><input type="checkbox" id="diet-halal"> Halal</label>
      </div>

      <button id="surprise" class="primary" type="button">Surprise me</button>
    </section>

    <div id="status" class="status" hidden></div>

    <section id="results-head" class="results-head" hidden>
      <span id="results-count"></span>
      <button id="shuffle" type="button">Shuffle again</button>
    </section>

    <section id="cards" class="cards"></section>
    <div id="map" hidden></div>

    <footer>Data © OpenStreetMap contributors. Geocoding by Nominatim. Price is an approximate venue-type proxy.</footer>
  </main>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="https://unpkg.com/opening_hours@3.8.0/build/opening_hours.min.js"></script>
  <script type="module" src="ui.mjs"></script>
</body>
</html>
```

- [ ] **Step 2: Verify the static page renders**

Run: `python -m http.server 8000` (from the project root), then open `http://localhost:8000`.
Expected: the panel shows the location row, distance slider reading "2.0 km", a km/mi toggle, cuisine dropdown, four price buttons, the option checkboxes, and a blue "Surprise me" button. The browser console will show a 404 for `ui.mjs` — that is expected; it is created in the next task.

- [ ] **Step 3: Commit**

```bash
git add index.html
git commit -m "feat: add static page markup and styles"
```

---

## Task 11: ui.mjs (controller)

**Files:**
- Create: `ui.mjs`

> This module is I/O glue (geolocation, network, Leaflet, DOM). The testable
> logic already lives in `logic.mjs`; this file is verified by running the page
> in Task 12. Create it in full.

- [ ] **Step 1: Create `ui.mjs`**

```js
import {
  buildOverpassQuery, normalizeElement, haversineMeters, formatDistance,
  priceTier, applyFilters, sampleN, directionsUrl,
} from "./logic.mjs";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const state = { location: null, unit: "km", filtered: [], map: null, markers: null };

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function setLocStatus(t) { $("loc-status").textContent = t; }
function showStatus(t, loading) {
  const el = $("status");
  el.hidden = false;
  el.textContent = t;
  $("surprise").disabled = !!loading;
}
function hideStatus() { $("status").hidden = true; $("surprise").disabled = false; }
function hideResults() {
  $("results-head").hidden = true;
  $("cards").innerHTML = "";
  $("map").hidden = true;
}

async function detectLocation() {
  setLocStatus("Detecting your location…");
  try {
    const pos = await new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error("unsupported"));
      navigator.geolocation.getCurrentPosition(res, rej, { timeout: 10000 });
    });
    state.location = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    setLocStatus("Using your current location");
    return true;
  } catch {
    setLocStatus("Couldn't auto-detect — enter an address below.");
    $("address-row").hidden = false;
    return false;
  }
}

async function geocode(query) {
  const url =
    "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" +
    encodeURIComponent(query);
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  const data = await r.json();
  if (!data.length) throw new Error("not found");
  return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
}

function radiusMeters() {
  const v = parseFloat($("distance").value);
  const km = state.unit === "mi" ? v * 1.609344 : v;
  return km * 1000;
}

function readFilters() {
  return {
    priceTiers: [...document.querySelectorAll("#price button.active")].map((b) => Number(b.dataset.tier)),
    cuisineKey: $("cuisine").value,
    diets: ["vegetarian", "vegan", "halal"].filter((d) => $(`diet-${d}`).checked),
    openNow: $("open-now").checked,
  };
}

async function fetchOverpass(query) {
  let lastErr;
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const r = await fetch(ep, { method: "POST", body: query, signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const data = await r.json();
      return data.elements || [];
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("overpass failed");
}

function computeOpenState(place) {
  const oh = place.tags.opening_hours;
  if (!oh || typeof opening_hours === "undefined") return null;
  try {
    return new opening_hours(oh).getState(new Date());
  } catch {
    return null;
  }
}

function cuisineLabel(p) {
  return p.cuisines.length ? p.cuisines[0].replace(/_/g, " ") : "—";
}
function priceLabel(p) { return "$".repeat(priceTier(p.amenity)); }

function renderCards(picks) {
  const wrap = $("cards");
  wrap.innerHTML = "";
  const openNow = $("open-now").checked;
  for (const p of picks) {
    let flag = "";
    if (p.openState === false) flag = ' <span class="closed">closed now</span>';
    else if (p.openState === null && openNow) flag = ' <span class="unknown">hours unknown</span>';
    const site = p.tags.website
      ? ` <a href="${escapeHtml(p.tags.website)}" target="_blank" rel="noopener">Website</a>`
      : "";
    const phone = p.tags.phone || p.tags["contact:phone"];
    const tel = phone ? ` <a href="tel:${escapeHtml(phone)}">Call</a>` : "";
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML =
      `<div class="card-top"><span class="name">${escapeHtml(p.name)}</span>` +
      `<span class="price">${priceLabel(p)}</span></div>` +
      `<div class="meta">${escapeHtml(cuisineLabel(p))} · ${escapeHtml(p.amenity.replace("_", " "))}</div>` +
      `<div class="dist">${formatDistance(p.distanceMeters, state.unit)} away${flag}</div>` +
      `<div class="links"><a href="${directionsUrl(p)}" target="_blank" rel="noopener">Directions</a>${site}${tel}</div>`;
    wrap.appendChild(card);
  }
}

function renderMap(picks) {
  const el = $("map");
  el.hidden = false;
  if (!state.map) {
    state.map = L.map(el);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap contributors",
    }).addTo(state.map);
    state.markers = L.layerGroup().addTo(state.map);
  }
  state.markers.clearLayers();
  const pts = [[state.location.lat, state.location.lon]];
  state.markers.addLayer(L.marker(pts[0]).bindPopup("You are here"));
  for (const p of picks) {
    state.markers.addLayer(
      L.marker([p.lat, p.lon]).bindPopup(
        `<b>${escapeHtml(p.name)}</b><br>${escapeHtml(cuisineLabel(p))} · ${priceLabel(p)}`
      )
    );
    pts.push([p.lat, p.lon]);
  }
  state.map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
  setTimeout(() => state.map.invalidateSize(), 0);
}

function render() {
  const picks = sampleN(state.filtered, 5).sort((a, b) => a.distanceMeters - b.distanceMeters);
  renderCards(picks);
  renderMap(picks);
  $("results-head").hidden = false;
  $("results-count").textContent =
    `${picks.length} pick${picks.length > 1 ? "s" : ""} of ${state.filtered.length} nearby`;
}

async function run() {
  if (!state.location) {
    const ok = await detectLocation();
    if (!ok) return;
  }
  showStatus("Finding restaurants…", true);
  try {
    const elements = await fetchOverpass(
      buildOverpassQuery(state.location.lat, state.location.lon, radiusMeters())
    );
    const places = elements.map(normalizeElement).filter(Boolean);
    for (const p of places) {
      p.distanceMeters = haversineMeters(state.location, p);
      p.openState = computeOpenState(p);
    }
    state.filtered = applyFilters(places, readFilters());
    if (!state.filtered.length) {
      hideResults();
      showStatus("No matches. Try a wider distance or fewer filters.", false);
      return;
    }
    hideStatus();
    render();
  } catch {
    hideResults();
    showStatus("Couldn't reach OpenStreetMap just now. Please try again.", false);
  }
}

function init() {
  const dist = $("distance");
  const out = $("distance-out");
  const updateDist = () => { out.textContent = `${parseFloat(dist.value).toFixed(1)} ${state.unit}`; };
  const setUnit = (u) => {
    state.unit = u;
    $("unit-km").classList.toggle("active", u === "km");
    $("unit-mi").classList.toggle("active", u === "mi");
    updateDist();
  };
  dist.addEventListener("input", updateDist);
  $("unit-km").addEventListener("click", () => setUnit("km"));
  $("unit-mi").addEventListener("click", () => setUnit("mi"));
  document.querySelectorAll("#price button").forEach((b) =>
    b.addEventListener("click", () => b.classList.toggle("active"))
  );
  $("use-address").addEventListener("click", () => { $("address-row").hidden = false; });
  $("address-go").addEventListener("click", async () => {
    const q = $("address-input").value.trim();
    if (!q) return;
    try {
      state.location = await geocode(q);
      setLocStatus(`Using: ${q}`);
      run();
    } catch {
      setLocStatus("Address not found — try another.");
    }
  });
  $("surprise").addEventListener("click", run);
  $("shuffle").addEventListener("click", () => { if (state.filtered.length) render(); });
  updateDist();
  detectLocation();
}

init();
```

- [ ] **Step 2: Smoke-check in the browser**

Run: `python -m http.server 8000`, open `http://localhost:8000`, allow location when prompted, click "Surprise me".
Expected: a status line "Finding restaurants…", then result cards and a map with pins. (Full feature verification is Task 12.) No uncaught console errors.

- [ ] **Step 3: Commit**

```bash
git add ui.mjs
git commit -m "feat: add ui controller wiring location, fetch, filters, cards, map"
```

---

## Task 12: End-to-end manual verification

**Files:** none (verification + any fixes uncovered)

Run `python -m http.server 8000` and open `http://localhost:8000`. Work through
this checklist. If something fails, fix it in `logic.mjs`/`ui.mjs`/`index.html`,
re-run `node --test` (must stay green), and re-verify.

- [ ] **Step 1: Location auto-detect** — On load it asks for location; allowing it sets "Using your current location".
- [ ] **Step 2: Address fallback** — Click "Enter address instead" (or deny location), type a known city/address, click Find → status shows "Using: …" and a search runs.
- [ ] **Step 3: Distance + units** — Move the slider; readout updates. Toggle mi/km; readout unit changes and active button highlights. A wider radius yields more results.
- [ ] **Step 4: Surprise me** — Returns up to 5 cards, each with name, cuisine, price proxy, distance, and a working Directions link (opens Google Maps to the spot). Count line reads "N picks of M nearby".
- [ ] **Step 5: Shuffle again** — Re-rolls a different set from the same results without a new network request (watch the Network tab — no new Overpass call).
- [ ] **Step 6: Cuisine filter** — Pick e.g. Italian; results are limited to matching places (or "No matches" if none tagged).
- [ ] **Step 7: Price filter** — Select `$` only → only fast food; clear → any.
- [ ] **Step 8: Open now** — Enable; confirmed-closed places drop out, "hours unknown" appears on untagged ones.
- [ ] **Step 9: Dietary** — Enable Vegan; only places tagged `diet:vegan=yes/only` remain (coverage varies by area).
- [ ] **Step 10: Map** — Shows your marker plus pins for the picks; popups show name/cuisine/price; view fits all markers.
- [ ] **Step 11: Empty + error states** — Set cuisine to something unlikely nearby with a tiny radius → "No matches" message. (Optional) block the Overpass domains in devtools → friendly error message, button re-enabled.
- [ ] **Step 12: Confirm tests still pass and commit any fixes**

Run: `node --test`
Expected: PASS.

```bash
git add -A
git commit -m "fix: address issues found in end-to-end verification"
```

(If no fixes were needed, skip the commit.)

---

## Task 13: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create `README.md`**

```markdown
# Restaurant roulette

Randomly suggests up to 5 restaurants near you from OpenStreetMap, with filters
for distance, cuisine, price (a venue-type proxy), open-now, and dietary options.
Results show as cards plus a map. No API keys, no accounts, no build step.

## Run it

It must be served over http(s) (browsers block geolocation and ES modules on
`file://`). From the project root:

```
python -m http.server 8000
```

Then open http://localhost:8000 and click "Surprise me". Any static file server
works; it can also be hosted free (e.g. GitHub Pages).

If location auto-detect is blocked, click "Enter address instead" and type a
place — it geocodes via OpenStreetMap Nominatim.

## Test

Pure logic is unit-tested with Node's built-in runner (Node 18+, no install):

```
node --test
```

## Notes

- Price is an approximation derived from venue type ($ fast food → $$$$ bar/pub),
  because OpenStreetMap has no reliable price data.
- Coverage and tags (cuisine, opening hours, diet) vary by area; strict filters
  can thin out results where data is sparse.

## Credits

Data © OpenStreetMap contributors (Overpass API, Nominatim). Maps by Leaflet.
Opening-hours parsing by opening_hours.js.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with run and test instructions"
```

---

## Spec coverage map

| Spec requirement | Task(s) |
|---|---|
| OSM/Overpass data source, query | 7 (`buildOverpassQuery`), 11 (`fetchOverpass`) |
| Geolocation auto-detect + Nominatim fallback | 11 (`detectLocation`, `geocode`) |
| Distance filter + km/mi | 10 (controls), 11 (`radiusMeters`, unit toggle), 2 (`formatDistance`) |
| Cuisine filter (normalized) | 4 (`CUISINES`, `matchesCuisine`), 6 (`normalizeElement` tokenizing) |
| Price proxy ($–$$$$) | 3 (`priceTier`), 9/11 (filter + label) |
| Open-now (opening_hours, keep unknown) | 5 (`decideOpenInclusion`), 11 (`computeOpenState`) |
| Dietary (veg/vegan/halal) | 5 (`matchesDiet`), 10/11 (controls + wiring) |
| Random up to 5 + shuffle again | 8 (`sampleN`), 11 (`render`, shuffle handler) |
| Result cards (name, cuisine, $, distance, directions, site) | 11 (`renderCards`), 3 (`directionsUrl`) |
| Leaflet map with pins | 11 (`renderMap`) |
| Loading / no-match / error states | 11 (`showStatus`, `run`), 12 (verification) |
| Unit tests for pure logic | 1-9 |
| No build, single static site, README | 10, 11, 13 |
```
