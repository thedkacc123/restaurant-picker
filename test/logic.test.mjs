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
