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
Opening-hours parsing by opening_hours.js (with its SunCalc and i18next
dependencies).
