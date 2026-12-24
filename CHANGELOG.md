# Changelog

## 1.1.0

Review of the whole package for inconsistencies between its surfaces and data.

### Data
- National holidays 2025–2030 follow one documented policy (see README, "Which days count"). Compared with python-holidays 0.111, weekday days off that were missing went from about 1,400 to 1; 192 of 243 countries now match the reference exactly, the rest keep additional confirmed bank or customary days.
- School holidays for Germany now cover 2026 and 2027 for all 16 Bundesländer, taken from the official KMK tables (192 bundled windows instead of 83). Fixed the 2026 autumn break of Mecklenburg-Vorpommern.
- `data/SOURCES.json`: OpenHolidays API is ODbL-1.0 and live only; KMK and the second-opinion source are listed.
- New `tools/build-cross-check.mjs` makes the second-opinion input reproducible.

### Behaviour
- One version number (1.1.0) on every surface; it used to be 1.0.0 or 2.0.0 depending on where you asked.
- `year` defaults to the current year instead of a hard-coded 2026 and is validated (1900–2199) on every surface. An invalid year is an error (REST: 400).
- School holidays without a subdivision return all regions of the country instead of silently returning Bavaria. Each window carries its region; `subdivision: null` means nationwide. Invented codes such as `FR-ALL` are gone.
- `check` returns the same fields (`dayOfWeek`, `isWeekend`, ...) on REST, MCP and both CLIs.
- Business-day functions reject non-integer day counts and invalid weekend definitions instead of guessing.
- Holiday lists are sorted the same way in Node.js and Python, independent of the system locale.

### Added
- CLI command `matrix`, exports `VERSION`, `MIN_YEAR`, `MAX_YEAR`, `resolveYear` (Python: `resolve_year`), complete TypeScript declarations.
- `docs/` explorer now shows engine output (`tools/build-docs-data.mjs`) instead of a separate simplified rule set with sample school holidays.
- CI runs on every push to `main` and on pull requests.

### Migration
- Code that relied on the implicit year 2026 must pass `year`.
- Code that called school holidays for `DE` without a subdivision and expected Bavaria must pass `DE-BY`.
