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
  assert.deepEqual(out, [20, 10]);
});
test("sampleN: empty input returns empty", () => {
  assert.deepEqual(logic.sampleN([], 3), []);
});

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
