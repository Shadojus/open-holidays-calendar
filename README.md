# `@shadojus/open-holidays-calendar`

**Deterministic Worldwide Public Holidays (Subdivision-Level), School Breaks & Business-Day Calculator** — 100% offline-capable, zero external runtime dependencies (`"dependencies": {}`), available as a Node.js ESM package, REST API server (OpenAPI 3.1.0), CLI, Model Context Protocol (`2024-11-05`) stdio server, and Python stdlib package (`shadojus-holidays-calendar`).

**Live Tool:** <https://open-holidays-calendar.shadojus.com> (part of [shadojus.com/open](https://shadojus.com/open)).

---

## Key Capabilities

1. **Exact Computus & Astronomical Calendar Math (`src/rules.mjs`)**
   - **Meeus/Jones/Butcher Gregorian Easter** (`gregorianEaster(year)`) valid for all Gregorian years (`1583..9999`).
   - **Julian/Orthodox Easter** (`orthodoxEaster(year)`) with secular Julian-to-Gregorian conversion.
   - **Nth-Weekday & Relative Weekday Rules**: `nthWeekdayOfMonth(year, month, weekday, n)` (supporting `1..5` and `-1` for last occurrence), `weekdayBefore`, `weekdayOnOrAfter` (e.g., German *Buß- und Bettag*, Canadian *Victoria Day*, Swedish/Finnish *Midsummer Day*, Swiss *Jeûne genevois*).
   - **Japanese National Holidays**: NAOJ astronomical Vernal/Autumnal Equinox equations, *Happy Monday* system, *Furikae Kyūjitsu* (Sunday substitute holidays), and *Kokumin no Kyūjitsu* (Silver Week Citizens' Holiday bridging).

2. **243 Countries & Territories with 402 Subdivisions (100% Global Coverage)**
   - **All 197 UN & Recognized Sovereign States + 46 Inhabited Territories**: Bundled in compact `data/holidays-world.json.gz` combining 204 Nager.Date countries/territories (verified 2024–2028 snapshots + derived multi-century rules for 1900–2199) and 39 non-Nager sovereign states & territories (`SA`, `AE`, `QA`, `KW`, `OM`, `JO`, `LB`, `IL`, `PS`, `IR`, `AF`, `PK`, `IN`, `LK`, `NP`, `BT`, `MV`, `TH`, `MY`, `MM`, `LA`, `BN`, `TW`, `KP`, `TL`, `AZ`, `UZ`, `TM`, `TJ`, `KG`, `XK`, `MU`, `FJ`, etc.) with Umm-al-Qura/Kuwaiti Hijri, Gauss/Molad Hebrew, and Meeus/Ephemeris Lunisolar calendars and country-specific weekend schedules (`Sat/Sun`, `Fri/Sat`, `Thu/Fri`, `Fri/Sun`).
   - **Germany (`DE`) — All 16 Bundesländer (`DE-BW`..`DE-TH`)**: *Heilige Drei Könige*, *Internationaler Frauentag* (`DE-BE`, `DE-MV`), *Karfreitag*, *Ostersonntag* (`DE-BB`), *Ostermontag*, *Tag der Arbeit*, *Christi Himmelfahrt*, *Pfingstsonntag* (`DE-BB`), *Pfingstmontag*, *Fronleichnam*, *Mariä Himmelfahrt*, *Weltkindertag* (`DE-TH`), *Tag der Deutschen Einheit*, *Reformationstag* (including 2017 nationwide anniversary), *Allerheiligen*, *Buß- und Bettag* (`DE-SN`), *1. & 2. Weihnachtstag*.
   - **Austria (`AT`) — All 9 Bundesländer (`AT-1`..`AT-9`)** with the statutory days off (state patron days such as *Leopolditag* are school-free only and therefore not listed).
   - **Switzerland (`CH`) — All 26 Cantons (`CH-ZH`, `CH-BE`, `CH-GE`, `CH-TI`, `CH-VD`, etc.)** including *Berchtoldstag*, *Auffahrt*, *Bundesfeiertag*, *Jeûne genevois*, *Lundi du Jeûne fédéral*, *Fronleichnam*, *Allerheiligen*, *Restauration de la République*.
   - **School holidays**: Bundled offline for all 16 German Bundesländer for 2026 and 2027 (official KMK tables), plus Vienna and Zurich for 2026. With `live: true` the package asks `openholidaysapi.org` (36 countries) or, for a German state, `ferien-api.de`. Where no dates are known, the result is an empty list; nothing is estimated.

3. **Working-Day & SLA Calculator (`src/index.mjs`)**
   - `holidaysForYear(country, { year, subdivision })` — `year` defaults to the current year everywhere; valid years are 1900–2199, anything else is rejected with an error.
   - `isHoliday(date, country, { subdivision })`
   - `isBusinessDay(date, country, { subdivision, weekend })`
   - `nextBusinessDay(date, country, { subdivision, includeToday })`
   - `addBusinessDays(date, days, country, { subdivision })`
   - `businessDaysBetween(startDate, endDate, country, { subdivision, inclusive })`
   - `subdivisionMatrix(country, year)` — which holiday applies in which subdivision.
   - `schoolHolidays({ country, subdivision, year })` & `fetchSchoolHolidays({ country, subdivision, year, live })` with the bundled windows (`data/seed.json`) and optional live HTTPS lookups restricted to an allowlist of three hosts. Without `subdivision` all regions of the country are returned; each window names its region in `subdivision` (`null` means nationwide).

---

## Quickstart

### Node.js ESM

```js
import {
  holidaysForYear,
  isHoliday,
  isBusinessDay,
  nextBusinessDay,
  addBusinessDays,
  businessDaysBetween,
  schoolHolidays,
  gregorianEaster,
  orthodoxEaster
} from '@shadojus/open-holidays-calendar';

console.log(gregorianEaster(2026)); // "2026-04-05"
console.log(orthodoxEaster(2026));  // "2026-04-12"

const bavariaHolidays = holidaysForYear('DE', { year: 2026, subdivision: 'DE-BY' });
console.log(`Bavaria has ${bavariaHolidays.length} statutory holidays in 2026.`);

console.log(isHoliday('2026-06-04', 'DE', { subdivision: 'DE-BY' }));
// -> { date: '2026-06-04', name: 'Corpus Christi', localName: 'Fronleichnam', ... }

console.log(addBusinessDays('2026-04-02', 1, 'DE')); // "2026-04-07" (skips Good Friday..Easter Monday)
console.log(businessDaysBetween('2026-04-01', '2026-04-10', 'DE', { subdivision: 'DE-BY' }));
```

### Command-Line Interface (CLI)

```bash
# List all 243 supported countries and subdivision counts
node src/cli.mjs countries

# Statutory holidays for Saxony (DE-SN) in 2026
node src/cli.mjs holidays DE 2026 --subdivision DE-SN

# Check a specific date
node src/cli.mjs check 2026-11-18 DE --subdivision DE-SN --json

# Calculate net business days between two dates
node src/cli.mjs between 2026-04-01 2026-04-10 DE --subdivision DE-BY

# Add 10 working days for an SLA deadline
node src/cli.mjs add 2026-12-18 10 DE --subdivision DE-BY

# Retrieve school holiday windows (omit --subdivision for all regions)
node src/cli.mjs school --country DE --subdivision DE-BY --year 2027

# Which holiday applies in which subdivision
node src/cli.mjs matrix DE 2026
```

### HTTP REST API Server (OpenAPI 3.1.0)

```bash
PORT=3000 node src/server.mjs
```

The server binds to `127.0.0.1` by default. Set `HOST=0.0.0.0` (or `--host` on the CLI) only when it should be reachable from other machines, and put a TLS reverse proxy in front.

- `GET /health` — Service health check
- `GET /openapi.json` — OpenAPI 3.1.0 specification
- `GET /v1/countries` — Supported countries, subdivisions, and statutory sources
- `GET /v1/holidays/:country/:year?subdivision=DE-BY` — Public holidays with SHA-256 `ETag` & `304 Not Modified`
- `GET /v1/check?date=2026-06-04&country=DE&subdivision=DE-BY` — Holiday/weekend/business-day check
- `GET /v1/business-days/between?startDate=2026-04-01&endDate=2026-04-10&country=DE&subdivision=DE-BY`
- `GET /v1/business-days/add?date=2026-04-02&days=5&country=DE&subdivision=DE-BY`
- `GET /v1/school-holidays?country=DE&subdivision=DE-BY&year=2026`
- `GET /v1/matrix?country=DE&year=2026` — Holiday-by-subdivision matrix

An invalid year, date or subdivision is answered with `400` and a message; `year` may be omitted and then means the current year.

### Model Context Protocol (MCP `2024-11-05`)

```bash
node src/cli.mjs --mcp
```

Exposes tools `list_countries`, `holidays_for_year`, `check_date`, `business_days_between`, `add_business_days`, `school_holidays`, `computus_easter`, and `subdivision_matrix` over JSON-RPC 2.0 stdio.

### Python Package (`shadojus-holidays-calendar`)

See [`python/README.md`](python/README.md) for the zero-dependency Python stdlib library and CLI.

---

## Installation & Security

Install from this repository. The package is not published on npm or PyPI, so do not install a package of the same name from a registry. Please report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md).

---

## Testing & Verification

```bash
node tools/build-data.mjs --check
node tools/build-docs-data.mjs --check
node --test test/contract.test.mjs
python -m unittest discover -s python/tests -p "test_*.py"
```

The static page in `docs/` reads `docs/data.js`, which `tools/build-docs-data.mjs` generates from the engine, so it cannot drift from the package. Changes are listed in [`CHANGELOG.md`](CHANGELOG.md).

## Data Sources & Accuracy

All sources and their licenses are listed in [`data/SOURCES.json`](data/SOURCES.json).

- `data/holidays-world.json.gz`: worldwide base catalog, derived from Nager.Date (MIT), extended by rules.
- `data/holiday-corrections.json`: hand-checked rule corrections with a reason per removal.
- `data/holiday-dates.json`: dated national and regional days for 2025-2030, from [python-holidays](https://github.com/vacanza/holidays) (MIT, © Vacanza Team and individual contributors). Rebuild with `tools/build-cross-check.mjs` (second opinion from [date-holidays](https://github.com/commenthol/date-holidays), build time only) and `tools/build-holiday-dates.py`.
- `data/seed.json`: school holidays. Germany 2026–2027 from the official [KMK tables](https://www.kmk.org/service/ferien.html), Vienna and Zurich 2026 from the school authorities. Single movable days set by individual schools are not included.
- Live lookups (never bundled): [Nager.Date](https://date.nager.at) (MIT), [ferien-api.de](https://ferien-api.de) (MIT), [OpenHolidays API](https://www.openholidaysapi.org) (**ODbL-1.0**: results fetched from there keep that licence and need attribution).

**Which days count (2025–2030):** every nationwide day the reference lists as a public holiday is included. A day from the base catalog that the reference does not list as public stays only if it is a general day off (bank, government, customary) and a second source confirms it; days of single faith communities and days the reference moves to another date are dropped. Germany, Austria and Ukraine follow their own statutory rules.

Days that depend on the sighting of the moon are marked `estimated` or `hijri` in `rule` and can move by a day. Outside 2025-2030 only the rules apply, so moving feasts and regional days are less complete there. A nationwide day that some regions do not observe lists them in `exceptSubdivisions`. Always confirm legally relevant dates with the responsible authority.

## License

MIT © shadojus
