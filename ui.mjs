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
const safeHref = (raw) => {
  if (!raw) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
};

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

let toastTimer;
function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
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
  if (!r.ok) throw new Error("Nominatim " + r.status);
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
    const websiteHref = safeHref(p.tags.website);
    const site = websiteHref
      ? ` <a href="${escapeHtml(websiteHref)}" target="_blank" rel="noopener">Website</a>`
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
      `<div class="links"><a href="${directionsUrl(p)}" target="_blank" rel="noopener">Directions</a>${site}${tel}</div>` +
      `<div class="actions">` +
        `<button type="button" class="book" data-name="${escapeHtml(p.name)}">Book now</button>` +
        `<button type="button" class="schedule" data-name="${escapeHtml(p.name)}">Schedule a ride</button>` +
      `</div>`;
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
      $("address-row").hidden = true;
      await run();
    } catch {
      setLocStatus("Address not found — try another.");
    }
  });
  $("surprise").addEventListener("click", run);
  $("shuffle").addEventListener("click", () => { if (state.filtered.length) render(); });
  $("cards").addEventListener("click", (e) => {
    const book = e.target.closest(".book");
    const sched = e.target.closest(".schedule");
    if (book) showToast(`Booking your Zig ride to ${book.dataset.name}…`);
    else if (sched) showToast(`Scheduling your Zig ride to ${sched.dataset.name}…`);
  });
  updateDist();
  detectLocation();
}

init();
