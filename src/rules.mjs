/**
 * @shadojus/open-holidays-calendar — Deterministic Computus & Worldwide Statutory Holiday Rules
 * Zero-dependency pure ESM module covering 243 countries & territories (all 197 sovereign states
 * + 46 inhabited territories) across 1900..2199 with Gregorian/Orthodox Computus, Umm-al-Qura /
 * Kuwaiti Hijri, Gauss/Molad Hebrew, and Meeus/Ephemeris Lunisolar calendars.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let _worldCatalogCache = null;

/**
 * Load and gunzip bundled `holidays-world.json.gz` once in memory.
 * Supports both co-located engine layout (`./holidays-world.json.gz`) and repo layout (`../data/holidays-world.json.gz`).
 * @returns {object}
 */
export function loadWorldCatalog() {
  if (_worldCatalogCache) return _worldCatalogCache;
  const candidates = [
    path.join(__dirname, 'holidays-world.json.gz'),
    path.resolve(__dirname, '..', 'data', 'holidays-world.json.gz'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = zlib.gunzipSync(fs.readFileSync(p));
      _worldCatalogCache = JSON.parse(raw.toString('utf8'));
      return _worldCatalogCache;
    }
  }
  throw new Error('Missing bundled holidays-world.json.gz catalog');
}

const _bundledJson = new Map();

/** Load a bundled JSON file (same lookup as the world catalog) once in memory. */
function loadBundledJson(name) {
  if (!_bundledJson.has(name)) {
    const candidates = [path.join(__dirname, name), path.resolve(__dirname, '..', 'data', name)];
    const file = candidates.find((p) => fs.existsSync(p));
    if (!file) throw new Error(`Missing bundled ${name}`);
    _bundledJson.set(name, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return _bundledJson.get(name);
}

const loadCorrections = () => loadBundledJson('holiday-corrections.json');
const loadDatedCorrections = () => loadBundledJson('holiday-dates.json').countries;

export const MIN_YEAR = 1900;
export const MAX_YEAR = 2199;

/**
 * Validate a year for the holiday rules. Without a value the current UTC year is used.
 * @param {number | string | null} [value]
 * @returns {number}
 */
export function resolveYear(value) {
  if (value === undefined || value === null || value === '') {
    return Math.min(MAX_YEAR, Math.max(MIN_YEAR, new Date().getUTCFullYear()));
  }
  const year = typeof value === 'string' && /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`Year must be an integer between ${MIN_YEAR} and ${MAX_YEAR}, got ${value}`);
  }
  return year;
}

/**
 * Format year, month (1-12), day (1-31) as YYYY-MM-DD.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {string}
 */
export function formatIsoDate(year, month, day) {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse YYYY-MM-DD or Date into { year, month, day, iso } in UTC.
 * @param {string | Date} input
 * @returns {{ year: number, month: number, day: number, iso: string }}
 */
export function parseIsoDate(input) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new RangeError('Invalid Date instance');
    }
    const year = input.getUTCFullYear();
    const month = input.getUTCMonth() + 1;
    const day = input.getUTCDate();
    return { year, month, day, iso: formatIsoDate(year, month, day) };
  }
  if (typeof input !== 'string') {
    throw new TypeError(`Expected ISO date string YYYY-MM-DD or Date, got ${typeof input}`);
  }
  const trimmed = input.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid ISO date format "${input}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    throw new RangeError(`Non-existent calendar date "${input}".`);
  }
  return { year, month, day, iso: trimmed };
}

/**
 * Add days to an ISO date string YYYY-MM-DD.
 * @param {string} isoDate
 * @param {number} offsetDays
 * @returns {string}
 */
export function addCalendarDays(isoDate, offsetDays) {
  const { year, month, day } = parseIsoDate(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + Math.trunc(offsetDays)));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Day of week for YYYY-MM-DD: 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
 * @param {string} isoDate
 * @returns {number}
 */
export function dayOfWeek(isoDate) {
  const { year, month, day } = parseIsoDate(isoDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function rataDieToIso(rd) {
  const dt = new Date((rd - 719163) * 86_400_000);
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Exact Meeus/Jones/Butcher Gregorian Easter Sunday calculation.
 * Valid for all Gregorian calendar years (1583..9999).
 * @param {number} year
 * @returns {string} ISO date YYYY-MM-DD of Gregorian Easter Sunday
 */
export function gregorianEaster(year) {
  const Y = Math.trunc(Number(year));
  if (!Number.isInteger(Y) || Y < 1583 || Y > 9999) {
    throw new RangeError(`Gregorian Easter requires an integer year in 1583..9999, got ${year}`);
  }
  const a = Y % 19;
  const b = Math.floor(Y / 100);
  const c = Y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatIsoDate(Y, month, day);
}

/**
 * Exact Meeus Julian Easter Sunday converted to the Gregorian calendar (Orthodox Easter).
 * @param {number} year
 * @returns {string} ISO date YYYY-MM-DD of Orthodox Easter Sunday on the Gregorian calendar
 */
export function orthodoxEaster(year) {
  const Y = Math.trunc(Number(year));
  if (!Number.isInteger(Y) || Y < 1583 || Y > 9999) {
    throw new RangeError(`Orthodox Easter requires an integer year in 1583..9999, got ${year}`);
  }
  const a = Y % 4;
  const b = Y % 7;
  const c = Y % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const centuryShift = Math.floor(Y / 100) - Math.floor(Y / 400) - 2;
  const dt = new Date(Date.UTC(Y, month - 1, day + centuryShift));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Compute the nth occurrence of a weekday in a given month.
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} weekday 0 (Sunday) .. 6 (Saturday)
 * @param {number} n 1..5 for 1st..5th occurrence, or -1 for last occurrence in the month
 * @returns {string} ISO date YYYY-MM-DD
 */
export function nthWeekdayOfMonth(year, month, weekday, n) {
  const Y = Math.trunc(year);
  const M = Math.trunc(month);
  const W = ((Math.trunc(weekday) % 7) + 7) % 7;
  if (n > 0) {
    const firstDow = new Date(Date.UTC(Y, M - 1, 1)).getUTCDay();
    const offset = (W - firstDow + 7) % 7;
    const day = 1 + offset + (n - 1) * 7;
    const check = new Date(Date.UTC(Y, M - 1, day));
    if (check.getUTCMonth() + 1 !== M) {
      throw new RangeError(`No ${n}th weekday ${W} in ${Y}-${String(M).padStart(2, '0')}`);
    }
    return formatIsoDate(Y, M, day);
  }
  if (n === -1) {
    const lastDayDt = new Date(Date.UTC(Y, M, 0));
    const lastDay = lastDayDt.getUTCDate();
    const lastDow = lastDayDt.getUTCDay();
    const back = (lastDow - W + 7) % 7;
    return formatIsoDate(Y, M, lastDay - back);
  }
  throw new RangeError(`Unsupported nth occurrence: ${n}`);
}

/**
 * Find the strictly preceding occurrence of targetWeekday strictly before (year, month, day).
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} day 1..31
 * @param {number} targetWeekday 0..6
 * @returns {string}
 */
export function weekdayBefore(year, month, day, targetWeekday) {
  const refIso = formatIsoDate(year, month, day);
  const refDow = dayOfWeek(refIso);
  let delta = (refDow - targetWeekday + 7) % 7;
  if (delta === 0) delta = 7;
  return addCalendarDays(refIso, -delta);
}

/**
 * Find the occurrence of targetWeekday on or after (year, month, day).
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} day 1..31
 * @param {number} targetWeekday 0..6
 * @returns {string}
 */
export function weekdayOnOrAfter(year, month, day, targetWeekday) {
  const refIso = formatIsoDate(year, month, day);
  const refDow = dayOfWeek(refIso);
  const delta = (targetWeekday - refDow + 7) % 7;
  return addCalendarDays(refIso, delta);
}

/**
 * Japanese Vernal Equinox Day (Shunbun no Hi) in March (NAOJ formula).
 * @param {number} year
 * @returns {string}
 */
export function japaneseVernalEquinox(year) {
  const Y = Math.trunc(year);
  let day;
  if (Y <= 1979) {
    day = Math.floor(20.8357 + 0.242194 * (Y - 1980) - Math.floor((Y - 1983) / 4));
  } else if (Y <= 2099) {
    day = Math.floor(20.8431 + 0.242194 * (Y - 1980) - Math.floor((Y - 1980) / 4));
  } else {
    day = Math.floor(21.851 + 0.242194 * (Y - 1980) - Math.floor((Y - 1980) / 4));
  }
  return formatIsoDate(Y, 3, day);
}

/**
 * Japanese Autumnal Equinox Day (Shūbun no Hi) in September (NAOJ formula).
 * @param {number} year
 * @returns {string}
 */
export function japaneseAutumnalEquinox(year) {
  const Y = Math.trunc(year);
  let day;
  if (Y <= 1979) {
    day = Math.floor(23.2588 + 0.242194 * (Y - 1980) - Math.floor((Y - 1983) / 4));
  } else if (Y <= 2099) {
    day = Math.floor(23.2488 + 0.242194 * (Y - 1980) - Math.floor((Y - 1980) / 4));
  } else {
    day = Math.floor(24.2488 + 0.242194 * (Y - 1980) - Math.floor((Y - 1980) / 4));
  }
  return formatIsoDate(Y, 9, day);
}

/**
 * Convert an Islamic Hijri calendar date (hYear, hMonth 1..12, hDay 1..30) to Gregorian YYYY-MM-DD.
 * Uses Saudi Umm al-Qura astronomical offsets (1999..2101) with deterministic Kuwaiti/Tabular fallback across 1900..2199.
 * @param {number} hYear
 * @param {number} hMonth
 * @param {number} hDay
 * @param {boolean} [useUmmAlQura=true]
 * @returns {string}
 */
export function hijriToGregorian(hYear, hMonth, hDay, useUmmAlQura = true) {
  const hy = Math.trunc(hYear);
  const hm = Math.trunc(hMonth);
  const hd = Math.trunc(hDay);
  const tabularRd =
    hd +
    Math.ceil(29.5 * (hm - 1)) +
    (hy - 1) * 354 +
    Math.floor((3 + 11 * hy) / 30) +
    227014;
  let shift = 0;
  if (useUmmAlQura) {
    const uaq = loadWorldCatalog().ummAlQuraOffsets;
    const mShift = uaq?.[String(hy)]?.[String(hm)];
    if (typeof mShift === 'number') shift = mShift;
  }
  return rataDieToIso(tabularRd + shift);
}

/**
 * Return all Gregorian ISO dates within `gregorianYear` on which Hijri `(hMonth, hDay)` falls
 * (handles twice-in-one-solar-year occurrences automatically).
 * @param {number} gregorianYear
 * @param {number} hMonth
 * @param {number} hDay
 * @param {number} [extraOffsetDays=0]
 * @returns {string[]}
 */
export function hijriDatesInYear(gregorianYear, hMonth, hDay, extraOffsetDays = 0) {
  const Y = Math.trunc(gregorianYear);
  const approxHy = Math.round(((Y - 622) * 33) / 32);
  const matches = [];
  for (let hy = approxHy - 2; hy <= approxHy + 2; hy++) {
    const baseIso = hijriToGregorian(hy, hMonth, hDay, true);
    const iso = extraOffsetDays ? addCalendarDays(baseIso, extraOffsetDays) : baseIso;
    if (Number(iso.slice(0, 4)) === Y) {
      matches.push(iso);
    }
  }
  return matches;
}

function hebrewCalendarElapsedDays(hYear) {
  const monthsElapsed = Math.floor((235 * hYear - 234) / 19);
  const partsElapsed = 12084 + 13753 * monthsElapsed;
  let day = 29 * monthsElapsed + Math.floor(partsElapsed / 25920);
  if ((3 * (day + 1)) % 7 < 3) {
    day += 1;
  }
  return day;
}

function hebrewNewYearDelay(hYear) {
  const ny0 = hebrewCalendarElapsedDays(hYear - 1);
  const ny1 = hebrewCalendarElapsedDays(hYear);
  const ny2 = hebrewCalendarElapsedDays(hYear + 1);
  if (ny2 - ny1 === 356) return 2;
  if (ny1 - ny0 === 382) return 1;
  return 0;
}

function roshHashanahRataDie(hYear) {
  return -1373427 + hebrewCalendarElapsedDays(hYear) + hebrewNewYearDelay(hYear);
}

/**
 * Exact Gauss/Molad Hebrew calendar statutory holidays for a Gregorian year (valid 1900..2199).
 * Includes Knesset Shabbat observance shifting rules for Yom HaAtzmaut.
 * @param {number} gregorianYear
 * @returns {Record<string, string>}
 */
export function hebrewHolidaysForYear(gregorianYear) {
  const Y = Math.trunc(gregorianYear);
  const rhAutumn = roshHashanahRataDie(Y + 3761);
  const pesach1 = rhAutumn - 163;
  const pesach7 = pesach1 + 6;
  let yomHaAtzmaut = pesach1 + 20;
  const iy5Dow = ((yomHaAtzmaut % 7) + 7) % 7;
  if (iy5Dow === 5) yomHaAtzmaut -= 1;
  else if (iy5Dow === 6) yomHaAtzmaut -= 2;
  else if (iy5Dow === 1 && Y >= 2004) yomHaAtzmaut += 1;

  return {
    pesach1: rataDieToIso(pesach1),
    pesach7: rataDieToIso(pesach7),
    yomHaAtzmaut: rataDieToIso(yomHaAtzmaut),
    shavuot: rataDieToIso(pesach1 + 50),
    roshHashanah1: rataDieToIso(rhAutumn),
    roshHashanah2: rataDieToIso(rhAutumn + 1),
    yomKippur: rataDieToIso(rhAutumn + 9),
    sukkot1: rataDieToIso(rhAutumn + 14),
    simchatTorah: rataDieToIso(rhAutumn + 21),
  };
}

/**
 * Resolve verified lunisolar/astronomical holiday date (`cny`, `vesak`, `diwali`, `holi`, `thaipusam`, etc.) for 1900..2199.
 * @param {number} gregorianYear
 * @param {string} key
 * @param {number} [offsetDays=0]
 * @param {string} [country] ISO code; Korea's new moon can fall on the day after China's
 * @returns {string}
 */
export function lunarHolidayDate(gregorianYear, key, offsetDays = 0, country = '') {
  const Y = Math.trunc(gregorianYear);
  const eph = loadWorldCatalog().ephemeris?.[String(Y)];
  const { lunar } = loadCorrections();
  const mmdd = key === 'qingming' && eph
    ? `04-0${qingmingDay(Y)}`
    : lunar[country]?.[String(Y)]?.[key] || lunar['*'][String(Y)]?.[key] || eph?.[key];
  if (!mmdd) {
    throw new RangeError(`Unsupported lunisolar ephemeris key "${key}" for year ${Y}`);
  }
  const baseIso = `${String(Y).padStart(4, '0')}-${mmdd}`;
  return offsetDays ? addCalendarDays(baseIso, offsetDays) : baseIso;
}

/**
 * Core 32 Countries (preserving exact subdivision counts for DE=16, AT=9, CH=26, GB=4).
 */
const CORE_COUNTRY_CATALOG = {
  DE: {
    code: 'DE',
    name: 'Germany',
    nameDe: 'Deutschland',
    localName: 'Deutschland',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'DE-BW': 'Baden-Württemberg',
      'DE-BY': 'Bayern',
      'DE-BE': 'Berlin',
      'DE-BB': 'Brandenburg',
      'DE-HB': 'Bremen',
      'DE-HH': 'Hamburg',
      'DE-HE': 'Hessen',
      'DE-MV': 'Mecklenburg-Vorpommern',
      'DE-NI': 'Niedersachsen',
      'DE-NW': 'Nordrhein-Westfalen',
      'DE-RP': 'Rheinland-Pfalz',
      'DE-SL': 'Saarland',
      'DE-SN': 'Sachsen',
      'DE-ST': 'Sachsen-Anhalt',
      'DE-SH': 'Schleswig-Holstein',
      'DE-TH': 'Thüringen'
    }
  },
  AT: {
    code: 'AT',
    name: 'Austria',
    nameDe: 'Österreich',
    localName: 'Österreich',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'AT-1': 'Burgenland',
      'AT-2': 'Kärnten',
      'AT-3': 'Niederösterreich',
      'AT-4': 'Oberösterreich',
      'AT-5': 'Salzburg',
      'AT-6': 'Steiermark',
      'AT-7': 'Tirol',
      'AT-8': 'Vorarlberg',
      'AT-9': 'Wien'
    }
  },
  CH: {
    code: 'CH',
    name: 'Switzerland',
    nameDe: 'Schweiz',
    localName: 'Schweiz / Suisse / Svizzera',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'CH-ZH': 'Zürich',
      'CH-BE': 'Bern',
      'CH-LU': 'Luzern',
      'CH-UR': 'Uri',
      'CH-SZ': 'Schwyz',
      'CH-OW': 'Obwalden',
      'CH-NW': 'Nidwalden',
      'CH-GL': 'Glarus',
      'CH-ZG': 'Zug',
      'CH-FR': 'Fribourg',
      'CH-SO': 'Solothurn',
      'CH-BS': 'Basel-Stadt',
      'CH-BL': 'Basel-Landschaft',
      'CH-SH': 'Schaffhausen',
      'CH-AR': 'Appenzell Ausserrhoden',
      'CH-AI': 'Appenzell Innerrhoden',
      'CH-SG': 'St. Gallen',
      'CH-GR': 'Graubünden',
      'CH-AG': 'Aargau',
      'CH-TG': 'Thurgau',
      'CH-TI': 'Ticino',
      'CH-VD': 'Vaud',
      'CH-VS': 'Valais',
      'CH-NE': 'Neuchâtel',
      'CH-GE': 'Genève',
      'CH-JU': 'Jura'
    }
  },
  FR: {
    code: 'FR',
    name: 'France',
    nameDe: 'Frankreich',
    localName: 'France',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'FR-57': 'Moselle (Alsace-Moselle)',
      'FR-67': 'Bas-Rhin (Alsace-Moselle)',
      'FR-68': 'Haut-Rhin (Alsace-Moselle)',
      'FR-IDF': 'Île-de-France'
    }
  },
  IT: {
    code: 'IT',
    name: 'Italy',
    nameDe: 'Italien',
    localName: 'Italia',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'IT-RM': 'Roma',
      'IT-MI': 'Milano',
      'IT-TO': 'Torino',
      'IT-NA': 'Napoli',
      'IT-BZ': 'Bolzano / Südtirol'
    }
  },
  ES: {
    code: 'ES',
    name: 'Spain',
    nameDe: 'Spanien',
    localName: 'España',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'ES-MD': 'Comunidad de Madrid',
      'ES-CT': 'Catalunya',
      'ES-AN': 'Andalucía',
      'ES-PV': 'País Vasco',
      'ES-VC': 'Comunitat Valenciana',
      'ES-GA': 'Galicia'
    }
  },
  NL: {
    code: 'NL',
    name: 'Netherlands',
    nameDe: 'Niederlande',
    localName: 'Nederland',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  BE: {
    code: 'BE',
    name: 'Belgium',
    nameDe: 'Belgien',
    localName: 'België / Belgique',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'BE-VLG': 'Vlaanderen',
      'BE-WAL': 'Wallonie',
      'BE-BRU': 'Brussels-Capital Region'
    }
  },
  PL: {
    code: 'PL',
    name: 'Poland',
    nameDe: 'Polen',
    localName: 'Polska',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  SE: {
    code: 'SE',
    name: 'Sweden',
    nameDe: 'Schweden',
    localName: 'Sverige',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  NO: {
    code: 'NO',
    name: 'Norway',
    nameDe: 'Norwegen',
    localName: 'Norge',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  FI: {
    code: 'FI',
    name: 'Finland',
    nameDe: 'Finnland',
    localName: 'Suomi',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  DK: {
    code: 'DK',
    name: 'Denmark',
    nameDe: 'Dänemark',
    localName: 'Danmark',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  GB: {
    code: 'GB',
    name: 'United Kingdom',
    nameDe: 'Vereinigtes Königreich',
    localName: 'United Kingdom',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'GB-ENG': 'England',
      'GB-WLS': 'Wales',
      'GB-SCT': 'Scotland',
      'GB-NIR': 'Northern Ireland'
    }
  },
  IE: {
    code: 'IE',
    name: 'Ireland',
    nameDe: 'Irland',
    localName: 'Éire / Ireland',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  US: {
    code: 'US',
    name: 'United States',
    nameDe: 'Vereinigte Staaten',
    localName: 'United States',
    region: 'Americas',
    weekend: [0, 6],
    subdivisions: {
      'US-CA': 'California',
      'US-NY': 'New York',
      'US-TX': 'Texas',
      'US-MA': 'Massachusetts',
      'US-IL': 'Illinois',
      'US-FL': 'Florida',
      'US-DC': 'District of Columbia'
    }
  },
  CA: {
    code: 'CA',
    name: 'Canada',
    nameDe: 'Kanada',
    localName: 'Canada',
    region: 'Americas',
    weekend: [0, 6],
    subdivisions: {
      'CA-ON': 'Ontario',
      'CA-QC': 'Québec',
      'CA-BC': 'British Columbia',
      'CA-AB': 'Alberta',
      'CA-NS': 'Nova Scotia'
    }
  },
  AU: {
    code: 'AU',
    name: 'Australia',
    nameDe: 'Australien',
    localName: 'Australia',
    region: 'Oceania',
    weekend: [0, 6],
    subdivisions: {
      'AU-NSW': 'New South Wales',
      'AU-VIC': 'Victoria',
      'AU-QLD': 'Queensland',
      'AU-WA': 'Western Australia',
      'AU-SA': 'South Australia',
      'AU-TAS': 'Tasmania',
      'AU-ACT': 'Australian Capital Territory',
      'AU-NT': 'Northern Territory'
    }
  },
  NZ: {
    code: 'NZ',
    name: 'New Zealand',
    nameDe: 'Neuseeland',
    localName: 'Aotearoa / New Zealand',
    region: 'Oceania',
    weekend: [0, 6],
    subdivisions: {
      'NZ-AKL': 'Auckland',
      'NZ-WGN': 'Wellington',
      'NZ-CAN': 'Canterbury'
    }
  },
  JP: {
    code: 'JP',
    name: 'Japan',
    nameDe: 'Japan',
    localName: '日本',
    region: 'Asia',
    weekend: [0, 6],
    subdivisions: {}
  },
  BR: {
    code: 'BR',
    name: 'Brazil',
    nameDe: 'Brasilien',
    localName: 'Brasil',
    region: 'Americas',
    weekend: [0, 6],
    subdivisions: {
      'BR-SP': 'São Paulo',
      'BR-RJ': 'Rio de Janeiro'
    }
  },
  MX: {
    code: 'MX',
    name: 'Mexico',
    nameDe: 'Mexiko',
    localName: 'México',
    region: 'Americas',
    weekend: [0, 6],
    subdivisions: {}
  },
  ZA: {
    code: 'ZA',
    name: 'South Africa',
    nameDe: 'Südafrika',
    localName: 'South Africa',
    region: 'Africa',
    weekend: [0, 6],
    subdivisions: {}
  },
  PT: {
    code: 'PT',
    name: 'Portugal',
    nameDe: 'Portugal',
    localName: 'Portugal',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {
      'PT-11': 'Lisboa',
      'PT-13': 'Porto'
    }
  },
  CZ: {
    code: 'CZ',
    name: 'Czechia',
    nameDe: 'Tschechien',
    localName: 'Česko',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  HU: {
    code: 'HU',
    name: 'Hungary',
    nameDe: 'Ungarn',
    localName: 'Magyarország',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  RO: {
    code: 'RO',
    name: 'Romania',
    nameDe: 'Rumänien',
    localName: 'România',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  GR: {
    code: 'GR',
    name: 'Greece',
    nameDe: 'Griechenland',
    localName: 'Ελλάδα',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  BG: {
    code: 'BG',
    name: 'Bulgaria',
    nameDe: 'Bulgarien',
    localName: 'България',
    region: 'Europe',
    weekend: [0, 6],
    subdivisions: {}
  },
  SG: {
    code: 'SG',
    name: 'Singapore',
    nameDe: 'Singapur',
    localName: 'Singapore',
    region: 'Asia',
    weekend: [0, 6],
    subdivisions: {}
  },
  KR: {
    code: 'KR',
    name: 'South Korea',
    nameDe: 'Südkorea',
    localName: '대한민국',
    region: 'Asia',
    weekend: [0, 6],
    subdivisions: {}
  },
  IN: {
    code: 'IN',
    name: 'India',
    nameDe: 'Indien',
    localName: 'भारत / India',
    region: 'Asia',
    weekend: [0, 6],
    subdivisions: {
      'IN-MH': 'Maharashtra',
      'IN-DL': 'Delhi',
      'IN-KA': 'Karnataka'
    }
  }
};

function buildFullCountryCatalog() {
  const world = loadWorldCatalog();
  const lockedSubCounts = new Set(['DE', 'AT', 'CH', 'GB']);
  const out = {};

  // 1. Keep priority 32 core countries first (preserving exact subdivisions for DE, AT, CH, GB, and enriching US, CA, ES, IT, FR, NL, PL, PT, CZ, RO, NZ, BR, IN)
  for (const [cc, base] of Object.entries(CORE_COUNTRY_CATALOG)) {
    const wEntry = world.countries?.[cc];
    const mergedSubs = lockedSubCounts.has(cc)
      ? { ...base.subdivisions }
      : { ...base.subdivisions, ...(wEntry?.subdivisions || {}) };
    out[cc] = {
      ...base,
      nameDe: wEntry?.nameDe || base.nameDe || base.name,
      nager: Boolean(wEntry?.nager),
      openHolidays: Boolean(wEntry?.openHolidays),
      subdivisions: mergedSubs,
    };
  }

  // 2. Append all remaining global countries & territories sorted alphabetically by ISO code
  const extraCodes = Object.keys(world.countries || {})
    .filter((cc) => !out[cc])
    .sort((a, b) => a.localeCompare(b));

  for (const cc of extraCodes) {
    const wEntry = world.countries[cc];
    out[cc] = {
      code: cc,
      name: wEntry.name,
      nameDe: wEntry.nameDe || wEntry.name,
      localName: wEntry.localName || wEntry.name,
      region: wEntry.region || 'World',
      weekend: Array.isArray(wEntry.weekend) ? [...wEntry.weekend] : [0, 6],
      nager: Boolean(wEntry.nager),
      openHolidays: Boolean(wEntry.openHolidays),
      subdivisions: { ...(wEntry.subdivisions || {}) },
    };
  }

  return out;
}

/**
 * Worldwide Country and Subdivision Registry (243 Countries & Territories).
 */
export const COUNTRY_CATALOG = buildFullCountryCatalog();

/**
 * Normalize country and optional subdivision code.
 * Supports passing e.g. ("GB-ENG") or ("DE", "DE-BY") or ("DE", "BY").
 * @param {string} countryInput
 * @param {string | null} [subdivisionInput]
 * @returns {{ country: string, subdivision: string | null }}
 */
export function normalizeLocation(countryInput, subdivisionInput = null) {
  if (!countryInput || typeof countryInput !== 'string') {
    throw new TypeError('Country code must be a non-empty string');
  }
  const raw = countryInput.trim().toUpperCase();
  let country = raw;
  let sub = subdivisionInput ? String(subdivisionInput).trim().toUpperCase() : null;

  if (raw.includes('-') && !COUNTRY_CATALOG[raw]) {
    const parts = raw.split('-');
    country = parts[0];
    if (!sub) {
      sub = raw;
    }
  }

  const entry = COUNTRY_CATALOG[country];
  if (!entry) {
    throw new RangeError(
      `Unsupported country code "${countryInput}". Supported: ${Object.keys(COUNTRY_CATALOG).length} countries`
    );
  }

  if (sub) {
    if (!sub.startsWith(`${country}-`)) {
      sub = `${country}-${sub}`;
    }
    if (Object.keys(entry.subdivisions).length > 0 && !entry.subdivisions[sub]) {
      throw new RangeError(
        `Unsupported subdivision "${sub}" for ${country}. Supported: ${Object.keys(entry.subdivisions).join(', ')}`
      );
    }
  }

  return { country, subdivision: sub };
}

function makeHoliday({
  date,
  name,
  localName,
  country,
  subdivisions = null,
  type = 'public',
  rule = 'fixed'
}) {
  return {
    date,
    name,
    localName: localName || name,
    country,
    subdivisions: subdivisions ? [...subdivisions] : null,
    nationwide: !subdivisions || subdivisions.length === 0,
    type,
    rule
  };
}

function applyNextWeekdaySubstitute(holidays, country) {
  const occupied = new Set(holidays.map((h) => h.date));
  const additions = [];
  for (const h of holidays) {
    if (!h.shiftNextWeekday) continue;
    delete h.shiftNextWeekday;
    const dow = dayOfWeek(h.date);
    if (dow === 0 || dow === 6) {
      let candidate = addCalendarDays(h.date, dow === 6 ? 2 : 1);
      while (occupied.has(candidate) || dayOfWeek(candidate) === 0 || dayOfWeek(candidate) === 6) {
        candidate = addCalendarDays(candidate, 1);
      }
      occupied.add(candidate);
      additions.push(
        makeHoliday({
          date: candidate,
          name: `${h.name} (Observed)`,
          localName: `${h.localName} (Observed)`,
          country,
          subdivisions: h.subdivisions,
          type: 'public',
          rule: `${h.rule} (weekend substitute)`
        })
      );
    }
  }
  for (const h of holidays) {
    delete h.shiftNextWeekday;
  }
  return [...holidays, ...additions];
}

function evaluateCatalogRules(country, Y, rules, easter, orthoEaster) {
  const out = [];
  let hebCache = null;
  const dowNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  for (const r of rules || []) {
    const kind = r[0];
    if (kind === 'F') {
      const [, m, d, name, localName, subs] = r;
      if (m === 2 && d === 29 && new Date(Date.UTC(Y, 1, 29)).getUTCMonth() !== 1) continue;
      out.push(
        makeHoliday({
          date: formatIsoDate(Y, m, d),
          name,
          localName,
          country,
          subdivisions: subs || null,
          rule: `fixed:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        })
      );
    } else if (kind === 'FS') {
      const [, m, d, name, localName, subs] = r;
      const iso = formatIsoDate(Y, m, d);
      const baseRule = `fixed:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      out.push(makeHoliday({ date: iso, name, localName, country, subdivisions: subs || null, rule: baseRule }));
      if (dayOfWeek(iso) === 0) {
        out.push(
          makeHoliday({
            date: addCalendarDays(iso, 1),
            name: `${name} (Observed)`,
            localName: `${localName || name} (Observed)`,
            country,
            subdivisions: subs || null,
            rule: `${baseRule} (Sun->Mon)`
          })
        );
      }
    } else if (kind === 'FO') {
      const [, m, d, name, localName, subs] = r;
      const iso = formatIsoDate(Y, m, d);
      const baseRule = `fixed:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      out.push(makeHoliday({ date: iso, name, localName, country, subdivisions: subs || null, rule: baseRule }));
      const w = dayOfWeek(iso);
      if (w === 6) {
        out.push(
          makeHoliday({
            date: addCalendarDays(iso, -1),
            name: `${name} (Observed)`,
            localName: `${localName || name} (Observed)`,
            country,
            subdivisions: subs || null,
            rule: `observed_fri:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
          })
        );
      } else if (w === 0) {
        out.push(
          makeHoliday({
            date: addCalendarDays(iso, 1),
            name: `${name} (Observed)`,
            localName: `${localName || name} (Observed)`,
            country,
            subdivisions: subs || null,
            rule: `observed_mon:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
          })
        );
      }
    } else if (kind === 'E' || kind === 'O') {
      const [, offset, name, localName, subs] = r;
      const base = kind === 'O' ? orthoEaster : easter;
      const prefix = kind === 'O' ? 'orthodox_easter' : 'easter';
      const sign = offset >= 0 ? `+${offset}` : `${offset}`;
      out.push(
        makeHoliday({
          date: addCalendarDays(base, offset),
          name,
          localName,
          country,
          subdivisions: subs || null,
          rule: offset === 0 ? prefix : `${prefix}${sign}`
        })
      );
    } else if (kind === 'N') {
      const [, m, w, n, name, localName, subs] = r;
      const nLabel = n === -1 ? 'last' : `${n}th`;
      out.push(
        makeHoliday({
          date: nthWeekdayOfMonth(Y, m, w, n),
          name,
          localName,
          country,
          subdivisions: subs || null,
          rule: `nth_weekday:${m}:${nLabel}_${dowNames[w]}`
        })
      );
    } else if (kind === 'A') {
      const [, m, d, w, name, localName, subs] = r;
      out.push(
        makeHoliday({
          date: weekdayOnOrAfter(Y, m, d, w),
          name,
          localName,
          country,
          subdivisions: subs || null,
          rule: `${dowNames[w].toLowerCase()}_on_or_after:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        })
      );
    } else if (kind === 'H') {
      const [, hm, hd, offset, name, localName, subs] = r;
      const dates = hijriDatesInYear(Y, hm, hd, offset);
      for (const dtIso of dates) {
        out.push(
          makeHoliday({
            date: dtIso,
            name,
            localName,
            country,
            subdivisions: subs || null,
            rule: `hijri:${String(hm).padStart(2, '0')}-${String(hd).padStart(2, '0')}${offset ? (offset > 0 ? `+${offset}` : offset) : ''}`
          })
        );
      }
    } else if (kind === 'L') {
      const [, key, offset, name, localName, subs] = r;
      const dtIso = lunarHolidayDate(Y, key, offset, country);
      out.push(
        makeHoliday({
          date: dtIso,
          name,
          localName,
          country,
          subdivisions: subs || null,
          rule: `lunar:${key}${offset ? (offset > 0 ? `+${offset}` : offset) : ''}`
        })
      );
    } else if (kind === 'Q') {
      const [, name, localName, subs] = r;
      const date = formatIsoDate(Y, 4, qingmingDay(Y));
      out.push(makeHoliday({ date, name, localName, country, subdivisions: subs || null, rule: 'solar_term:qingming' }));
    } else if (kind === 'D') {
      const [, dates, name, localName, subs] = r;
      for (const date of dates) {
        if (Number(date.slice(0, 4)) !== Y) continue;
        out.push(makeHoliday({ date, name, localName, country, subdivisions: subs || null, rule: 'gazetted' }));
      }
    } else if (kind === 'HEB') {
      const [, key, name, localName, subs] = r;
      if (!hebCache) hebCache = hebrewHolidaysForYear(Y);
      const dtIso = hebCache[key];
      if (dtIso) {
        out.push(
          makeHoliday({
            date: dtIso,
            name,
            localName,
            country,
            subdivisions: subs || null,
            rule: `hebrew:${key}`
          })
        );
      }
    }
  }
  return out;
}

/** Day in April of the Qingming solar term (China Standard Time, valid 1900..2199). */
function qingmingDay(Y) {
  const yy = Y % 100;
  const c = Y < 2000 ? 5.59 : Y < 2100 ? 4.81 : 5.6;
  return Math.floor(yy * 0.2422 + c) - Math.floor((Y < 2000 ? yy - 1 : yy) / 4);
}

const FEAST_PATTERNS = {
  '10-1': /eid al[- ]fitr|id[- ]ul[- ]fitr|ramadan|ramazan|bayram \(fitr|korit/i,
  '12-10': /eid al[- ]adha|id[- ]ul[- ]|kurban|tabaski|sacrifice/i,
};

function inPeriod(entry, Y) {
  return (entry.from === undefined || Y >= entry.from) && (entry.to === undefined || Y <= entry.to);
}

/** Statutory weekend substitutes for rule sets that define them (CN, KR, TW). */
function applyObservedRules(list, spec, country) {
  const occupied = new Set(list.map((h) => h.date));
  const seen = new Set();
  const isFree = (d) => occupied.has(d) || dayOfWeek(d) === 0 || dayOfWeek(d) === 6;
  const out = [...list];
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  for (const h of sorted) {
    const dow = dayOfWeek(h.date);
    const shared = Boolean(spec.overlap) && seen.has(h.date);
    seen.add(h.date);
    if (spec.exclude?.includes(h.name)) continue;
    const onWeekend = dow === 0 || (dow === 6 && !spec.sundayOnly?.includes(h.name));
    if (!onWeekend && !shared) continue;
    const back = spec.mode === 'nearest' && !spec.nextOnly?.includes(h.name) && (shared ? dow !== 4 && dow !== 1 : dow === 6);
    let date = h.date;
    do date = addCalendarDays(date, back ? -1 : 1); while (isFree(date));
    occupied.add(date);
    out.push(makeHoliday({
      date,
      name: `${h.name} (Observed)`,
      localName: `${h.localName} (Observed)`,
      country,
      subdivisions: h.subdivisions,
      rule: `${h.rule} (weekend substitute)`
    }));
  }
  return out;
}

/**
 * Apply the documented corrections to a holiday list (bundled or live) of one country and year.
 * @param {string} country
 * @param {number} Y
 * @param {Array<object>} list
 * @returns {Array<object>}
 */
export function applyHolidayCorrections(country, Y, list) {
  return applyDatedCorrections(country, Y, applyRuleCorrections(country, Y, list));
}

/**
 * Dated corrections for a single year: days that no rule can derive, and regional days.
 * A nationwide day that some regions do not observe keeps `nationwide` and gains `exceptSubdivisions`.
 */
function applyDatedCorrections(country, Y, list) {
  const table = loadDatedCorrections()[country]?.[String(Y)];
  if (!table) return list;
  const drop = table.drop || {};
  const dropped = (h) => (h.date.startsWith(`${Y}-`) ? drop[h.date.slice(5)] : undefined);
  const added = (table.add || []).map(([day, name, localName, subs, estimated]) => makeHoliday({
    date: `${Y}-${day}`,
    name,
    localName,
    country,
    subdivisions: subs || null,
    rule: estimated ? 'dated (estimated)' : 'dated'
  }));
  const out = [];
  for (const h of [...list.filter((item) => dropped(item) !== 0), ...added]) {
    const regions = dropped(h);
    if (!Array.isArray(regions)) {
      out.push(h);
    } else if (h.nationwide) {
      out.push({ ...h, exceptSubdivisions: [...regions] });
    } else {
      const subdivisions = h.subdivisions.filter((sub) => !regions.includes(sub));
      if (subdivisions.length > 0) out.push({ ...h, subdivisions });
    }
  }
  return dedupAndSortHolidays(out);
}

/** Does a holiday apply in this region? */
export function appliesInSubdivision(h, subdivision) {
  return h.nationwide
    ? !h.exceptSubdivisions?.includes(subdivision)
    : Array.isArray(h.subdivisions) && h.subdivisions.includes(subdivision);
}

function applyRuleCorrections(country, Y, list) {
  const spec = loadCorrections();
  const easter = gregorianEaster(Y);
  const orthoEaster = orthodoxEaster(Y);
  const rep = spec.replace[country];
  if (rep && inPeriod(rep, Y)) {
    return dedupAndSortHolidays(
      applyObservedRules(evaluateCatalogRules(country, Y, rep.rules, easter, orthoEaster), rep.observed, country)
    );
  }
  let out = list;
  for (const entry of spec.remove[country] || []) {
    if (!inPeriod(entry, Y) || (entry.keepEvery && Y % entry.keepEvery === 0)) continue;
    out = out.filter((h) => !entry.names.includes(h.name));
  }
  for (const entry of spec.add[country] || []) {
    if (!inPeriod(entry, Y)) continue;
    const base = out;
    const extra = evaluateCatalogRules(country, Y, entry.rules, easter, orthoEaster).filter((h) => {
      const feast = /^hijri:(\d+)-(\d+)/.exec(h.rule);
      const pattern = feast && FEAST_PATTERNS[`${Number(feast[1])}-${Number(feast[2])}`];
      return !base.some((b) => b.nationwide && (b.date === h.date || (pattern && pattern.test(b.name) && b.rule !== 'gazetted'
        && Math.abs(Date.parse(b.date) - Date.parse(h.date)) <= 6 * 86_400_000)));
    });
    out = out.concat(extra);
  }
  return out === list ? list : dedupAndSortHolidays(out);
}

function compareText(a, b) {
  const left = [...a];
  const right = [...b];
  for (let i = 0; i < left.length && i < right.length; i++) {
    const diff = left[i].codePointAt(0) - right[i].codePointAt(0);
    if (diff !== 0) return diff;
  }
  return left.length - right.length;
}

function dedupAndSortHolidays(items) {
  const seen = new Set();
  const result = [];
  for (const h of items) {
    const subKey = h.subdivisions ? h.subdivisions.join(',') : '*';
    const key = `${h.date}|${h.name}|${subKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(h);
  }
  // Code point order, not locale order: the same list on every machine and in the Python port.
  return result.sort((a, b) => compareText(a.date, b.date) || compareText(a.name, b.name));
}

/**
 * Generate all statutory holidays for a country and year (before subdivision filtering).
 * @param {string} country
 * @param {number} year
 * @returns {Array<object>}
 */
export function generateCountryHolidays(country, year) {
  const Y = resolveYear(year);
  const list = applyHolidayCorrections(country, Y, generateBaseHolidays(country, Y));
  const own = list.filter((h) => Number(h.date.slice(0, 4)) === Y);
  // New Year's Day on a Saturday is observed on 31 December, which belongs to this year's list.
  if (Y < 2199 && dayOfWeek(formatIsoDate(Y + 1, 1, 1)) === 6) {
    const next = applyHolidayCorrections(country, Y + 1, generateBaseHolidays(country, Y + 1));
    own.push(...next.filter((h) => Number(h.date.slice(0, 4)) === Y));
    return applyDatedCorrections(country, Y, dedupAndSortHolidays(own));
  }
  return dedupAndSortHolidays(own);
}

function generateBaseHolidays(country, year) {
  const Y = resolveYear(year);
  const easter = gregorianEaster(Y);
  const orthoEaster = orthodoxEaster(Y);
  const list = [];

  const fixed = (m, d, name, localName, subdivisions = null, extra = {}) => {
    const item = makeHoliday({
      date: formatIsoDate(Y, m, d),
      name,
      localName,
      country,
      subdivisions,
      type: extra.type || 'public',
      rule: extra.rule || `fixed:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    });
    if (extra.shiftNextWeekday) item.shiftNextWeekday = true;
    list.push(item);
  };

  const easterOffset = (offset, name, localName, subdivisions = null, ortho = false) => {
    const base = ortho ? orthoEaster : easter;
    const prefix = ortho ? 'orthodox_easter' : 'easter';
    const sign = offset >= 0 ? `+${offset}` : `${offset}`;
    list.push(
      makeHoliday({
        date: addCalendarDays(base, offset),
        name,
        localName,
        country,
        subdivisions,
        type: 'public',
        rule: offset === 0 ? prefix : `${prefix}${sign}`
      })
    );
  };

  const nthDow = (m, dow, n, name, localName, subdivisions = null) => {
    const dowNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const nLabel = n === -1 ? 'last' : `${n}th`;
    list.push(
      makeHoliday({
        date: nthWeekdayOfMonth(Y, m, dow, n),
        name,
        localName,
        country,
        subdivisions,
        type: 'public',
        rule: `nth_weekday:${m}:${nLabel}_${dowNames[dow]}`
      })
    );
  };

  switch (country) {
    case 'DE': {
      fixed(1, 1, "New Year's Day", 'Neujahr');
      easterOffset(-2, 'Good Friday', 'Karfreitag');
      easterOffset(1, 'Easter Monday', 'Ostermontag');
      fixed(5, 1, 'Labour Day', 'Tag der Arbeit');
      easterOffset(39, 'Ascension Day', 'Christi Himmelfahrt');
      easterOffset(50, 'Whit Monday', 'Pfingstmontag');
      fixed(10, 3, 'German Unity Day', 'Tag der Deutschen Einheit');
      fixed(12, 25, 'Christmas Day', '1. Weihnachtstag');
      fixed(12, 26, 'Second Day of Christmas', '2. Weihnachtstag');

      fixed(1, 6, 'Epiphany', 'Heilige Drei Könige', ['DE-BW', 'DE-BY', 'DE-ST']);
      const frauentagStates = Y >= 2023 ? ['DE-BE', 'DE-MV'] : Y >= 2019 ? ['DE-BE'] : [];
      if (frauentagStates.length > 0) {
        fixed(3, 8, "International Women's Day", 'Internationaler Frauentag', frauentagStates);
      }
      easterOffset(0, 'Easter Sunday', 'Ostersonntag', ['DE-BB']);
      easterOffset(49, 'Whit Sunday', 'Pfingstsonntag', ['DE-BB']);
      easterOffset(60, 'Corpus Christi', 'Fronleichnam', [
        'DE-BW', 'DE-BY', 'DE-HE', 'DE-NW', 'DE-RP', 'DE-SL'
      ]);
      fixed(8, 15, 'Assumption Day', 'Mariä Himmelfahrt', ['DE-BY', 'DE-SL']);
      if (Y >= 2019) {
        fixed(9, 20, "World Children's Day", 'Weltkindertag', ['DE-TH']);
      }
      if (Y === 2017) {
        fixed(10, 31, 'Reformation Day', 'Reformationstag', null);
      } else {
        const refStates =
          Y >= 2018
            ? ['DE-BB', 'DE-HB', 'DE-HH', 'DE-MV', 'DE-NI', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH']
            : ['DE-BB', 'DE-MV', 'DE-SN', 'DE-ST', 'DE-TH'];
        fixed(10, 31, 'Reformation Day', 'Reformationstag', refStates);
      }
      fixed(11, 1, "All Saints' Day", 'Allerheiligen', [
        'DE-BW', 'DE-BY', 'DE-NW', 'DE-RP', 'DE-SL'
      ]);
      list.push(
        makeHoliday({
          date: weekdayBefore(Y, 11, 23, 3),
          name: 'Repentance and Prayer Day',
          localName: 'Buß- und Bettag',
          country: 'DE',
          subdivisions: ['DE-SN'],
          type: 'public',
          rule: 'wednesday_before:11-23'
        })
      );
      break;
    }

    case 'AT': {
      fixed(1, 1, "New Year's Day", 'Neujahr');
      fixed(1, 6, 'Epiphany', 'Heilige Drei Könige');
      easterOffset(1, 'Easter Monday', 'Ostermontag');
      fixed(5, 1, 'National Holiday / Labour Day', 'Staatsfeiertag');
      easterOffset(39, 'Ascension Day', 'Christi Himmelfahrt');
      easterOffset(50, 'Whit Monday', 'Pfingstmontag');
      easterOffset(60, 'Corpus Christi', 'Fronleichnam');
      fixed(8, 15, 'Assumption Day', 'Mariä Himmelfahrt');
      fixed(10, 26, 'Austrian National Day', 'Nationalfeiertag');
      fixed(11, 1, "All Saints' Day", 'Allerheiligen');
      fixed(12, 8, 'Immaculate Conception', 'Mariä Empfängnis');
      fixed(12, 25, 'Christmas Day', 'Christtag');
      fixed(12, 26, "St. Stephen's Day", 'Stefanitag');

      fixed(3, 19, "St. Joseph's Day", 'Josefstag', ['AT-2', 'AT-6', 'AT-7', 'AT-8']);
      fixed(5, 4, "St. Florian's Day", 'Florianitag', ['AT-4']);
      fixed(9, 24, "St. Rupert's Day", 'Rupertitag', ['AT-5']);
      fixed(10, 10, 'Carinthian Plebiscite Day', 'Tag der Volksabstimmung', ['AT-2']);
      fixed(11, 11, "St. Martin's Day", 'Martinstag', ['AT-1']);
      fixed(11, 15, "St. Leopold's Day", 'Leopolditag', ['AT-3', 'AT-9']);
      break;
    }

    case 'CH': {
      fixed(1, 1, "New Year's Day", 'Neujahr');
      easterOffset(39, 'Ascension Day', 'Auffahrt');
      fixed(8, 1, 'Swiss National Day', 'Bundesfeiertag');
      fixed(12, 25, 'Christmas Day', 'Weihnachtstag');

      fixed(1, 2, "St. Berchtold's Day", 'Berchtoldstag', [
        'CH-ZH', 'CH-BE', 'CH-LU', 'CH-OW', 'CH-GL', 'CH-ZG', 'CH-FR',
        'CH-SO', 'CH-SH', 'CH-AG', 'CH-TG', 'CH-VD', 'CH-NE', 'CH-JU'
      ]);
      fixed(1, 6, 'Epiphany', 'Heilige Drei Könige', ['CH-UR', 'CH-SZ', 'CH-GR', 'CH-TI']);
      fixed(3, 19, "St. Joseph's Day", 'Josefstag', [
        'CH-LU', 'CH-UR', 'CH-SZ', 'CH-NW', 'CH-ZG', 'CH-GR', 'CH-TI', 'CH-VS'
      ]);
      easterOffset(-2, 'Good Friday', 'Karfreitag', [
        'CH-ZH', 'CH-BE', 'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-GL',
        'CH-ZG', 'CH-FR', 'CH-SO', 'CH-BS', 'CH-BL', 'CH-SH', 'CH-AR', 'CH-AI',
        'CH-SG', 'CH-GR', 'CH-AG', 'CH-TG', 'CH-VD', 'CH-NE', 'CH-GE', 'CH-JU'
      ]);
      easterOffset(1, 'Easter Monday', 'Ostermontag', [
        'CH-ZH', 'CH-BE', 'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-GL',
        'CH-ZG', 'CH-FR', 'CH-BS', 'CH-BL', 'CH-SH', 'CH-AR', 'CH-AI', 'CH-SG',
        'CH-GR', 'CH-AG', 'CH-TG', 'CH-TI', 'CH-VD', 'CH-GE', 'CH-JU'
      ]);
      fixed(5, 1, 'Labour Day', 'Tag der Arbeit', [
        'CH-ZH', 'CH-BS', 'CH-BL', 'CH-SH', 'CH-AG', 'CH-TG', 'CH-TI', 'CH-NE', 'CH-JU'
      ]);
      easterOffset(50, 'Whit Monday', 'Pfingstmontag', [
        'CH-ZH', 'CH-BE', 'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-GL',
        'CH-ZG', 'CH-FR', 'CH-BS', 'CH-BL', 'CH-SH', 'CH-AR', 'CH-AI', 'CH-SG',
        'CH-GR', 'CH-AG', 'CH-TG', 'CH-TI', 'CH-VD', 'CH-GE', 'CH-JU'
      ]);
      easterOffset(60, 'Corpus Christi', 'Fronleichnam', [
        'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-ZG', 'CH-FR',
        'CH-SO', 'CH-AI', 'CH-AG', 'CH-TI', 'CH-VS', 'CH-JU'
      ]);
      fixed(8, 15, 'Assumption Day', 'Mariä Himmelfahrt', [
        'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-ZG', 'CH-FR',
        'CH-SO', 'CH-AI', 'CH-AG', 'CH-TI', 'CH-VS', 'CH-JU'
      ]);
      const firstSunSep = nthWeekdayOfMonth(Y, 9, 0, 1);
      list.push(
        makeHoliday({
          date: addCalendarDays(firstSunSep, 4),
          name: 'Genevan Fast',
          localName: 'Jeûne genevois',
          country: 'CH',
          subdivisions: ['CH-GE'],
          type: 'public',
          rule: 'first_sunday_sep+4'
        })
      );
      const thirdSunSep = nthWeekdayOfMonth(Y, 9, 0, 3);
      list.push(
        makeHoliday({
          date: addCalendarDays(thirdSunSep, 1),
          name: 'Monday of the Federal Fast',
          localName: 'Lundi du Jeûne fédéral',
          country: 'CH',
          subdivisions: ['CH-VD'],
          type: 'public',
          rule: 'third_sunday_sep+1'
        })
      );
      fixed(11, 1, "All Saints' Day", 'Allerheiligen', [
        'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-GL', 'CH-ZG',
        'CH-FR', 'CH-SO', 'CH-AI', 'CH-SG', 'CH-AG', 'CH-TI', 'CH-VS', 'CH-JU'
      ]);
      fixed(12, 8, 'Immaculate Conception', 'Mariä Empfängnis', [
        'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-ZG', 'CH-FR',
        'CH-AI', 'CH-AG', 'CH-TI', 'CH-VS'
      ]);
      fixed(12, 26, "St. Stephen's Day", 'Stephanstag', [
        'CH-ZH', 'CH-BE', 'CH-LU', 'CH-UR', 'CH-SZ', 'CH-OW', 'CH-NW', 'CH-GL',
        'CH-ZG', 'CH-FR', 'CH-SO', 'CH-BS', 'CH-BL', 'CH-SH', 'CH-AR', 'CH-AI',
        'CH-SG', 'CH-GR', 'CH-AG', 'CH-TG', 'CH-TI', 'CH-NE'
      ]);
      fixed(12, 31, 'Restoration of the Republic', 'Restauration de la République', ['CH-GE']);
      break;
    }

    case 'FR': {
      fixed(1, 1, "New Year's Day", "Jour de l'An");
      easterOffset(-2, 'Good Friday', 'Vendredi Saint', ['FR-57', 'FR-67', 'FR-68']);
      easterOffset(1, 'Easter Monday', 'Lundi de Pâques');
      fixed(5, 1, 'Labour Day', 'Fête du Travail');
      fixed(5, 8, 'Victory in Europe Day', 'Victoire 1945');
      easterOffset(39, 'Ascension Day', 'Ascension');
      easterOffset(50, 'Whit Monday', 'Lundi de Pentecôte');
      fixed(7, 14, 'Bastille Day', 'Fête Nationale');
      fixed(8, 15, 'Assumption Day', 'Assomption');
      fixed(11, 1, "All Saints' Day", 'Toussaint');
      fixed(11, 11, 'Armistice Day', 'Armistice 1918');
      fixed(12, 25, 'Christmas Day', 'Noël');
      fixed(12, 26, "St. Stephen's Day", 'Saint-Étienne', ['FR-57', 'FR-67', 'FR-68']);
      break;
    }

    case 'IT': {
      fixed(1, 1, "New Year's Day", 'Capodanno');
      fixed(1, 6, 'Epiphany', 'Epifania');
      easterOffset(1, 'Easter Monday', "Lunedì dell'Angelo");
      fixed(4, 25, 'Liberation Day', 'Festa della Liberazione');
      fixed(5, 1, 'Labour Day', 'Festa dei Lavoratori');
      easterOffset(50, 'Whit Monday', 'Lunedì di Pentecoste', ['IT-BZ']);
      fixed(6, 2, 'Republic Day', 'Festa della Repubblica');
      fixed(6, 24, 'St. John the Baptist', 'San Giovanni Battista', ['IT-TO']);
      fixed(6, 29, 'Sts. Peter and Paul', 'Santi Pietro e Paolo', ['IT-RM']);
      fixed(8, 15, 'Assumption Day', 'Ferragosto');
      fixed(9, 19, 'St. Januarius', 'San Gennaro', ['IT-NA']);
      fixed(11, 1, "All Saints' Day", 'Tutti i Santi');
      fixed(12, 7, 'St. Ambrose', "Sant'Ambrogio", ['IT-MI']);
      fixed(12, 8, 'Immaculate Conception', 'Immacolata Concezione');
      fixed(12, 25, 'Christmas Day', 'Natale');
      fixed(12, 26, "St. Stephen's Day", 'Santo Stefano');
      break;
    }

    case 'ES': {
      fixed(1, 1, "New Year's Day", 'Año Nuevo');
      fixed(1, 6, 'Epiphany', 'Epifanía del Señor');
      fixed(2, 28, 'Andalusia Day', 'Día de Andalucía', ['ES-AN']);
      fixed(3, 19, "St. Joseph's Day", 'San José', ['ES-VC', 'ES-MC']);
      easterOffset(-3, 'Maundy Thursday', 'Jueves Santo', [
        'ES-MD', 'ES-AN', 'ES-PV', 'ES-GA', 'ES-AR', 'ES-AS', 'ES-CB', 'ES-CL', 'ES-CM', 'ES-CN', 'ES-EX', 'ES-IB', 'ES-MC', 'ES-NC', 'ES-RI'
      ]);
      easterOffset(-2, 'Good Friday', 'Viernes Santo');
      easterOffset(1, 'Easter Monday', 'Lunes de Pascua', ['ES-CT', 'ES-PV', 'ES-VC', 'ES-IB', 'ES-NC', 'ES-RI']);
      fixed(4, 23, 'St. George / Castile and León Day', 'San Jorge / Día de Aragón', ['ES-AR', 'ES-CL']);
      fixed(5, 1, 'Labour Day', 'Fiesta del Trabajo');
      fixed(5, 2, 'Community of Madrid Day', 'Fiesta de la Comunidad de Madrid', ['ES-MD']);
      fixed(6, 24, "St. John's Day", 'Sant Joan', ['ES-CT', 'ES-VC', 'ES-GA']);
      fixed(7, 25, 'St. James / National Day of Galicia', 'Santiago Apóstol', ['ES-GA', 'ES-MD', 'ES-PV', 'ES-NC']);
      fixed(8, 15, 'Assumption Day', 'Asunción de la Virgen');
      fixed(9, 11, 'National Day of Catalonia', 'Diada Nacional de Catalunya', ['ES-CT']);
      fixed(10, 9, 'Day of the Valencian Community', 'Dia de la Comunitat Valenciana', ['ES-VC']);
      fixed(10, 12, 'National Day of Spain', 'Fiesta Nacional de España');
      fixed(11, 1, "All Saints' Day", 'Todos los Santos');
      fixed(12, 6, 'Spanish Constitution Day', 'Día de la Constitución Española');
      fixed(12, 8, 'Immaculate Conception', 'Inmaculada Concepción');
      fixed(12, 25, 'Christmas Day', 'Natividad del Señor');
      fixed(12, 26, "St. Stephen's Day", 'Sant Esteve', ['ES-CT', 'ES-IB']);
      break;
    }

    case 'NL': {
      fixed(1, 1, "New Year's Day", 'Nieuwjaarsdag');
      easterOffset(-2, 'Good Friday', 'Goede Vrijdag');
      easterOffset(0, 'Easter Sunday', 'Eerste Paasdag');
      easterOffset(1, 'Easter Monday', 'Tweede Paasdag');
      const apr27Dow = dayOfWeek(formatIsoDate(Y, 4, 27));
      const kingsDay = apr27Dow === 0 ? 26 : 27;
      fixed(4, kingsDay, "King's Day", 'Koningsdag', null, { rule: 'fixed:04-27 (Sun->04-26)' });
      fixed(5, 5, 'Liberation Day', 'Bevrijdingsdag');
      easterOffset(39, 'Ascension Day', 'Hemelvaartsdag');
      easterOffset(49, 'Whit Sunday', 'Eerste Pinksterdag');
      easterOffset(50, 'Whit Monday', 'Tweede Pinksterdag');
      fixed(12, 25, 'Christmas Day', 'Eerste Kerstdag');
      fixed(12, 26, 'Second Day of Christmas', 'Tweede Kerstdag');
      break;
    }

    case 'BE': {
      fixed(1, 1, "New Year's Day", 'Nieuwjaar / Nouvel An');
      easterOffset(1, 'Easter Monday', 'Paasmaandag / Lundi de Pâques');
      fixed(5, 1, 'Labour Day', 'Dag van de Arbeid / Fête du Travail');
      easterOffset(39, 'Ascension Day', 'O.L.H. Hemelvaart / Ascension');
      easterOffset(50, 'Whit Monday', 'Pinkstermaandag / Lundi de Pentecôte');
      fixed(7, 11, 'Day of the Flemish Community', 'Feestdag van de Vlaamse Gemeenschap', ['BE-VLG']);
      fixed(7, 21, 'Belgian National Day', 'Nationale feestdag / Fête nationale');
      fixed(8, 15, 'Assumption Day', 'O.L.V. Hemelvaart / Assomption');
      fixed(9, 27, 'French Community Holiday', 'Fête de la Communauté française', ['BE-WAL']);
      fixed(11, 1, "All Saints' Day", 'Allerheiligen / Toussaint');
      fixed(11, 11, 'Armistice Day', 'Wapenstilstand / Armistice');
      fixed(12, 25, 'Christmas Day', 'Kerstmis / Noël');
      break;
    }

    case 'PL': {
      fixed(1, 1, "New Year's Day", 'Nowy Rok');
      fixed(1, 6, 'Epiphany', 'Święto Trzech Króli');
      easterOffset(0, 'Easter Sunday', 'Pierwszy dzień Wielkiej Nocy');
      easterOffset(1, 'Easter Monday', 'Drugi dzień Wielkiej Nocy');
      fixed(5, 1, 'Labour Day', 'Święto Państwowe');
      fixed(5, 3, 'Constitution Day', 'Święto Narodowe Trzeciego Maja');
      easterOffset(49, 'Pentecost Sunday', 'Pierwszy dzień Zielonych Świątek');
      easterOffset(60, 'Corpus Christi', 'Dzień Bożego Ciała');
      fixed(8, 15, 'Assumption of the Blessed Virgin Mary', 'Wniebowzięcie Najświętszej Maryi Panny');
      fixed(11, 1, "All Saints' Day", 'Wszystkich Świętych');
      fixed(11, 11, 'National Independence Day', 'Narodowe Święto Niepodległości');
      if (Y >= 2025) {
        fixed(12, 24, 'Christmas Eve', 'Wigilia Bożego Narodzenia');
      }
      fixed(12, 25, 'Christmas Day', 'Pierwszy dzień Bożego Narodzenia');
      fixed(12, 26, 'Second Day of Christmas', 'Drugi dzień Bożego Narodzenia');
      break;
    }

    case 'SE': {
      fixed(1, 1, "New Year's Day", 'Nyårsdagen');
      fixed(1, 6, 'Epiphany', 'Trettondedag jul');
      easterOffset(-2, 'Good Friday', 'Långfredagen');
      easterOffset(0, 'Easter Sunday', 'Påskdagen');
      easterOffset(1, 'Easter Monday', 'Annandag påsk');
      fixed(5, 1, 'May Day', 'Första maj');
      easterOffset(39, 'Ascension Day', 'Kristi himmelsfärdsdag');
      easterOffset(49, 'Pentecost Sunday', 'Pingstdagen');
      fixed(6, 6, 'National Day of Sweden', 'Sveriges nationaldag');
      const midsummerDay = weekdayOnOrAfter(Y, 6, 20, 6);
      list.push(
        makeHoliday({
          date: addCalendarDays(midsummerDay, -1),
          name: 'Midsummer Eve',
          localName: 'Midsommarafton',
          country: 'SE',
          type: 'public',
          rule: 'friday_between:06-19..06-25'
        })
      );
      list.push(
        makeHoliday({
          date: midsummerDay,
          name: 'Midsummer Day',
          localName: 'Midsommardagen',
          country: 'SE',
          type: 'public',
          rule: 'saturday_between:06-20..06-26'
        })
      );
      list.push(
        makeHoliday({
          date: weekdayOnOrAfter(Y, 10, 31, 6),
          name: "All Saints' Day",
          localName: 'Alla helgons dag',
          country: 'SE',
          type: 'public',
          rule: 'saturday_between:10-31..11-06'
        })
      );
      fixed(12, 24, 'Christmas Eve', 'Julafton');
      fixed(12, 25, 'Christmas Day', 'Juldagen');
      fixed(12, 26, 'Second Day of Christmas', 'Annandag jul');
      fixed(12, 31, "New Year's Eve", 'Nyårsafton');
      break;
    }

    case 'NO': {
      fixed(1, 1, "New Year's Day", 'Første nyttårsdag');
      easterOffset(-3, 'Maundy Thursday', 'Skjærtorsdag');
      easterOffset(-2, 'Good Friday', 'Langfredag');
      easterOffset(0, 'Easter Sunday', 'Første påskedag');
      easterOffset(1, 'Easter Monday', 'Andre påskedag');
      fixed(5, 1, 'Labour Day', 'Arbeidernes dag');
      fixed(5, 17, 'Constitution Day', 'Grunnlovsdagen');
      easterOffset(39, 'Ascension Day', 'Kristi himmelfartsdag');
      easterOffset(49, 'Whit Sunday', 'Første pinsedag');
      easterOffset(50, 'Whit Monday', 'Andre pinsedag');
      fixed(12, 25, 'Christmas Day', 'Første juledag');
      fixed(12, 26, "St. Stephen's Day", 'Andre juledag');
      break;
    }

    case 'FI': {
      fixed(1, 1, "New Year's Day", 'Uudenvuodenpäivä');
      fixed(1, 6, 'Epiphany', 'Loppiainen');
      easterOffset(-2, 'Good Friday', 'Pitkäperjantai');
      easterOffset(0, 'Easter Sunday', 'Pääsiäispäivä');
      easterOffset(1, 'Easter Monday', 'Toinen pääsiäispäivä');
      fixed(5, 1, 'May Day', 'Vappu');
      easterOffset(39, 'Ascension Day', 'Helatorstai');
      easterOffset(49, 'Pentecost', 'Helluntaipäivä');
      const fiMidsummerDay = weekdayOnOrAfter(Y, 6, 20, 6);
      list.push(
        makeHoliday({
          date: addCalendarDays(fiMidsummerDay, -1),
          name: 'Midsummer Eve',
          localName: 'Juhannusaatto',
          country: 'FI',
          type: 'public',
          rule: 'friday_between:06-19..06-25'
        })
      );
      list.push(
        makeHoliday({
          date: fiMidsummerDay,
          name: 'Midsummer Day',
          localName: 'Juhannuspäivä',
          country: 'FI',
          type: 'public',
          rule: 'saturday_between:06-20..06-26'
        })
      );
      list.push(
        makeHoliday({
          date: weekdayOnOrAfter(Y, 10, 31, 6),
          name: "All Saints' Day",
          localName: 'Pyhäinpäivä',
          country: 'FI',
          type: 'public',
          rule: 'saturday_between:10-31..11-06'
        })
      );
      fixed(12, 6, 'Independence Day', 'Itsenäisyyspäivä');
      fixed(12, 24, 'Christmas Eve', 'Jouluaatto');
      fixed(12, 25, 'Christmas Day', 'Joulupäivä');
      fixed(12, 26, "St. Stephen's Day", 'Tapaninpäivä');
      break;
    }

    case 'DK': {
      fixed(1, 1, "New Year's Day", 'Nytårsdag');
      easterOffset(-3, 'Maundy Thursday', 'Skærtorsdag');
      easterOffset(-2, 'Good Friday', 'Langfredag');
      easterOffset(0, 'Easter Sunday', 'Påskedag');
      easterOffset(1, 'Easter Monday', '2. påskedag');
      if (Y <= 2023) {
        easterOffset(26, 'General Prayer Day', 'Store bededag');
      }
      easterOffset(39, 'Ascension Day', 'Kristi himmelfartsdag');
      easterOffset(49, 'Whit Sunday', 'Pinsedag');
      easterOffset(50, 'Whit Monday', '2. pinsedag');
      fixed(6, 5, 'Constitution Day', 'Grundlovsdag');
      fixed(12, 25, 'Christmas Day', 'Juledag');
      fixed(12, 26, 'Second Day of Christmas', '2. juledag');
      break;
    }

    case 'GB': {
      fixed(1, 1, "New Year's Day", "New Year's Day", null, { shiftNextWeekday: true });
      fixed(1, 2, '2nd January', '2nd January', ['GB-SCT'], { shiftNextWeekday: true });
      fixed(3, 17, "St. Patrick's Day", "St. Patrick's Day", ['GB-NIR'], { shiftNextWeekday: true });
      easterOffset(-2, 'Good Friday', 'Good Friday');
      easterOffset(1, 'Easter Monday', 'Easter Monday', ['GB-ENG', 'GB-WLS', 'GB-NIR']);
      nthDow(5, 1, 1, 'Early May Bank Holiday', 'Early May Bank Holiday');
      nthDow(5, 1, -1, 'Spring Bank Holiday', 'Spring Bank Holiday');
      fixed(7, 12, 'Battle of the Boyne (Orangemen’s Day)', 'Battle of the Boyne', ['GB-NIR'], {
        shiftNextWeekday: true
      });
      nthDow(8, 1, 1, 'Summer Bank Holiday (Scotland)', 'Summer Bank Holiday', ['GB-SCT']);
      nthDow(8, 1, -1, 'Summer Bank Holiday', 'Summer Bank Holiday', [
        'GB-ENG', 'GB-WLS', 'GB-NIR'
      ]);
      fixed(11, 30, "St. Andrew's Day", "St. Andrew's Day", ['GB-SCT'], { shiftNextWeekday: true });
      fixed(12, 25, 'Christmas Day', 'Christmas Day', null, { shiftNextWeekday: true });
      fixed(12, 26, 'Boxing Day', 'Boxing Day', null, { shiftNextWeekday: true });
      return applyNextWeekdaySubstitute(list, 'GB');
    }

    case 'IE': {
      fixed(1, 1, "New Year's Day", 'Lá Caille', null, { shiftNextWeekday: true });
      if (Y >= 2023) {
        const feb1Dow = dayOfWeek(formatIsoDate(Y, 2, 1));
        if (feb1Dow === 5) {
          fixed(2, 1, "St. Brigid's Day", 'Lá Fhéile Bríde');
        } else {
          nthDow(2, 1, 1, "St. Brigid's Day", 'Lá Fhéile Bríde');
        }
      }
      fixed(3, 17, "St. Patrick's Day", 'Lá Fhéile Pádraig', null, { shiftNextWeekday: true });
      easterOffset(1, 'Easter Monday', 'Luan Cásca');
      nthDow(5, 1, 1, 'May Bank Holiday', 'Lá Bealtaine');
      nthDow(6, 1, 1, 'June Bank Holiday', 'Lá Saoire i mí an Mheithimh');
      nthDow(8, 1, 1, 'August Bank Holiday', 'Lá Saoire i mí Lúnasa');
      nthDow(10, 1, -1, 'October Bank Holiday', 'Lá Saoire i mí Dheireadh Fómhair');
      fixed(12, 25, 'Christmas Day', 'Lá Nollag', null, { shiftNextWeekday: true });
      fixed(12, 26, "St. Stephen's Day", 'Lá Fhéile Stiofáin', null, { shiftNextWeekday: true });
      return applyNextWeekdaySubstitute(list, 'IE');
    }

    case 'US': {
      const addUsFederal = (m, d, name, subs = null) => {
        const iso = formatIsoDate(Y, m, d);
        fixed(m, d, name, name, subs);
        const dow = dayOfWeek(iso);
        if (dow === 6) {
          list.push(
            makeHoliday({
              date: addCalendarDays(iso, -1),
              name: `${name} (Observed)`,
              localName: `${name} (Observed)`,
              country: 'US',
              subdivisions: subs,
              type: 'public',
              rule: `observed_fri:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            })
          );
        } else if (dow === 0) {
          list.push(
            makeHoliday({
              date: addCalendarDays(iso, 1),
              name: `${name} (Observed)`,
              localName: `${name} (Observed)`,
              country: 'US',
              subdivisions: subs,
              type: 'public',
              rule: `observed_mon:${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            })
          );
        }
      };

      addUsFederal(1, 1, "New Year's Day");
      nthDow(1, 1, 3, 'Martin Luther King Jr. Day', 'Martin Luther King Jr. Day');
      nthDow(2, 1, 3, "Washington's Birthday (Presidents' Day)", "Presidents' Day");
      fixed(3, 31, 'Cesar Chavez Day', 'Cesar Chavez Day', ['US-CA']);
      nthDow(4, 1, 3, "Patriots' Day", "Patriots' Day", ['US-MA', 'US-ME']);
      fixed(4, 16, 'Emancipation Day', 'Emancipation Day', ['US-DC']);
      nthDow(5, 1, -1, 'Memorial Day', 'Memorial Day');
      if (Y >= 2021) {
        addUsFederal(6, 19, 'Juneteenth National Independence Day');
      }
      addUsFederal(7, 4, 'Independence Day');
      nthDow(9, 1, 1, 'Labor Day', 'Labor Day');
      nthDow(10, 1, 2, 'Columbus Day / Indigenous Peoples’ Day', 'Columbus Day');
      addUsFederal(11, 11, 'Veterans Day');
      const thanksgiving = nthWeekdayOfMonth(Y, 11, 4, 4);
      list.push(
        makeHoliday({
          date: thanksgiving,
          name: 'Thanksgiving Day',
          localName: 'Thanksgiving Day',
          country: 'US',
          type: 'public',
          rule: 'nth_weekday:11:4th_Thu'
        })
      );
      list.push(
        makeHoliday({
          date: addCalendarDays(thanksgiving, 1),
          name: 'Day after Thanksgiving',
          localName: 'Day after Thanksgiving',
          country: 'US',
          subdivisions: ['US-CA', 'US-TX', 'US-FL', 'US-IL', 'US-PA', 'US-MI', 'US-WA'],
          type: 'public',
          rule: 'nth_weekday:11:4th_Thu+1'
        })
      );
      addUsFederal(12, 25, 'Christmas Day');
      break;
    }

    case 'CA': {
      fixed(1, 1, "New Year's Day", "New Year's Day / Jour de l'An", null, { shiftNextWeekday: true });
      nthDow(2, 1, 3, 'Family Day / Louis Riel / Islander Day', 'Family Day', [
        'CA-ON', 'CA-BC', 'CA-AB', 'CA-NS', 'CA-MB', 'CA-NB', 'CA-PE', 'CA-SK'
      ]);
      easterOffset(-2, 'Good Friday', 'Good Friday / Vendredi saint');
      easterOffset(1, 'Easter Monday', 'Easter Monday / Lundi de Pâques', ['CA-QC']);
      list.push(
        makeHoliday({
          date: weekdayBefore(Y, 5, 25, 1),
          name: 'Victoria Day',
          localName: 'Victoria Day / Journée nationale des patriotes',
          country: 'CA',
          type: 'public',
          rule: 'monday_before:05-25'
        })
      );
      fixed(6, 21, 'National Indigenous Peoples Day', 'National Indigenous Peoples Day', ['CA-NT', 'CA-NU', 'CA-YT']);
      fixed(6, 24, 'Saint-Jean-Baptiste Day', 'Fête nationale du Québec', ['CA-QC'], {
        shiftNextWeekday: true
      });
      fixed(7, 1, 'Canada Day', 'Canada Day / Fête du Canada', null, { shiftNextWeekday: true });
      nthDow(8, 1, 1, 'Civic Holiday', 'Civic Holiday', [
        'CA-ON', 'CA-BC', 'CA-AB', 'CA-NS', 'CA-MB', 'CA-NB', 'CA-NT', 'CA-NU', 'CA-SK'
      ]);
      nthDow(9, 1, 1, 'Labour Day', 'Labour Day / Fête du Travail');
      if (Y >= 2021) {
        fixed(
          9,
          30,
          'National Day for Truth and Reconciliation',
          'Journée nationale de la vérité et de la réconciliation',
          null,
          { shiftNextWeekday: true }
        );
      }
      nthDow(10, 1, 2, 'Thanksgiving Day', 'Thanksgiving / Action de grâce');
      fixed(11, 11, 'Remembrance Day', 'Remembrance Day / Jour du Souvenir', [
        'CA-BC', 'CA-AB', 'CA-NS', 'CA-NB', 'CA-NL', 'CA-NT', 'CA-NU', 'CA-PE', 'CA-SK', 'CA-YT'
      ], {
        shiftNextWeekday: true
      });
      fixed(12, 25, 'Christmas Day', 'Christmas Day / Noël', null, { shiftNextWeekday: true });
      fixed(12, 26, 'Boxing Day', 'Boxing Day / Lendemain de Noël', ['CA-ON'], {
        shiftNextWeekday: true
      });
      return applyNextWeekdaySubstitute(list, 'CA');
    }

    case 'AU': {
      fixed(1, 1, "New Year's Day", "New Year's Day", null, { shiftNextWeekday: true });
      fixed(1, 26, 'Australia Day', 'Australia Day', null, { shiftNextWeekday: true });
      nthDow(3, 1, 1, 'Labour Day (WA)', 'Labour Day', ['AU-WA']);
      nthDow(3, 1, 2, 'Labour Day / Canberra Day', 'Labour Day', ['AU-VIC', 'AU-TAS', 'AU-ACT', 'AU-SA']);
      easterOffset(-2, 'Good Friday', 'Good Friday');
      easterOffset(-1, 'Easter Saturday', 'Easter Saturday', [
        'AU-NSW', 'AU-VIC', 'AU-QLD', 'AU-SA', 'AU-ACT', 'AU-NT'
      ]);
      easterOffset(0, 'Easter Sunday', 'Easter Sunday', ['AU-NSW', 'AU-VIC', 'AU-QLD', 'AU-ACT']);
      easterOffset(1, 'Easter Monday', 'Easter Monday');
      fixed(4, 25, 'Anzac Day', 'Anzac Day');
      nthDow(5, 1, 1, 'Labour Day (QLD/NT)', 'Labour Day / May Day', ['AU-QLD', 'AU-NT']);
      nthDow(6, 1, 2, "King's Birthday", "King's Birthday", [
        'AU-NSW', 'AU-VIC', 'AU-SA', 'AU-TAS', 'AU-ACT', 'AU-NT'
      ]);
      nthDow(10, 1, 1, 'Labour Day (NSW/ACT/SA)', 'Labour Day', ['AU-NSW', 'AU-ACT', 'AU-SA', 'AU-QLD']);
      nthDow(11, 2, 1, 'Melbourne Cup Day', 'Melbourne Cup Day', ['AU-VIC']);
      fixed(12, 25, 'Christmas Day', 'Christmas Day', null, { shiftNextWeekday: true });
      fixed(12, 26, 'Boxing Day / Proclamation Day', 'Boxing Day', null, { shiftNextWeekday: true });
      return applyNextWeekdaySubstitute(list, 'AU');
    }

    case 'NZ': {
      fixed(1, 1, "New Year's Day", "New Year's Day", null, { shiftNextWeekday: true });
      fixed(1, 2, "Day after New Year's Day", "Day after New Year's Day", null, {
        shiftNextWeekday: true
      });
      fixed(2, 6, 'Waitangi Day', 'Waitangi Day', null, { shiftNextWeekday: true });
      easterOffset(-2, 'Good Friday', 'Good Friday');
      easterOffset(1, 'Easter Monday', 'Easter Monday');
      fixed(4, 25, 'Anzac Day', 'Anzac Day', null, { shiftNextWeekday: true });
      nthDow(6, 1, 1, "King's Birthday", "King's Birthday");
      nthDow(10, 1, 4, 'Labour Day', 'Labour Day');
      fixed(12, 25, 'Christmas Day', 'Christmas Day', null, { shiftNextWeekday: true });
      fixed(12, 26, 'Boxing Day', 'Boxing Day', null, { shiftNextWeekday: true });
      return applyNextWeekdaySubstitute(list, 'NZ');
    }

    case 'JP': {
      fixed(1, 1, "New Year's Day", '元日 (Ganjitsu)');
      nthDow(1, 1, 2, 'Coming of Age Day', '成人の日 (Seijin no Hi)');
      fixed(2, 11, 'National Foundation Day', '建国記念の日 (Kenkoku Kinen no Hi)');
      if (Y >= 2020) {
        fixed(2, 23, "The Emperor's Birthday", '天皇誕生日 (Tennō Tanjōbi)');
      } else if (Y <= 2018) {
        fixed(12, 23, "The Emperor's Birthday", '天皇誕生日 (Tennō Tanjōbi)');
      }
      const vernal = japaneseVernalEquinox(Y);
      list.push(
        makeHoliday({
          date: vernal,
          name: 'Vernal Equinox Day',
          localName: '春分の日 (Shunbun no Hi)',
          country: 'JP',
          type: 'public',
          rule: 'astronomical:vernal_equinox'
        })
      );
      fixed(4, 29, 'Shōwa Day', '昭和の日 (Shōwa no Hi)');
      fixed(5, 3, 'Constitution Memorial Day', '憲法記念日 (Kenpō Kinenbi)');
      fixed(5, 4, 'Greenery Day', 'みどりの日 (Midori no Hi)');
      fixed(5, 5, "Children's Day", 'こどもの日 (Kodomo no Hi)');
      nthDow(7, 1, 3, 'Marine Day', '海の日 (Umi no Hi)');
      if (Y >= 2016) {
        fixed(8, 11, 'Mountain Day', '山の日 (Yama no Hi)');
      }
      const keiro = nthWeekdayOfMonth(Y, 9, 1, 3);
      nthDow(9, 1, 3, 'Respect for the Aged Day', '敬老の日 (Keirō no Hi)');
      const autumnal = japaneseAutumnalEquinox(Y);
      if (addCalendarDays(keiro, 2) === autumnal) {
        list.push(
          makeHoliday({
            date: addCalendarDays(keiro, 1),
            name: "Citizens' Holiday",
            localName: '国民の休日 (Kokumin no Kyūjitsu)',
            country: 'JP',
            type: 'public',
            rule: 'citizens_holiday_bridge'
          })
        );
      }
      list.push(
        makeHoliday({
          date: autumnal,
          name: 'Autumnal Equinox Day',
          localName: '秋分の日 (Shūbun no Hi)',
          country: 'JP',
          type: 'public',
          rule: 'astronomical:autumnal_equinox'
        })
      );
      nthDow(10, 1, 2, 'Sports Day', 'スポーツの日 (Supōtsu no Hi)');
      fixed(11, 3, 'Culture Day', '文化の日 (Bunka no Hi)');
      fixed(11, 23, 'Labor Thanksgiving Day', '勤労感謝の日 (Kinrō Kansha no Hi)');

      const occupied = new Set(list.map((h) => h.date));
      const substitutes = [];
      for (const h of list) {
        if (dayOfWeek(h.date) === 0) {
          let subDate = addCalendarDays(h.date, 1);
          while (occupied.has(subDate)) {
            subDate = addCalendarDays(subDate, 1);
          }
          occupied.add(subDate);
          substitutes.push(
            makeHoliday({
              date: subDate,
              name: `${h.name} (Substitute Holiday)`,
              localName: '振替休日 (Furikae Kyūjitsu)',
              country: 'JP',
              type: 'public',
              rule: `${h.rule} (furikae_kyujitsu)`
            })
          );
        }
      }
      list.push(...substitutes);
      break;
    }

    case 'BR': {
      fixed(1, 1, "New Year's Day", 'Confraternização Universal');
      easterOffset(-48, 'Carnival Monday', 'Segunda-feira de Carnaval');
      easterOffset(-47, 'Carnival Tuesday', 'Terça-feira de Carnaval');
      easterOffset(-2, 'Good Friday', 'Sexta-feira da Paixão');
      fixed(4, 21, 'Tiradentes Day', 'Tiradentes');
      fixed(5, 1, 'Labour Day', 'Dia do Trabalhador');
      easterOffset(60, 'Corpus Christi', 'Corpus Christi');
      fixed(7, 9, 'Constitutionalist Revolution Day', 'Revolução Constitucionalista', ['BR-SP']);
      fixed(9, 7, 'Independence Day', 'Independência do Brasil');
      fixed(10, 12, 'Our Lady of Aparecida', 'Nossa Senhora Aparecida');
      fixed(11, 2, "All Souls' Day", 'Finados');
      fixed(11, 15, 'Republic Proclamation Day', 'Proclamação da República');
      if (Y >= 2024) {
        fixed(11, 20, 'Black Awareness Day', 'Dia Nacional de Zumbi e da Consciência Negra');
      } else {
        fixed(11, 20, 'Black Awareness Day', 'Dia da Consciência Negra', ['BR-SP', 'BR-RJ']);
      }
      fixed(12, 25, 'Christmas Day', 'Natal');
      break;
    }

    case 'MX': {
      fixed(1, 1, "New Year's Day", 'Año Nuevo');
      nthDow(2, 1, 1, 'Constitution Day', 'Día de la Constitución');
      nthDow(3, 1, 3, "Benito Juárez's Birthday", 'Natalicio de Benito Juárez');
      easterOffset(-3, 'Maundy Thursday', 'Jueves Santo');
      easterOffset(-2, 'Good Friday', 'Viernes Santo');
      fixed(5, 1, 'Labour Day', 'Día del Trabajo');
      fixed(9, 16, 'Independence Day', 'Día de la Independencia');
      if (Y >= 2024 && (Y - 2024) % 6 === 0) {
        fixed(10, 1, 'Presidential Inauguration Day', 'Transmisión del Poder Ejecutivo Federal');
      }
      nthDow(11, 1, 3, 'Revolution Day', 'Día de la Revolución');
      fixed(12, 25, 'Christmas Day', 'Navidad');
      break;
    }

    case 'ZA': {
      fixed(1, 1, "New Year's Day", "New Year's Day");
      fixed(3, 21, 'Human Rights Day', 'Human Rights Day');
      easterOffset(-2, 'Good Friday', 'Good Friday');
      easterOffset(1, 'Family Day', 'Family Day');
      fixed(4, 27, 'Freedom Day', 'Freedom Day');
      fixed(5, 1, "Workers' Day", "Workers' Day");
      fixed(6, 16, 'Youth Day', 'Youth Day');
      fixed(8, 9, "National Women's Day", "National Women's Day");
      fixed(9, 24, 'Heritage Day', 'Heritage Day');
      fixed(12, 16, 'Day of Reconciliation', 'Day of Reconciliation');
      fixed(12, 25, 'Christmas Day', 'Christmas Day');
      fixed(12, 26, 'Day of Goodwill', 'Day of Goodwill');

      const occupied = new Set(list.map((h) => h.date));
      const zaSubs = [];
      for (const h of list) {
        if (dayOfWeek(h.date) === 0) {
          let nextMon = addCalendarDays(h.date, 1);
          while (occupied.has(nextMon)) {
            nextMon = addCalendarDays(nextMon, 1);
          }
          occupied.add(nextMon);
          zaSubs.push(
            makeHoliday({
              date: nextMon,
              name: `${h.name} (Observed)`,
              localName: `${h.localName} (Observed)`,
              country: 'ZA',
              type: 'public',
              rule: `${h.rule} (Sun->Mon)`
            })
          );
        }
      }
      list.push(...zaSubs);
      break;
    }

    case 'PT': {
      fixed(1, 1, "New Year's Day", 'Ano Novo');
      easterOffset(-47, 'Carnival', 'Carnaval');
      easterOffset(-2, 'Good Friday', 'Sexta-feira Santa');
      easterOffset(0, 'Easter Sunday', 'Domingo de Páscoa');
      fixed(4, 25, 'Freedom Day', 'Dia da Liberdade');
      fixed(5, 1, 'Labour Day', 'Dia do Trabalhador');
      fixed(6, 10, 'Portugal Day', 'Dia de Portugal, de Camões e das Comunidades Portuguesas');
      fixed(6, 13, "St. Anthony's Day", 'Dia de Santo António', ['PT-11', 'PT-LI']);
      fixed(6, 24, "St. John's Day", 'Dia de São João', ['PT-13', 'PT-PO']);
      easterOffset(60, 'Corpus Christi', 'Corpo de Deus');
      fixed(8, 15, 'Assumption Day', 'Assunção de Nossa Senhora');
      fixed(10, 5, 'Republic Day', 'Implantação da República');
      fixed(11, 1, "All Saints' Day", 'Dia de Todos os Santos');
      fixed(12, 1, 'Restoration of Independence', 'Restauração da Independência');
      fixed(12, 8, 'Immaculate Conception', 'Imaculada Conceição');
      fixed(12, 25, 'Christmas Day', 'Dia de Natal');
      break;
    }

    case 'CZ': {
      fixed(1, 1, "New Year's Day / Restoration Day", 'Den obnovy samostatného českého státu');
      easterOffset(-2, 'Good Friday', 'Velký pátek');
      easterOffset(1, 'Easter Monday', 'Velikonoční pondělí');
      fixed(5, 1, 'Labour Day', 'Svátek práce');
      fixed(5, 8, 'Victory in Europe Day', 'Den vítězství');
      fixed(7, 5, 'Sts. Cyril and Methodius Day', 'Den slovanských věrozvěstů Cyrila a Metoděje');
      fixed(7, 6, 'Jan Hus Day', 'Den upálení mistra Jana Husa');
      fixed(9, 28, 'Czech Statehood Day', 'Den české státnosti');
      fixed(10, 28, 'Independent Czechoslovak State Day', 'Den vzniku samostatného československého státu');
      fixed(11, 17, 'Struggle for Freedom and Democracy Day', 'Den boje za svobodu a demokracii');
      fixed(12, 24, 'Christmas Eve', 'Štědrý den');
      fixed(12, 25, 'Christmas Day', '1. svátek vánoční');
      fixed(12, 26, "St. Stephen's Day", '2. svátek vánoční');
      break;
    }

    case 'HU': {
      fixed(1, 1, "New Year's Day", 'Újév');
      fixed(3, 15, '1848 Revolution Memorial Day', 'Nemzeti ünnep');
      easterOffset(-2, 'Good Friday', 'Nagypéntek');
      easterOffset(0, 'Easter Sunday', 'Húsvétvasárnap');
      easterOffset(1, 'Easter Monday', 'Húsvéthétfő');
      fixed(5, 1, 'Labour Day', 'A munka ünnepe');
      easterOffset(49, 'Pentecost Sunday', 'Pünkösdvasárnap');
      easterOffset(50, 'Pentecost Monday', 'Pünkösdhétfő');
      fixed(8, 20, "St. Stephen's Day", 'Az államalapítás ünnepe');
      fixed(10, 23, '1956 Revolution Memorial Day', 'Nemzeti ünnep');
      fixed(11, 1, "All Saints' Day", 'Mindenszentek');
      fixed(12, 25, 'Christmas Day', 'Karácsony');
      fixed(12, 26, 'Second Day of Christmas', 'Karácsony másnapja');
      break;
    }

    case 'RO': {
      fixed(1, 1, "New Year's Day", 'Anul Nou');
      fixed(1, 2, "Day after New Year's Day", 'A doua zi după Anul Nou');
      fixed(1, 6, 'Epiphany', 'Boboteaza');
      fixed(1, 7, 'Synaxis of St. John the Baptist', 'Sfântul Ioan Botezătorul');
      fixed(1, 24, 'Day of the Unification of the Romanian Principalities', 'Ziua Unirii Principatelor Române');
      easterOffset(-2, 'Orthodox Good Friday', 'Vinerea Mare', null, true);
      easterOffset(0, 'Orthodox Easter Sunday', 'Paștele Ortodox', null, true);
      easterOffset(1, 'Orthodox Easter Monday', 'A doua zi de Paște', null, true);
      fixed(5, 1, 'Labour Day', 'Ziua Muncii');
      fixed(6, 1, "Children's Day", 'Ziua Copilului');
      easterOffset(49, 'Orthodox Pentecost', 'Rusaliile', null, true);
      easterOffset(50, 'Orthodox Pentecost Monday', 'A doua zi de Rusalii', null, true);
      fixed(8, 15, 'Dormition of the Mother of God', 'Adormirea Maicii Domnului');
      fixed(11, 30, "St. Andrew's Day", 'Sfântul Apostol Andrei');
      fixed(12, 1, 'Great Union Day', 'Ziua Națională a României');
      fixed(12, 25, 'Christmas Day', 'Crăciunul');
      fixed(12, 26, 'Second Day of Christmas', 'A doua zi de Crăciun');
      break;
    }

    case 'GR': {
      fixed(1, 1, "New Year's Day", 'Πρωτοχρονιά');
      fixed(1, 6, 'Epiphany', 'Θεοφάνεια');
      easterOffset(-48, 'Clean Monday', 'Καθαρά Δευτέρα', null, true);
      fixed(3, 25, 'Greek Independence Day', 'Ευαγγελισμός της Θεοτόκου / 25η Μαρτίου');
      easterOffset(-2, 'Orthodox Good Friday', 'Μεγάλη Παρασκευή', null, true);
      easterOffset(0, 'Orthodox Easter Sunday', 'Κυριακή του Πάσχα', null, true);
      easterOffset(1, 'Orthodox Easter Monday', 'Δευτέρα του Πάσχα', null, true);
      fixed(5, 1, 'Labour Day', 'Εργατική Πρωτομαγιά');
      easterOffset(50, 'Orthodox Whit Monday', 'Αγίου Πνεύματος', null, true);
      fixed(8, 15, 'Dormition of the Mother of God', 'Κοίμηση της Θεοτόκου');
      fixed(10, 28, 'Ohi Day', 'Επέτειος του Όχι');
      fixed(12, 25, 'Christmas Day', 'Χριστούγεννα');
      fixed(12, 26, 'Glorifying Mother of God', 'Σύναξη Υπεραγίας Θεοτόκου');
      break;
    }

    case 'BG': {
      fixed(1, 1, "New Year's Day", 'Нова година');
      fixed(3, 3, 'Liberation Day', 'Ден на Освобождението на България');
      easterOffset(-2, 'Orthodox Good Friday', 'Велики петък', null, true);
      easterOffset(-1, 'Orthodox Holy Saturday', 'Велика събота', null, true);
      easterOffset(0, 'Orthodox Easter Sunday', 'Великден', null, true);
      easterOffset(1, 'Orthodox Easter Monday', 'Велики понеделник', null, true);
      fixed(5, 1, 'Labour Day', 'Ден на труда');
      fixed(5, 6, "St. George's Day", 'Гергьовден');
      fixed(5, 24, 'Bulgarian Education and Culture and Slavonic Literature Day', 'Ден на българската просвета и култура');
      fixed(9, 6, 'Unification Day', 'Ден на Съединението');
      fixed(9, 22, 'Independence Day', 'Ден на Независимостта на България');
      fixed(12, 24, 'Christmas Eve', 'Бъдни вечер');
      fixed(12, 25, 'Christmas Day', 'Рождество Христово');
      fixed(12, 26, 'Second Day of Christmas', 'Втори ден на Коледа');
      break;
    }

    case 'SG': {
      fixed(1, 1, "New Year's Day", "New Year's Day");
      list.push(
        ...evaluateCatalogRules('SG', Y, [
          ['L', 'cny', 0, 'Chinese New Year', 'Chinese New Year', null],
          ['L', 'cny', 1, 'Chinese New Year (Day 2)', 'Chinese New Year (Day 2)', null],
          ['H', 10, 1, 0, 'Hari Raya Puasa (Eid al-Fitr)', 'Hari Raya Puasa', null],
          ['L', 'vesak', 0, 'Vesak Day', 'Vesak Day', null],
          ['H', 12, 10, 0, 'Hari Raya Haji (Eid al-Adha)', 'Hari Raya Haji', null],
          ['L', 'diwali', 0, 'Deepavali', 'Deepavali', null],
        ], easter, orthoEaster)
      );
      easterOffset(-2, 'Good Friday', 'Good Friday');
      fixed(5, 1, 'Labour Day', 'Labour Day');
      fixed(8, 9, 'National Day', 'National Day');
      fixed(12, 25, 'Christmas Day', 'Christmas Day');
      break;
    }

    case 'KR': {
      fixed(1, 1, "New Year's Day", '신정');
      list.push(
        ...evaluateCatalogRules('KR', Y, [
          ['L', 'cny', -1, "Lunar New Year's Eve (Seollal)", '설날 연휴', null],
          ['L', 'cny', 0, 'Lunar New Year (Seollal)', '설날', null],
          ['L', 'cny', 1, 'Lunar New Year Holiday', '설날 연휴', null],
          ['L', 'l0408', 0, "Buddha's Birthday", '부처님 오신 날', null],
          ['L', 'l0815', -1, 'Chuseok Eve', '추석 연휴', null],
          ['L', 'l0815', 0, 'Chuseok (Korean Thanksgiving)', '추석', null],
          ['L', 'l0815', 1, 'Chuseok Holiday', '추석 연휴', null],
        ], easter, orthoEaster)
      );
      fixed(3, 1, 'Independence Movement Day', '삼일절');
      fixed(5, 5, "Children's Day", '어린이날');
      fixed(6, 6, 'Memorial Day', '현충일');
      fixed(8, 15, 'Liberation Day', '광복절');
      fixed(10, 3, 'National Foundation Day', '개천절');
      fixed(10, 9, 'Hangul Day', '한글날');
      fixed(12, 25, 'Christmas Day', '기독탄신일');
      break;
    }

    case 'IN': {
      fixed(1, 14, 'Makar Sankranti / Pongal', 'पोंगल / मकर संक्रांति', ['IN-TN', 'IN-GJ', 'IN-KA', 'IN-TG']);
      fixed(1, 26, 'Republic Day', 'गणतंत्र दिवस');
      list.push(
        ...evaluateCatalogRules('IN', Y, [
          ['L', 'shivaratri', 0, 'Maha Shivaratri', 'महाशिवरात्रि', ['IN-MH', 'IN-UP', 'IN-GJ', 'IN-KA', 'IN-KL', 'IN-TG', 'IN-HR']],
          ['L', 'holi', 0, 'Holi', 'होली', null],
          ['H', 10, 1, 0, 'Id-ul-Fitr (Eid al-Fitr)', 'ईद-उल-फ़ित्र', null],
          ['L', 'vesak', 0, 'Buddha Purnima', 'बुद्ध पूर्णिमा', null],
          ['H', 12, 10, 0, 'Id-ul-Zuha (Bakrid / Eid al-Adha)', 'ईद-उल-ज़ुहा (बकरीद)', null],
          ['H', 1, 10, 0, 'Muharram (Ashura)', 'मुहर्रम', null],
          ['H', 3, 12, 0, "Milad-un-Nabi (Prophet's Birthday)", 'मिलाद-उन-नबी', null],
          ['L', 'dashain', 0, 'Dussehra (Vijaya Dashami)', 'दशहरा (विजयादशमी)', null],
          ['L', 'diwali', 0, 'Diwali (Deepavali)', 'दीपावली', null],
          ['L', 'gurpurab', 0, "Guru Nanak's Birthday (Gurpurab)", 'गुरु नानक जयंती', null],
        ], easter, orthoEaster)
      );
      easterOffset(-2, 'Good Friday', 'Good Friday');
      fixed(4, 14, 'Ambedkar Jayanti / Tamil New Year / Vishu', 'अम्बेडकर जयंती', ['IN-MH', 'IN-TN', 'IN-KL', 'IN-UP', 'IN-KA']);
      fixed(5, 1, 'Maharashtra Day / May Day', 'Maharashtra Din / May Day', ['IN-MH', 'IN-KA', 'IN-TN', 'IN-WB', 'IN-KL']);
      fixed(8, 15, 'Independence Day', 'स्वतंत्रता दिवस');
      fixed(10, 2, 'Gandhi Jayanti', 'गांधी जयंती');
      fixed(11, 1, 'Karnataka Rajyotsava / Haryana Day', 'ಕನ್ನಡ ರಾಜ್ಯೋತ್ಸವ', ['IN-KA', 'IN-HR']);
      fixed(12, 25, 'Christmas Day', 'Christmas Day');
      break;
    }

    default: {
      const world = loadWorldCatalog();
      const cSpec = world.countries?.[country];
      if (!cSpec) {
        throw new RangeError(`Unsupported country code "${country}"`);
      }
      const yrKey = String(Y);
      if (cSpec.years && Array.isArray(cSpec.years[yrKey])) {
        for (const tuple of cSpec.years[yrKey]) {
          const [dtIso, name, localName, subs] = tuple;
          list.push(
            makeHoliday({
              date: dtIso,
              name,
              localName: localName || name,
              country,
              subdivisions: subs || null,
              type: 'public',
              rule: 'nager-verified'
            })
          );
        }
        if (Array.isArray(cSpec.years._supplementRules)) {
          const existingDates = new Set(list.map((h) => h.date));
          for (const sh of evaluateCatalogRules(country, Y, cSpec.years._supplementRules, easter, orthoEaster)) {
            if (!existingDates.has(sh.date)) {
              list.push(sh);
            }
          }
        }
      } else {
        list.push(...evaluateCatalogRules(country, Y, cSpec.rules || [], easter, orthoEaster));
      }
      break;
    }
  }

  return dedupAndSortHolidays(list);
}
