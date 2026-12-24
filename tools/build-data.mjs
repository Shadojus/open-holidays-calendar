#!/usr/bin/env node
/**
 * Deterministic seed builder & validator for @shadojus/open-holidays-calendar.
 * Builds data/seed.json with the school holiday windows of all 16 German Länder (2026-2027, KMK) and
 * reference windows for Vienna and Zurich, plus statutory holiday summary counts.
 * Usage:
 *   node tools/build-data.mjs          # generates data/seed.json and the copy in the Python package
 *   node tools/build-data.mjs --check  # fails unless both are up to date and the Python data copies match
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COUNTRY_CATALOG,
  gregorianEaster,
  orthodoxEaster,
  generateCountryHolidays
} from '../src/rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SEED_PATH = path.join(ROOT_DIR, 'data', 'seed.json');
const PY_SEED_PATH = path.join(ROOT_DIR, 'python', 'shadojus_holidays_calendar', 'seed.json');
const SOURCES_PATH = path.join(ROOT_DIR, 'data', 'SOURCES.json');

/**
 * School holidays of the 16 German Länder as published by the Kultusministerkonferenz (KMK), first and
 * last day of each break: https://www.kmk.org/service/ferienregelung/ferienkalender.html
 * (tables "Ferien im Schuljahr 2025/2026", "2026/2027" and "2027/2028"). A window belongs to the year
 * in which it starts. W winter, O Easter, F spring, P Ascension/Whitsun, S summer, H autumn, X Christmas;
 * a single date is a single school-free day.
 */
const KMK_LAENDER = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg',
  HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein',
  TH: 'Thüringen'
};
const KMK_BREAKS = {
  W: 'Winterferien', O: 'Osterferien', F: 'Frühjahrsferien', P: 'Pfingstferien', S: 'Sommerferien',
  H: 'Herbstferien', X: 'Weihnachtsferien'
};
// What the Land itself calls its winter break.
const KMK_LOCAL_NAMES = { BY: { W: 'Frühjahrsferien' }, HB: { W: 'Halbjahresferien' }, NI: { W: 'Halbjahresferien' }, SL: { W: 'Fastnachtsferien' } };
const KMK_TABLE = {
  2026: {
    BW: 'O 03-30..04-11; P 05-26..06-05; S 07-30..09-12; H 10-26..10-31; X 12-23..01-09',
    BY: 'W 02-16..02-20; O 03-30..04-10; P 05-26..06-05; S 08-03..09-14; H 11-02..11-06; X 12-24..01-08',
    BE: 'W 02-02..02-07; O 03-30..04-10; P 05-15, 05-26; S 07-09..08-22; H 10-19..10-31; X 12-23..01-02',
    BB: 'W 02-02..02-07; O 03-30..04-10; P 05-26; S 07-09..08-22; H 10-19..10-30; X 12-23..01-02',
    HB: 'W 02-02..02-03; O 03-23..04-07; P 05-15, 05-26; S 07-02..08-12; H 10-12..10-24; X 12-23..01-09',
    HH: 'W 01-30; F 03-02..03-13; P 05-11..05-15; S 07-09..08-19; H 10-19..10-30; X 12-21..01-01',
    HE: 'O 03-30..04-10; S 06-29..08-07; H 10-05..10-17; X 12-23..01-12',
    MV: 'W 02-09..02-20; O 03-30..04-08; P 05-15, 05-22..05-26; S 07-13..08-22; H 10-15..10-24; X 12-21..01-02',
    NI: 'W 02-02..02-03; O 03-23..04-07; P 05-15, 05-26; S 07-02..08-12; H 10-12..10-24; X 12-23..01-09',
    NW: 'O 03-30..04-11; P 05-26; S 07-20..09-01; H 10-17..10-31; X 12-23..01-06',
    RP: 'O 03-30..04-10; S 06-29..08-07; H 10-05..10-16; X 12-23..01-08',
    SL: 'W 02-16..02-20; O 04-07..04-17; S 06-29..08-07; H 10-05..10-16; X 12-21..12-31',
    SN: 'W 02-09..02-21; O 04-03..04-10; P 05-15; S 07-04..08-14; H 10-12..10-24; X 12-23..01-02',
    ST: 'W 01-31..02-06; O 03-30..04-04; P 05-26..05-29; S 07-04..08-14; H 10-19..10-30; X 12-21..01-02',
    SH: 'O 03-26..04-10; P 05-15; S 07-04..08-15; H 10-12..10-24; X 12-21..01-06',
    TH: 'W 02-16..02-21; O 04-07..04-17; P 05-15; S 07-04..08-14; H 10-12..10-24; X 12-23..01-02'
  },
  2027: {
    BW: 'O 03-25, 03-30..04-03; P 05-18..05-29; S 07-29..09-11; H 11-02..11-06; X 12-23..01-08',
    BY: 'W 02-08..02-12; O 03-22..04-02; P 05-18..05-28; S 08-02..09-13; H 11-02..11-05; X 12-24..01-07',
    BE: 'W 02-01..02-06; O 03-22..04-02; P 05-07, 05-18..05-19; S 07-01..08-14; H 10-11..10-23; X 12-22..12-31',
    BB: 'W 02-01..02-06; O 03-22..04-03; P 05-18; S 07-01..08-14; H 10-11..10-23; X 12-23..12-31',
    HB: 'W 02-01..02-02; O 03-22..04-03; P 05-07, 05-18; S 07-08..08-18; H 10-18..10-30; X 12-23..01-08',
    HH: 'W 01-29; F 03-01..03-12; P 05-07..05-14; S 07-01..08-11; H 10-11..10-22; X 12-20..12-31',
    HE: 'O 03-22..04-02; S 06-28..08-06; H 10-04..10-16; X 12-23..01-11',
    MV: 'W 02-08..02-19; O 03-24..04-02; P 05-07, 05-14..05-18; S 07-05..08-14; H 10-14..10-23; X 12-22..01-04',
    NI: 'W 02-01..02-02; O 03-22..04-03; P 05-07, 05-18; S 07-08..08-18; H 10-16..10-30; X 12-23..01-08',
    NW: 'O 03-22..04-03; P 05-18; S 07-19..08-31; H 10-23..11-06; X 12-24..01-08',
    RP: 'O 03-22..04-02; S 06-28..08-06; H 10-04..10-15; X 12-23..01-07',
    SL: 'W 02-08..02-12; O 03-30..04-09; S 06-28..08-06; H 10-04..10-15; X 12-20..12-31',
    SN: 'W 02-08..02-19; O 03-26..04-02; P 05-07, 05-15..05-18; S 07-10..08-20; H 10-11..10-23; X 12-23..01-01',
    ST: 'W 02-01..02-06; O 03-22..03-27; P 05-15..05-22; S 07-10..08-20; H 10-18..10-23; X 12-20..12-31',
    SH: 'O 03-30..04-10; P 05-07; S 07-03..08-14; H 10-11..10-23; X 12-23..01-08',
    TH: 'W 02-01..02-06; O 03-22..04-03; P 05-07; S 07-10..08-20; H 10-09..10-23; X 12-23..12-31'
  }
};

function kmkWindows() {
  const windows = [];
  for (const [yearText, laender] of Object.entries(KMK_TABLE)) {
    const year = Number(yearText);
    for (const [land, line] of Object.entries(laender)) {
      for (const part of line.split('; ')) {
        const kind = part[0];
        for (const range of part.slice(2).split(', ')) {
          const [start, end = start] = range.split('..');
          windows.push({
            country: 'DE',
            subdivision: `DE-${land}`,
            year,
            name: `${KMK_BREAKS[kind]} ${KMK_LAENDER[land]}`,
            localName: KMK_LOCAL_NAMES[land]?.[kind] || KMK_BREAKS[kind],
            startDate: `${year}-${start}`,
            endDate: `${end < start ? year + 1 : year}-${end}`,
            source: 'kmk-ferien'
          });
        }
      }
    }
  }
  return windows;
}

/** Reference school breaks outside Germany: Vienna (BMBWF) and the canton of Zurich (EDK), 2026. */
const SCHOOL_HOLIDAY_WINDOWS = [
  ...kmkWindows(),
  { country: 'AT', subdivision: 'AT-9', year: 2026, name: 'Semesterferien Wien', localName: 'Semesterferien', startDate: '2026-02-02', endDate: '2026-02-08', source: 'bmbwf-at' },
  { country: 'AT', subdivision: 'AT-9', year: 2026, name: 'Osterferien Wien', localName: 'Osterferien', startDate: '2026-03-28', endDate: '2026-04-06', source: 'bmbwf-at' },
  { country: 'AT', subdivision: 'AT-9', year: 2026, name: 'Sommerferien Wien', localName: 'Hauptferien', startDate: '2026-07-04', endDate: '2026-09-06', source: 'bmbwf-at' },
  { country: 'CH', subdivision: 'CH-ZH', year: 2026, name: 'Sportferien Zürich', localName: 'Sportferien', startDate: '2026-02-09', endDate: '2026-02-21', source: 'edk-ch' },
  { country: 'CH', subdivision: 'CH-ZH', year: 2026, name: 'Frühlingsferien Zürich', localName: 'Frühlingsferien', startDate: '2026-04-20', endDate: '2026-05-02', source: 'edk-ch' },
  { country: 'CH', subdivision: 'CH-ZH', year: 2026, name: 'Sommerferien Zürich', localName: 'Sommerferien', startDate: '2026-07-13', endDate: '2026-08-15', source: 'edk-ch' }
];

function buildSeedPayload() {
  const computusTable = {};
  for (let y = 2020; y <= 2035; y++) {
    computusTable[y] = {
      gregorianEaster: gregorianEaster(y),
      orthodoxEaster: orthodoxEaster(y)
    };
  }

  const countrySummaries = {};
  for (const code of Object.keys(COUNTRY_CATALOG)) {
    const info = COUNTRY_CATALOG[code];
    const holidays2026 = generateCountryHolidays(code, 2026);
    countrySummaries[code] = {
      code,
      name: info.name,
      localName: info.localName,
      region: info.region,
      subdivisionCount: Object.keys(info.subdivisions).length,
      subdivisions: info.subdivisions,
      holidays2026Count: holidays2026.length,
      nationwide2026Count: holidays2026.filter((h) => h.nationwide).length
    };
  }

  return {
    schemaVersion: '1.0.0',
    package: '@shadojus/open-holidays-calendar',
    generatedAt: '2026-01-01T00:00:00.000Z',
    countryCount: Object.keys(COUNTRY_CATALOG).length,
    computusTable,
    countries: countrySummaries,
    schoolHolidays: SCHOOL_HOLIDAY_WINDOWS
  };
}

function main() {
  const checkOnly = process.argv.includes('--check');
  if (!fs.existsSync(SOURCES_PATH)) {
    console.error(`Missing ${SOURCES_PATH}`);
    process.exit(1);
  }
  const sources = JSON.parse(fs.readFileSync(SOURCES_PATH, 'utf8'));
  if (!Array.isArray(sources.sources) || sources.sources.length < 5) {
    console.error('Invalid data/SOURCES.json: expected at least 5 documented sources');
    process.exit(1);
  }

  const payload = buildSeedPayload();
  const serialized = JSON.stringify(payload, null, 2) + '\n';

  if (checkOnly) {
    if (!fs.existsSync(SEED_PATH) || !fs.existsSync(PY_SEED_PATH)) {
      console.error(`Missing ${SEED_PATH} or ${PY_SEED_PATH}. Run node tools/build-data.mjs first.`);
      process.exit(1);
    }
    const stale = [SEED_PATH, PY_SEED_PATH].filter((file) => fs.readFileSync(file, 'utf8') !== serialized);
    if (stale.length > 0) {
      console.error(`Out of date, run node tools/build-data.mjs: ${stale.join(', ')}`);
      process.exit(1);
    }
    // The Python package ships byte-identical copies of the bundled data.
    const pyDir = path.dirname(PY_SEED_PATH);
    const drifted = ['holidays-world.json.gz', 'holiday-corrections.json', 'holiday-dates.json'].filter(
      (name) => !fs.readFileSync(path.join(ROOT_DIR, 'data', name)).equals(fs.readFileSync(path.join(pyDir, name)))
    );
    if (drifted.length > 0) {
      console.error(`Python package data differs from data/: ${drifted.join(', ')}`);
      process.exit(1);
    }
    const knownSources = new Set(sources.sources.map((entry) => entry.id));
    for (const w of payload.schoolHolidays) {
      if (!knownSources.has(w.source)) {
        console.error(`School holiday source "${w.source}" is not documented in data/SOURCES.json`);
        process.exit(1);
      }
      if (!(w.startDate <= w.endDate) || Number(w.startDate.slice(0, 4)) !== w.year) {
        console.error(`Invalid school holiday window: ${JSON.stringify(w)}`);
        process.exit(1);
      }
    }
    console.log(
      `[check:data] OK — ${payload.countryCount} countries, ${payload.schoolHolidays.length} school holiday windows, Python copies identical.`
    );
    return;
  }

  fs.mkdirSync(path.dirname(SEED_PATH), { recursive: true });
  fs.writeFileSync(SEED_PATH, serialized, 'utf8');
  fs.mkdirSync(path.dirname(PY_SEED_PATH), { recursive: true });
  fs.writeFileSync(PY_SEED_PATH, serialized, 'utf8');
  console.log(
    `[build:data] Wrote ${SEED_PATH} & ${PY_SEED_PATH} (${payload.countryCount} countries, ${payload.schoolHolidays.length} school holiday windows).`
  );
}

main();
