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
   - **36 Live School-Holiday Countries**: Official school vacation schedules via `openholidaysapi.org` (and `ferien-api.de` for Germany) plus bundled offline KMK seed. Where no dates are known, the result is an empty list.

3. **Working-Day & SLA Calculator (`src/index.mjs`)**
   - `holidaysForYear(country, { year, subdivision })`
   - `isHoliday(date, country, { subdivision })`
   - `isBusinessDay(date, country, { subdivision, weekend })`
   - `nextBusinessDay(date, country, { subdivision, includeToday })`
   - `addBusinessDays(date, days, country, { subdivision })`
   - `businessDaysBetween(startDate, endDate, country, { subdivision, inclusive })`
   - `schoolHolidays({ country, subdivision, year })` & `fetchSchoolHolidays({ country, subdivision, year, live })` with bundled KMK school break windows (`data/seed.json`) and allowlisted live HTTPS refresh from `https://ferien-api.de/api/v1/holidays/{state}/{year}`.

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

# Retrieve school holiday windows
node src/cli.mjs school --country DE --subdivision DE-BY --year 2026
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
node --test test/contract.test.mjs
python -m unittest discover -s python/tests -p "test_*.py"
```

## Data Sources & Accuracy

All sources and their licenses are listed in [`data/SOURCES.json`](data/SOURCES.json).

- `data/holidays-world.json.gz`: worldwide base catalog, derived from Nager.Date (MIT), extended by rules.
- `data/holiday-corrections.json`: hand-checked rule corrections with a reason per removal.
- `data/holiday-dates.json`: dated national and regional days for 2025-2030, from [python-holidays](https://github.com/vacanza/holidays) (MIT, © Vacanza Team and individual contributors). Rebuild with `tools/build-holiday-dates.py`.

Days that depend on the sighting of the moon are marked `estimated` or `hijri` in `rule` and can move by a day. Outside 2025-2030 only the rules apply, so moving feasts and regional days are less complete there. A nationwide day that some regions do not observe lists them in `exceptSubdivisions`. Always confirm legally relevant dates with the responsible authority.

## License

MIT © shadojus
