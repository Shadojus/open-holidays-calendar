/**
 * @shadojus/open-holidays-calendar — Core Public Holidays, School Breaks & Business-Day Engine
 * 100% offline-capable, zero-dependency pure ESM covering 243 countries & territories (402 subdivisions).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COUNTRY_CATALOG,
  loadWorldCatalog,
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
  hijriToGregorian,
  hijriDatesInYear,
  hebrewHolidaysForYear,
  lunarHolidayDate,
  normalizeLocation,
  generateCountryHolidays
} from './rules.mjs';

export {
  COUNTRY_CATALOG,
  loadWorldCatalog,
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
  hijriToGregorian,
  hijriDatesInYear,
  hebrewHolidaysForYear,
  lunarHolidayDate,
  normalizeLocation,
  generateCountryHolidays
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SEED_PATH = path.join(DATA_DIR, 'seed.json');
const SOURCES_PATH = path.join(DATA_DIR, 'SOURCES.json');

export const ALLOWED_LIVE_HOSTS = Object.freeze([
  'date.nager.at',
  'ferien-api.de',
  'openholidaysapi.org'
]);

let _seedCache = null;
let _sourcesCache = null;
const _yearHolidayCache = new Map();
const MAX_YEAR_CACHE_ENTRIES = 1024;
const MAX_LIVE_RESPONSE_BYTES = 2_000_000;
const MAX_LIVE_REDIRECTS = 3;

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
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error('Security policy violation: credentials and custom ports are not allowed in live URLs');
  }
  return parsed;
}

const MAX_LIVE_TEXT_LENGTH = 200;
const LIVE_REGION_CODE = /^[A-Z0-9]{1,4}(-[A-Z0-9]{1,8}){0,3}$/;

/**
 * Live names are printed to terminals and handed to MCP clients: keep them a
 * single short line without control, zero-width or text-direction characters.
 */
function liveText(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const text = value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return [...text].slice(0, MAX_LIVE_TEXT_LENGTH).join('') || fallback;
}

/** `YYYY-MM-DD` prefix of a live date field, or null when it is not a real calendar date. */
function liveDate(value) {
  const day = String(value ?? '').slice(0, 10);
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? parseIsoDate(day).iso : null;
  } catch {
    return null;
  }
}

function liveRegionCodes(values) {
  return Array.isArray(values)
    ? values.filter((code) => typeof code === 'string' && LIVE_REGION_CODE.test(code))
    : [];
}

async function readJsonBounded(res) {
  const reader = res.body?.getReader?.();
  if (!reader) return res.json();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_LIVE_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('Live response exceeds size limit');
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
}

/**
 * GET JSON from an allowlisted host. Every redirect hop is checked against the allowlist again,
 * and time and response size are bounded.
 * @returns {Promise<{ ok: boolean, status: number, json: any }>}
 */
async function fetchLiveJson(startUrl, fetchFn, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let url = assertAllowedUrl(startUrl);
    for (let hop = 0; hop <= MAX_LIVE_REDIRECTS; hop++) {
      const res = await fetchFn(url.toString(), {
        headers: { Accept: 'application/json', 'User-Agent': 'open-holidays-calendar/2.0.0' },
        redirect: 'manual',
        signal: controller.signal
      });
      const location = res.status >= 300 && res.status < 400 ? res.headers?.get?.('location') : null;
      if (location) {
        await res.body?.cancel?.().catch(() => {});
        url = assertAllowedUrl(new URL(location, url));
        continue;
      }
      if (!res.ok) return { ok: false, status: res.status, json: null };
      return { ok: true, status: res.status, json: await readJsonBounded(res) };
    }
    throw new Error('Too many redirects from live source');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Return metadata for all supported countries and their subdivisions.
 * @returns {Array<object>}
 */
export function listCountries() {
  return Object.values(COUNTRY_CATALOG).map((c) => ({
    code: c.code,
    name: c.name,
    nameDe: c.nameDe || c.name,
    localName: c.localName,
    region: c.region,
    weekend: [...c.weekend],
    nager: Boolean(c.nager),
    openHolidays: Boolean(c.openHolidays),
    subdivisionCount: Object.keys(c.subdivisions).length,
    subdivisions: { ...c.subdivisions }
  }));
}

/**
 * Compute statutory public holidays for a country (and optional subdivision) in a given year.
 * @param {string} countryInput Country code (e.g. 'DE', 'US', 'GB-ENG', 'SA', 'IL')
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
    if (_yearHolidayCache.size >= MAX_YEAR_CACHE_ENTRIES) {
      _yearHolidayCache.delete(_yearHolidayCache.keys().next().value);
    }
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
 * Fetch live public holidays from allowlisted `https://date.nager.at/api/v3/PublicHolidays/{year}/{country}`
 * with automatic offline fallback to `holidaysForYear`.
 * @param {object} [options] `{ country?: string, subdivision?: string | null, year?: number, fetchImpl?: Function, timeoutMs?: number }`
 * @returns {Promise<{ country: string, subdivision: string | null, year: number, mode: string, holidays: Array<object> }>}
 */
export async function fetchNagerHolidaysLive(options = {}) {
  const { country, subdivision } = normalizeLocation(
    options.country || 'DE',
    options.subdivision || null
  );
  const year = options.year !== undefined ? Math.trunc(Number(options.year)) : 2026;
  const fetchFn = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || 15000;
  const authoritative = new Set(['DE', 'AT', 'CH', 'GB', 'US', 'JP']);

  if (COUNTRY_CATALOG[country]?.nager && typeof fetchFn === 'function') {
    const url = assertAllowedUrl(
      `https://date.nager.at/api/v3/PublicHolidays/${encodeURIComponent(String(year))}/${encodeURIComponent(country)}`
    );
    try {
      const { ok, json } = await fetchLiveJson(url, fetchFn, timeoutMs);
      if (ok) {
        if (Array.isArray(json) && json.length > 0) {
          if (authoritative.has(country)) {
            return {
              country,
              subdivision,
              year,
              mode: 'live',
              holidays: holidaysForYear(country, { year, subdivision })
            };
          }
          const out = [];
          for (const item of json) {
            const date = liveDate(item?.date);
            if (!date) continue;
            const subs = Array.isArray(item.counties) && item.counties.length > 0 ? liveRegionCodes(item.counties) : null;
            const nationwide = !subs;
            if (!nationwide && subdivision && !subs.includes(subdivision)) continue;
            if (!nationwide && !subdivision && !options.includeRegionalAll) continue;
            out.push({
              date,
              name: liveText(item.name || item.localName, 'Public Holiday'),
              localName: liveText(item.localName || item.name, 'Public Holiday'),
              country,
              subdivision: subdivision || null,
              subdivisions: subs,
              nationwide,
              type: 'public',
              rule: 'nager-live'
            });
          }
          if (out.length > 0) return { country, subdivision, year, mode: 'live', holidays: out };
        }
      }
    } catch {
      // Fallback to offline world catalog + algorithmic rules
    }
  }

  return {
    country,
    subdivision,
    year,
    mode: 'seed',
    holidays: holidaysForYear(country, { year, subdivision, includeRegionalAll: options.includeRegionalAll })
  };
}

/**
 * Check whether a given date is a public holiday in the country (and optional subdivision).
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
 */
export function normalizeFerienApiPayload(payload, country = 'DE', subdivision = null, year = 2026) {
  if (!Array.isArray(payload)) {
    throw new TypeError('Expected ferien-api.de response to be a JSON array');
  }
  const results = [];
  for (const item of payload) {
    const startDate = liveDate(item?.start || item?.startDate);
    const endDate = liveDate(item?.end || item?.endDate);
    if (!startDate || !endDate) continue;
    const [stateCode] = liveRegionCodes([`DE-${String(item.stateCode || '').toUpperCase()}`]);
    const rawName = liveText(item.name, 'Schulferien');
    const prettyName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    results.push({
      country,
      subdivision: stateCode || subdivision,
      year: Number.isInteger(Number(item.year)) && Number(item.year) > 0 ? Number(item.year) : year,
      name: prettyName,
      localName: prettyName.split(' ')[0],
      startDate,
      endDate,
      source: 'ferien-api.de'
    });
  }
  return results;
}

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
 */
export function normalizeOpenHolidaysPayload(payload, country = 'DE', subdivision = null, year = 2026) {
  if (!Array.isArray(payload)) {
    throw new TypeError('Expected openholidaysapi.org response to be a JSON array');
  }
  const world = loadWorldCatalog();
  const mappedSub = subdivision ? (world.ohSubAliasMap?.[subdivision] || subdivision) : null;
  const results = [];
  for (const item of payload) {
    if (!item || typeof item !== 'object') continue;
    const subs = Array.isArray(item.subdivisions)
      ? liveRegionCodes(item.subdivisions.map((s) => s?.code))
      : [];
    if (subdivision && !item.nationwide && subs.length > 0 && !subs.includes(subdivision) && !subs.includes(mappedSub)) {
      continue;
    }
    const startRaw = liveDate(item.startDate || item.start);
    const endRaw = liveDate(item.endDate || item.end || startRaw);
    if (!startRaw || !endRaw) continue;
    let nameText = 'School Holiday';
    if (Array.isArray(item.name) && item.name.length > 0) {
      const enEntry = item.name.find((n) => n?.language === 'EN') || item.name[0];
      const localEntry = item.name.find((n) => n?.language === country) || item.name[0];
      nameText = liveText(enEntry?.text || localEntry?.text, nameText);
      const localText = liveText(localEntry?.text, nameText);
      results.push({
        country,
        subdivision: subdivision || subs[0] || `${country}-ALL`,
        year: Number(startRaw.slice(0, 4)),
        name: nameText,
        localName: localText,
        startDate: startRaw,
        endDate: endRaw,
        nationwide: Boolean(item.nationwide),
        source: 'openholidaysapi.org'
      });
    } else {
      const rawName = liveText(item.name, 'School Holiday');
      results.push({
        country,
        subdivision: subdivision || subs[0] || `${country}-ALL`,
        year: Number(startRaw.slice(0, 4)),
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
  const world = loadWorldCatalog();
  const validOhSubs = world.ohValidSubs?.[country] || [];
  const mappedSub = subdivision ? (world.ohSubAliasMap?.[subdivision] || subdivision) : null;

  let rawUrl = `https://openholidaysapi.org/${endpoint}?countryIsoCode=${encodeURIComponent(country)}&validFrom=${year}-01-01&validTo=${year}-12-31&languageIsoCode=${encodeURIComponent(lang)}`;
  if (mappedSub && (validOhSubs.length === 0 || validOhSubs.includes(mappedSub) || validOhSubs.includes(subdivision))) {
    if (validOhSubs.includes(mappedSub)) {
      rawUrl += `&subdivisionCode=${encodeURIComponent(mappedSub)}`;
    } else if (subdivision) {
      rawUrl += `&subdivisionCode=${encodeURIComponent(subdivision)}`;
    }
  }
  const url = assertAllowedUrl(rawUrl);
  const { ok, status, json } = await fetchLiveJson(url, fetchFn, timeoutMs);
  if (!ok) {
    throw new Error(`Upstream HTTP ${status} from openholidaysapi.org`);
  }
  return normalizeOpenHolidaysPayload(json, country, subdivision, year);
}

/**
 * Retrieve school holiday windows for a country/subdivision/year offline.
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
 * Async school holiday resolver supporting optional live HTTPS fetch from `ferien-api.de`
 * and `openholidaysapi.org` (all 36 supported school-holiday countries) with offline fallback.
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
        const { ok, json } = await fetchLiveJson(url, fetchFn, timeoutMs);
        if (ok) {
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
