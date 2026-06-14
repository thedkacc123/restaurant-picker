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
