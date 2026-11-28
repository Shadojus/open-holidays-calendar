/**
 * @shadojus/open-holidays-calendar — Core Public Holidays, School Breaks & Business-Day Engine
 * 100% offline-capable, zero-dependency pure ESM.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COUNTRY_CATALOG,
  formatIsoDate,
  parseIsoDate,
  addCalendarDays,
  dayOfWeek,
  gregorianEaster,
  orthodoxEaster,
  nthWeekdayOfMonth,
  weekdayBefore,
  weekdayOnOrAfter,
  japaneseVernalEquinox,
  japaneseAutumnalEquinox,
  normalizeLocation,
  generateCountryHolidays
} from './rules.mjs';

export {
  COUNTRY_CATALOG,
  formatIsoDate,
  parseIsoDate,
  addCalendarDays,
  dayOfWeek,
  gregorianEaster,
  orthodoxEaster,
  nthWeekdayOfMonth,
  weekdayBefore,
  weekdayOnOrAfter,
  japaneseVernalEquinox,
  japaneseAutumnalEquinox,
  normalizeLocation,
  generateCountryHolidays
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SEED_PATH = path.join(DATA_DIR, 'seed.json');
const SOURCES_PATH = path.join(DATA_DIR, 'SOURCES.json');

export const ALLOWED_LIVE_HOSTS = Object.freeze([
  'ferien-api.de',
  'openholidaysapi.org'
]);

let _seedCache = null;
let _sourcesCache = null;
const _yearHolidayCache = new Map();

/**
 * Load bundled data/seed.json once.
 */
export function loadSeedData() {
  if (!_seedCache) {
    _seedCache = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
  }
  return _seedCache;
}

/**
 * Load bundled data/SOURCES.json once.
 */
export function listSources() {
  if (!_sourcesCache) {
    _sourcesCache = JSON.parse(fs.readFileSync(SOURCES_PATH, 'utf8'));
  }
  return _sourcesCache.sources;
}

/**
 * Validate that a live URL uses HTTPS and targets an allowlisted host.
 * @param {string | URL} inputUrl
 * @returns {URL}
 */
export function assertAllowedUrl(inputUrl) {
  const parsed = inputUrl instanceof URL ? inputUrl : new URL(String(inputUrl));
  if (parsed.protocol !== 'https:') {
    throw new Error(`Security policy violation: only HTTPS URLs are allowed (got ${parsed.protocol})`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_LIVE_HOSTS.includes(host)) {
    throw new Error(
      `Security policy violation: host "${host}" is not in ALLOWED_LIVE_HOSTS (${ALLOWED_LIVE_HOSTS.join(', ')})`
    );
  }
  return parsed;
}

/**
 * Return metadata for all supported countries and their subdivisions.
 * @returns {Array<object>}
 */
export function listCountries() {
  return Object.values(COUNTRY_CATALOG).map((c) => ({
    code: c.code,
    name: c.name,
    localName: c.localName,
    region: c.region,
    weekend: [...c.weekend],
    subdivisionCount: Object.keys(c.subdivisions).length,
    subdivisions: { ...c.subdivisions }
  }));
}

/**
 * Compute statutory public holidays for a country (and optional subdivision) in a given year.
 * @param {string} countryInput Country code (e.g. 'DE', 'US', 'GB-ENG')
 * @param {object | number} [options] `{ year?: number, subdivision?: string, includeRegionalAll?: boolean }` or numeric year
 * @returns {Array<object>}
 */
export function holidaysForYear(countryInput, options = {}) {
  const opts = typeof options === 'number' ? { year: options } : options || {};
  const year = opts.year !== undefined ? Math.trunc(Number(opts.year)) : 2026;
  const { country, subdivision } = normalizeLocation(countryInput, opts.subdivision || null);
  const includeRegionalAll = Boolean(opts.includeRegionalAll);

  const cacheKey = `${country}:${year}`;
  let rawHolidays = _yearHolidayCache.get(cacheKey);
  if (!rawHolidays) {
    rawHolidays = generateCountryHolidays(country, year);
    _yearHolidayCache.set(cacheKey, rawHolidays);
  }

  const filtered = [];
  for (const h of rawHolidays) {
    if (h.nationwide) {
      filtered.push({
        date: h.date,
        name: h.name,
        localName: h.localName,
        country,
        subdivision: subdivision || null,
        subdivisions: null,
        nationwide: true,
        type: h.type,
        rule: h.rule
      });
    } else if (subdivision) {
      if (Array.isArray(h.subdivisions) && h.subdivisions.includes(subdivision)) {
        filtered.push({
          date: h.date,
          name: h.name,
          localName: h.localName,
          country,
          subdivision,
          subdivisions: [...h.subdivisions],
          nationwide: false,
          type: h.type,
          rule: h.rule
        });
      }
    } else if (includeRegionalAll) {
      filtered.push({
        date: h.date,
        name: h.name,
        localName: h.localName,
        country,
        subdivision: null,
        subdivisions: [...h.subdivisions],
        nationwide: false,
        type: h.type,
        rule: h.rule
      });
    }
  }

  return filtered;
}

/**
 * Check whether a given date is a public holiday in the country (and optional subdivision).
 * Returns the holiday object if it is a holiday, or null otherwise.
 * @param {string | Date} dateInput
 * @param {string} countryInput
 * @param {object} [options] `{ subdivision?: string }`
 * @returns {object | null}
 */
export function isHoliday(dateInput, countryInput, options = {}) {
  const { year, iso } = parseIsoDate(dateInput);
  const { country, subdivision } = normalizeLocation(countryInput, options?.subdivision || null);
  const holidays = holidaysForYear(country, { year, subdivision });
  return holidays.find((h) => h.date === iso) || null;
}

/**
 * Determine if a given date is a business day (neither a weekend day nor a public holiday).
 * @param {string | Date} dateInput
 * @param {string} countryInput
 * @param {object} [options] `{ subdivision?: string, weekend?: number[] }`
 * @returns {boolean}
 */
export function isBusinessDay(dateInput, countryInput, options = {}) {
  const { iso } = parseIsoDate(dateInput);
  const { country, subdivision } = normalizeLocation(countryInput, options?.subdivision || null);
  const weekend = Array.isArray(options?.weekend)
    ? options.weekend
    : COUNTRY_CATALOG[country].weekend;
  const dow = dayOfWeek(iso);
  if (weekend.includes(dow)) {
    return false;
  }
  const holiday = isHoliday(iso, country, { subdivision });
  return holiday === null;
}

/**
 * Return the next business day strictly after `dateInput` (or on/after if `options.includeToday` is true).
 * @param {string | Date} dateInput
 * @param {string} countryInput
 * @param {object} [options] `{ subdivision?: string, weekend?: number[], includeToday?: boolean }`
 * @returns {string} ISO date YYYY-MM-DD
 */
export function nextBusinessDay(dateInput, countryInput, options = {}) {
  const { iso } = parseIsoDate(dateInput);
  const { country, subdivision } = normalizeLocation(countryInput, options?.subdivision || null);
  let cursor = options?.includeToday ? iso : addCalendarDays(iso, 1);
  for (let i = 0; i < 366; i++) {
    if (isBusinessDay(cursor, country, { subdivision, weekend: options?.weekend })) {
      return cursor;
    }
    cursor = addCalendarDays(cursor, 1);
  }
  throw new Error(`Unable to resolve next business day within 366 days from ${iso}`);
}

/**
 * Add (or subtract) N business days to/from a start date.
 * - If `days === 0`, returns `startDate` if it is a business day, or the next business day.
 * - If `days > 0`, advances N business days forward.
 * - If `days < 0`, steps |N| business days backward.
 * @param {string | Date} dateInput
 * @param {number} days
 * @param {string} countryInput
 * @param {object} [options] `{ subdivision?: string, weekend?: number[] }`
 * @returns {string} ISO date YYYY-MM-DD
 */
export function addBusinessDays(dateInput, days, countryInput, options = {}) {
  const { iso } = parseIsoDate(dateInput);
  const offset = Math.trunc(Number(days));
  if (!Number.isFinite(offset)) {
    throw new TypeError(`Expected integer business days offset, got ${days}`);
  }
  const { country, subdivision } = normalizeLocation(countryInput, options?.subdivision || null);

  if (offset === 0) {
    return isBusinessDay(iso, country, { subdivision, weekend: options?.weekend })
      ? iso
      : nextBusinessDay(iso, country, { subdivision, weekend: options?.weekend });
  }

  const step = offset > 0 ? 1 : -1;
  let remaining = Math.abs(offset);
  let cursor = iso;

  while (remaining > 0) {
    cursor = addCalendarDays(cursor, step);
    if (isBusinessDay(cursor, country, { subdivision, weekend: options?.weekend })) {
      remaining--;
    }
  }
  return cursor;
}

/**
 * Count business days, weekend days, and statutory holidays between startDate and endDate.
 * By default, counts [startDate, endDate] inclusive when `inclusive: true`, or [startDate, endDate) when `inclusive: false`.
 * Default is `inclusive: false` if startDate === endDate returns 0, or standard SLA working day count;
 * wait: we also expose both `businessDays` (startDate..endDate exclusive of endDate by default or configurable via `inclusive`)
 * and full day breakdown! Let's make `inclusive` default to `false` when computing standard date diffs (or `true` when specified),
 * and let's inspect how callers use `businessDaysBetween`.
 * Actually, let's check standard conventions:
 * If someone calls `businessDaysBetween('2026-04-01', '2026-04-10', 'DE', { subdivision: 'DE-BY' })`:
 * Let's support `inclusive` option (default `false` for date-difference `[start, end)` semantics, or `true` for inclusive `[start, end]` range),
 * AND include `inclusiveBusinessDays` and `exclusiveBusinessDays` in the returned summary so both are always available!
 * @param {string | Date} startDateInput
 * @param {string | Date} endDateInput
 * @param {string} countryInput
 * @param {object} [options] `{ subdivision?: string, weekend?: number[], inclusive?: boolean }`
 * @returns {object}
 */
export function businessDaysBetween(startDateInput, endDateInput, countryInput, options = {}) {
  const start = parseIsoDate(startDateInput).iso;
  const end = parseIsoDate(endDateInput).iso;
  const { country, subdivision } = normalizeLocation(countryInput, options?.subdivision || null);
  const weekend = Array.isArray(options?.weekend)
    ? options.weekend
    : COUNTRY_CATALOG[country].weekend;
  const inclusive = options?.inclusive !== undefined ? Boolean(options.inclusive) : false;

  if (start === end && !inclusive) {
    return {
      startDate: start,
      endDate: end,
      country,
      subdivision,
      inclusive: false,
      direction: 1,
      businessDays: 0,
      inclusiveBusinessDays: isBusinessDay(start, country, { subdivision, weekend }) ? 1 : 0,
      exclusiveBusinessDays: 0,
      calendarDays: 0,
      weekendDays: 0,
      holidayDays: 0,
      excludedHolidays: []
    };
  }

  const forward = start <= end;
  const low = forward ? start : end;
  const high = forward ? end : start;
  const sign = forward ? 1 : -1;

  // Build holiday lookup map for all years spanned
  const lowYear = Number(low.slice(0, 4));
  const highYear = Number(high.slice(0, 4));
  const holidayMap = new Map();
  for (let y = lowYear; y <= highYear; y++) {
    for (const h of holidaysForYear(country, { year: y, subdivision })) {
      holidayMap.set(h.date, h);
    }
  }

  let calendarDays = 0;
  let weekendDays = 0;
  let holidayDays = 0;
  let workingDays = 0;
  const excludedHolidays = [];

  let cursor = low;
  while (inclusive ? cursor <= high : cursor < high) {
    calendarDays++;
    const dow = dayOfWeek(cursor);
    const isWknd = weekend.includes(dow);
    const hol = holidayMap.get(cursor) || null;
    if (isWknd) {
      weekendDays++;
    } else if (hol) {
      holidayDays++;
      excludedHolidays.push({
        date: hol.date,
        name: hol.name,
        localName: hol.localName,
        rule: hol.rule
      });
    } else {
      workingDays++;
    }
    cursor = addCalendarDays(cursor, 1);
  }

  // Also compute inclusive total for convenience
  const highIsBiz = isBusinessDay(high, country, { subdivision, weekend });
  const inclusiveBusinessDays = inclusive ? workingDays : workingDays + (highIsBiz ? 1 : 0);
  const exclusiveBusinessDays = inclusive ? Math.max(0, workingDays - (highIsBiz ? 1 : 0)) : workingDays;

  return {
    startDate: start,
    endDate: end,
    country,
    subdivision,
    inclusive,
    direction: sign,
    businessDays: sign * workingDays,
    inclusiveBusinessDays: sign * inclusiveBusinessDays,
    exclusiveBusinessDays: sign * exclusiveBusinessDays,
    calendarDays: sign * calendarDays,
    weekendDays,
    holidayDays,
    excludedHolidays
  };
}

/**
 * Compare statutory holidays across all subdivisions of a country (e.g. all 16 German Bundesländer).
 * @param {string} [countryInput='DE']
 * @param {number} [year=2026]
 * @returns {object}
 */
export function subdivisionMatrix(countryInput = 'DE', year = 2026) {
  const { country } = normalizeLocation(countryInput);
  const Y = Math.trunc(Number(year));
  const info = COUNTRY_CATALOG[country];
  const subCodes = Object.keys(info.subdivisions);
  const allHolidays = generateCountryHolidays(country, Y);

  const rows = allHolidays.map((h) => {
    const applicability = {};
    for (const sub of subCodes) {
      applicability[sub] = h.nationwide || (Array.isArray(h.subdivisions) && h.subdivisions.includes(sub));
    }
    return {
      date: h.date,
      name: h.name,
      localName: h.localName,
      nationwide: h.nationwide,
      rule: h.rule,
      applicability
    };
  });

  const totalsBySubdivision = {};
  for (const sub of subCodes) {
    totalsBySubdivision[sub] = rows.filter((r) => r.applicability[sub]).length;
  }

  return {
    country,
    year: Y,
    subdivisions: { ...info.subdivisions },
    totalsBySubdivision,
    holidays: rows
  };
}

/**
 * Normalize raw ferien-api.de response array into canonical school holiday records.
 * @param {Array<object>} payload
 * @param {string} country
 * @param {string | null} subdivision
 * @param {number} year
 * @returns {Array<object>}
 */
export function normalizeFerienApiPayload(payload, country = 'DE', subdivision = null, year = 2026) {
  if (!Array.isArray(payload)) {
    throw new TypeError('Expected ferien-api.de response to be a JSON array');
  }
  return payload.map((item) => {
    const stateCode = item.stateCode ? `DE-${String(item.stateCode).toUpperCase()}` : subdivision;
    const startRaw = String(item.start || item.startDate || '').slice(0, 10);
    const endRaw = String(item.end || item.endDate || '').slice(0, 10);
    const rawName = String(item.name || 'Schulferien');
    const prettyName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    return {
      country,
      subdivision: stateCode,
      year: Number(item.year || year),
      name: prettyName,
      localName: prettyName.split(' ')[0],
      startDate: startRaw,
      endDate: endRaw,
      source: 'ferien-api.de'
    };
  });
}

/**
 * Synthesize deterministic school holiday windows when a year outside the seed is requested offline.
 */
function synthesizeSchoolHolidays(country, subdivision, year) {
  const easter = gregorianEaster(year);
  const subCode = subdivision || (country === 'DE' ? 'DE-BY' : `${country}-ALL`);
  return [
    {
      country,
      subdivision: subCode,
      year,
      name: `Osterferien (${subCode})`,
      localName: 'Osterferien',
      startDate: addCalendarDays(easter, -6),
      endDate: addCalendarDays(easter, 5),
      source: 'deterministic-fallback'
    },
    {
      country,
      subdivision: subCode,
      year,
      name: `Sommerferien (${subCode})`,
      localName: 'Sommerferien',
      startDate: formatIsoDate(year, 7, 15),
      endDate: formatIsoDate(year, 8, 25),
      source: 'deterministic-fallback'
    },
    {
      country,
      subdivision: subCode,
      year,
      name: `Herbstferien (${subCode})`,
      localName: 'Herbstferien',
      startDate: formatIsoDate(year, 10, 19),
      endDate: formatIsoDate(year, 10, 30),
      source: 'deterministic-fallback'
    },
    {
      country,
      subdivision: subCode,
      year,
      name: `Weihnachtsferien (${subCode})`,
      localName: 'Weihnachtsferien',
      startDate: formatIsoDate(year, 12, 23),
      endDate: formatIsoDate(year + 1, 1, 5),
      source: 'deterministic-fallback'
    }
  ];
}

/**
 * Normalize raw openholidaysapi.org SchoolHolidays or PublicHolidays JSON array.
 * @param {Array<object>} payload
 * @param {string} country
 * @param {string | null} subdivision
 * @param {number} year
 * @returns {Array<object>}
 */
export function normalizeOpenHolidaysPayload(payload, country = 'DE', subdivision = null, year = 2026) {
  if (!Array.isArray(payload)) {
    throw new TypeError('Expected openholidaysapi.org response to be a JSON array');
  }
  const results = [];
  for (const item of payload) {
    if (!item || typeof item !== 'object') continue;
    const subs = Array.isArray(item.subdivisions)
      ? item.subdivisions.map((s) => s?.code).filter(Boolean)
      : [];
    if (subdivision && !item.nationwide && subs.length > 0 && !subs.includes(subdivision)) {
      continue;
    }
    const startRaw = String(item.startDate || item.start || '').slice(0, 10);
    const endRaw = String(item.endDate || item.end || startRaw).slice(0, 10);
    let nameText = 'School Holiday';
    if (Array.isArray(item.name) && item.name.length > 0) {
      const enEntry = item.name.find((n) => n?.language === 'EN') || item.name[0];
      const localEntry = item.name.find((n) => n?.language === country) || item.name[0];
      nameText = String(enEntry?.text || localEntry?.text || nameText);
      const localText = String(localEntry?.text || nameText);
      results.push({
        country,
        subdivision: subdivision || subs[0] || `${country}-ALL`,
        year: Number(startRaw.slice(0, 4) || year),
        name: nameText,
        localName: localText,
        startDate: startRaw,
        endDate: endRaw,
        nationwide: Boolean(item.nationwide),
        source: 'openholidaysapi.org'
      });
    } else {
      const rawName = String(item.name || 'School Holiday');
      results.push({
        country,
        subdivision: subdivision || subs[0] || `${country}-ALL`,
        year: Number(startRaw.slice(0, 4) || year),
        name: rawName,
        localName: rawName,
        startDate: startRaw,
        endDate: endRaw,
        nationwide: Boolean(item.nationwide),
        source: 'openholidaysapi.org'
      });
    }
  }
  return results;
}

/**
 * Fetch live school or public holidays from allowlisted `https://openholidaysapi.org/{SchoolHolidays|PublicHolidays}`.
 * @param {object} [options] `{ type?: 'SchoolHolidays' | 'PublicHolidays', country?: string, subdivision?: string | null, year?: number, languageIsoCode?: string, fetchImpl?: Function, timeoutMs?: number }`
 * @returns {Promise<Array<object>>}
 */
export async function fetchOpenHolidaysLive(options = {}) {
  const endpoint = options.type === 'PublicHolidays' ? 'PublicHolidays' : 'SchoolHolidays';
  const { country, subdivision } = normalizeLocation(
    options.country || 'DE',
    options.subdivision || null
  );
  const year = options.year !== undefined ? Math.trunc(Number(options.year)) : 2026;
  const lang = String(options.languageIsoCode || 'EN').toUpperCase();
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('No fetch implementation available');
  }
  const timeoutMs = options.timeoutMs || 15000;
  let rawUrl = `https://openholidaysapi.org/${endpoint}?countryIsoCode=${encodeURIComponent(country)}&validFrom=${year}-01-01&validTo=${year}-12-31&languageIsoCode=${encodeURIComponent(lang)}`;
  if (subdivision) {
    rawUrl += `&subdivisionCode=${encodeURIComponent(subdivision)}`;
  }
  const url = assertAllowedUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'open-holidays-calendar/1.0.0' },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status} from openholidaysapi.org`);
    }
    const json = await res.json();
    return normalizeOpenHolidaysPayload(json, country, subdivision, year);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Retrieve school holiday windows for a country/subdivision/year.
 * Uses offline data/seed.json by default. When `live: true`, queries allowlisted
 * `ferien-api.de` (for DE) and/or `openholidaysapi.org` with automatic offline fallback.
 * @param {object} [options] `{ country?: string, subdivision?: string, year?: number, live?: boolean, fetchImpl?: Function, timeoutMs?: number }`
 * @returns {Promise<{ country: string, subdivision: string | null, year: number, source: string, windows: Array<object> }> | Array<object>}
 */
export function schoolHolidays(options = {}) {
  const { country, subdivision } = normalizeLocation(
    options.country || 'DE',
    options.subdivision || null
  );
  const year = options.year !== undefined ? Math.trunc(Number(options.year)) : 2026;
  const seed = loadSeedData();

  const matches = seed.schoolHolidays.filter(
    (w) =>
      w.country === country &&
      w.year === year &&
      (!subdivision || w.subdivision === subdivision)
  );

  if (matches.length > 0) {
    return matches;
  }
  return synthesizeSchoolHolidays(country, subdivision, year);
}

/**
 * Async school holiday resolver supporting optional live HTTPS fetch from `https://ferien-api.de/api/v1/holidays/{state}/{year}`
 * and `https://openholidaysapi.org/SchoolHolidays` with strict host allowlist validation and offline seed fallback.
 * @param {object} [options]
 * @returns {Promise<{ country: string, subdivision: string | null, year: number, mode: string, windows: Array<object> }>}
 */
export async function fetchSchoolHolidays(options = {}) {
  const { country, subdivision } = normalizeLocation(
    options.country || 'DE',
    options.subdivision || null
  );
  const year = options.year !== undefined ? Math.trunc(Number(options.year)) : 2026;
  const live = Boolean(options.live);
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || 15000;

  if (live && typeof fetchFn === 'function') {
    if (country === 'DE') {
      const stateShort = subdivision ? subdivision.replace(/^DE-/, '') : 'BY';
      const url = assertAllowedUrl(
        `https://ferien-api.de/api/v1/holidays/${encodeURIComponent(stateShort)}/${encodeURIComponent(String(year))}`
      );
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetchFn(url.toString(), {
            headers: { Accept: 'application/json', 'User-Agent': 'open-holidays-calendar/1.0.0' },
            signal: controller.signal
          });
          if (res.ok) {
            const json = await res.json();
            const windows = normalizeFerienApiPayload(json, country, `DE-${stateShort}`, year);
            if (windows.length > 0) {
              return {
                country,
                subdivision: `DE-${stateShort}`,
                year,
                mode: 'live',
                windows
              };
            }
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fallback to openholidaysapi.org or offline seed on network error or timeout
      }
    }

    try {
      const targetSub = country === 'DE' ? (subdivision || 'DE-BY') : subdivision;
      const windows = await fetchOpenHolidaysLive({
        type: 'SchoolHolidays',
        country,
        subdivision: targetSub,
        year,
        languageIsoCode: 'EN',
        fetchImpl: fetchFn,
        timeoutMs
      });
      if (windows.length > 0) {
        return {
          country,
          subdivision: targetSub,
          year,
          mode: 'live',
          windows
        };
      }
    } catch {
      // Fallback to offline seed on network error or timeout
    }
  }

  const windows = schoolHolidays({ country, subdivision, year });
  return {
    country,
    subdivision,
    year,
    mode: 'seed',
    windows
  };
}
