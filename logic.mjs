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

export function formatDistance(meters, unit) {
  if (unit === "mi") {
    const mi = meters / 1609.344;
    if (mi < 0.1) return `${Math.round(meters / 0.3048)} ft`;
    return `${mi.toFixed(1)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export const PRICE_TIERS = { fast_food: 1, cafe: 2, restaurant: 3, bar: 4, pub: 4 };

export function priceTier(amenity) {
  return PRICE_TIERS[amenity] ?? 3;
}

export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`;
}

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

export function matchesDiet(tags, diets) {
  return diets.every((d) => {
    const v = tags[`diet:${d}`];
    return v === "yes" || v === "only";
  });
}

export function decideOpenInclusion(isOpenResult) {
  return isOpenResult !== false;
}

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

export function buildOverpassQuery(lat, lon, radiusMeters) {
  const r = Math.round(radiusMeters);
  return `[out:json][timeout:25];
nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub)$"](around:${r},${lat},${lon});
out center tags;`;
}

export function sampleN(list, n, rng = Math.random) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}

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
