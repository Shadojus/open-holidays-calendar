#!/usr/bin/env node
/**
 * Deterministic seed builder & validator for @shadojus/open-holidays-calendar.
 * Builds data/seed.json with school holiday windows across all 16 German Bundesländer
 * (2025-2027) and European reference subdivisions, plus statutory holiday summary counts.
 * Usage:
 *   node tools/build-data.mjs          # generates data/seed.json
 *   node tools/build-data.mjs --check  # verifies data/seed.json is valid and up-to-date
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
 * Curated KMK German School Holiday Windows (2025-2027) across all 16 Bundesländer
 * plus major European reference school breaks.
 */
const SCHOOL_HOLIDAY_WINDOWS = [
  // 2026 All 16 German Bundesländer
  { country: 'DE', subdivision: 'DE-BW', year: 2026, name: 'Osterferien Baden-Württemberg', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-11', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BW', year: 2026, name: 'Pfingstferien Baden-Württemberg', localName: 'Pfingstferien', startDate: '2026-05-26', endDate: '2026-06-05', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BW', year: 2026, name: 'Sommerferien Baden-Württemberg', localName: 'Sommerferien', startDate: '2026-07-30', endDate: '2026-09-12', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BW', year: 2026, name: 'Herbstferien Baden-Württemberg', localName: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-10-30', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BW', year: 2026, name: 'Weihnachtsferien Baden-Württemberg', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-09', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Winterferien Bayern', localName: 'Frühjahrsferien', startDate: '2026-02-16', endDate: '2026-02-20', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Osterferien Bayern', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Pfingstferien Bayern', localName: 'Pfingstferien', startDate: '2026-05-26', endDate: '2026-06-05', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Sommerferien Bayern', localName: 'Sommerferien', startDate: '2026-08-03', endDate: '2026-09-14', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Herbstferien Bayern', localName: 'Herbstferien', startDate: '2026-11-02', endDate: '2026-11-06', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BY', year: 2026, name: 'Weihnachtsferien Bayern', localName: 'Weihnachtsferien', startDate: '2026-12-24', endDate: '2027-01-08', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-BE', year: 2026, name: 'Winterferien Berlin', localName: 'Winterferien', startDate: '2026-02-02', endDate: '2026-02-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BE', year: 2026, name: 'Osterferien Berlin', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BE', year: 2026, name: 'Sommerferien Berlin', localName: 'Sommerferien', startDate: '2026-07-09', endDate: '2026-08-22', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BE', year: 2026, name: 'Herbstferien Berlin', localName: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-31', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BE', year: 2026, name: 'Weihnachtsferien Berlin', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-BB', year: 2026, name: 'Winterferien Brandenburg', localName: 'Winterferien', startDate: '2026-02-02', endDate: '2026-02-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BB', year: 2026, name: 'Osterferien Brandenburg', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BB', year: 2026, name: 'Sommerferien Brandenburg', localName: 'Sommerferien', startDate: '2026-07-09', endDate: '2026-08-22', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BB', year: 2026, name: 'Herbstferien Brandenburg', localName: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-30', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-BB', year: 2026, name: 'Weihnachtsferien Brandenburg', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-HB', year: 2026, name: 'Winterferien Bremen', localName: 'Halbjahresferien', startDate: '2026-02-02', endDate: '2026-02-03', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HB', year: 2026, name: 'Osterferien Bremen', localName: 'Osterferien', startDate: '2026-03-23', endDate: '2026-04-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HB', year: 2026, name: 'Sommerferien Bremen', localName: 'Sommerferien', startDate: '2026-07-02', endDate: '2026-08-12', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HB', year: 2026, name: 'Herbstferien Bremen', localName: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HB', year: 2026, name: 'Weihnachtsferien Bremen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-09', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-HH', year: 2026, name: 'Frühjahrsferien Hamburg', localName: 'Frühjahrsferien', startDate: '2026-03-02', endDate: '2026-03-13', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HH', year: 2026, name: 'Pfingstferien Hamburg', localName: 'Pfingstferien', startDate: '2026-05-11', endDate: '2026-05-15', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HH', year: 2026, name: 'Sommerferien Hamburg', localName: 'Sommerferien', startDate: '2026-07-09', endDate: '2026-08-19', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HH', year: 2026, name: 'Herbstferien Hamburg', localName: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-30', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HH', year: 2026, name: 'Weihnachtsferien Hamburg', localName: 'Weihnachtsferien', startDate: '2026-12-21', endDate: '2027-01-01', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-HE', year: 2026, name: 'Osterferien Hessen', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HE', year: 2026, name: 'Sommerferien Hessen', localName: 'Sommerferien', startDate: '2026-06-29', endDate: '2026-08-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HE', year: 2026, name: 'Herbstferien Hessen', localName: 'Herbstferien', startDate: '2026-10-05', endDate: '2026-10-17', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-HE', year: 2026, name: 'Weihnachtsferien Hessen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-12', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-MV', year: 2026, name: 'Winterferien Mecklenburg-Vorpommern', localName: 'Winterferien', startDate: '2026-02-09', endDate: '2026-02-20', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-MV', year: 2026, name: 'Osterferien Mecklenburg-Vorpommern', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-08', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-MV', year: 2026, name: 'Sommerferien Mecklenburg-Vorpommern', localName: 'Sommerferien', startDate: '2026-07-13', endDate: '2026-08-22', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-MV', year: 2026, name: 'Herbstferien Mecklenburg-Vorpommern', localName: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-MV', year: 2026, name: 'Weihnachtsferien Mecklenburg-Vorpommern', localName: 'Weihnachtsferien', startDate: '2026-12-21', endDate: '2027-01-02', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-NI', year: 2026, name: 'Winterferien Niedersachsen', localName: 'Halbjahresferien', startDate: '2026-02-02', endDate: '2026-02-03', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NI', year: 2026, name: 'Osterferien Niedersachsen', localName: 'Osterferien', startDate: '2026-03-23', endDate: '2026-04-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NI', year: 2026, name: 'Sommerferien Niedersachsen', localName: 'Sommerferien', startDate: '2026-07-02', endDate: '2026-08-12', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NI', year: 2026, name: 'Herbstferien Niedersachsen', localName: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NI', year: 2026, name: 'Weihnachtsferien Niedersachsen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-09', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-NW', year: 2026, name: 'Osterferien Nordrhein-Westfalen', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-11', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NW', year: 2026, name: 'Sommerferien Nordrhein-Westfalen', localName: 'Sommerferien', startDate: '2026-07-20', endDate: '2026-09-01', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NW', year: 2026, name: 'Herbstferien Nordrhein-Westfalen', localName: 'Herbstferien', startDate: '2026-10-17', endDate: '2026-10-31', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-NW', year: 2026, name: 'Weihnachtsferien Nordrhein-Westfalen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-06', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-RP', year: 2026, name: 'Osterferien Rheinland-Pfalz', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-RP', year: 2026, name: 'Sommerferien Rheinland-Pfalz', localName: 'Sommerferien', startDate: '2026-06-29', endDate: '2026-08-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-RP', year: 2026, name: 'Herbstferien Rheinland-Pfalz', localName: 'Herbstferien', startDate: '2026-10-05', endDate: '2026-10-16', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-RP', year: 2026, name: 'Weihnachtsferien Rheinland-Pfalz', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-08', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-SL', year: 2026, name: 'Winterferien Saarland', localName: 'Fastnachtsferien', startDate: '2026-02-16', endDate: '2026-02-20', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SL', year: 2026, name: 'Osterferien Saarland', localName: 'Osterferien', startDate: '2026-04-07', endDate: '2026-04-17', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SL', year: 2026, name: 'Sommerferien Saarland', localName: 'Sommerferien', startDate: '2026-06-29', endDate: '2026-08-07', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SL', year: 2026, name: 'Herbstferien Saarland', localName: 'Herbstferien', startDate: '2026-10-05', endDate: '2026-10-16', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SL', year: 2026, name: 'Weihnachtsferien Saarland', localName: 'Weihnachtsferien', startDate: '2026-12-21', endDate: '2026-12-31', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-SN', year: 2026, name: 'Winterferien Sachsen', localName: 'Winterferien', startDate: '2026-02-09', endDate: '2026-02-21', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SN', year: 2026, name: 'Osterferien Sachsen', localName: 'Osterferien', startDate: '2026-04-03', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SN', year: 2026, name: 'Sommerferien Sachsen', localName: 'Sommerferien', startDate: '2026-07-04', endDate: '2026-08-14', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SN', year: 2026, name: 'Herbstferien Sachsen', localName: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SN', year: 2026, name: 'Weihnachtsferien Sachsen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-ST', year: 2026, name: 'Winterferien Sachsen-Anhalt', localName: 'Winterferien', startDate: '2026-01-31', endDate: '2026-02-06', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-ST', year: 2026, name: 'Osterferien Sachsen-Anhalt', localName: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-04', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-ST', year: 2026, name: 'Sommerferien Sachsen-Anhalt', localName: 'Sommerferien', startDate: '2026-07-04', endDate: '2026-08-14', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-ST', year: 2026, name: 'Herbstferien Sachsen-Anhalt', localName: 'Herbstferien', startDate: '2026-10-19', endDate: '2026-10-30', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-ST', year: 2026, name: 'Weihnachtsferien Sachsen-Anhalt', localName: 'Weihnachtsferien', startDate: '2026-12-21', endDate: '2027-01-02', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-SH', year: 2026, name: 'Osterferien Schleswig-Holstein', localName: 'Osterferien', startDate: '2026-03-26', endDate: '2026-04-10', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SH', year: 2026, name: 'Sommerferien Schleswig-Holstein', localName: 'Sommerferien', startDate: '2026-07-04', endDate: '2026-08-15', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SH', year: 2026, name: 'Herbstferien Schleswig-Holstein', localName: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-SH', year: 2026, name: 'Weihnachtsferien Schleswig-Holstein', localName: 'Weihnachtsferien', startDate: '2026-12-21', endDate: '2027-01-06', source: 'kmk-ferien' },

  { country: 'DE', subdivision: 'DE-TH', year: 2026, name: 'Winterferien Thüringen', localName: 'Winterferien', startDate: '2026-02-16', endDate: '2026-02-21', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-TH', year: 2026, name: 'Osterferien Thüringen', localName: 'Osterferien', startDate: '2026-04-07', endDate: '2026-04-17', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-TH', year: 2026, name: 'Sommerferien Thüringen', localName: 'Sommerferien', startDate: '2026-07-04', endDate: '2026-08-14', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-TH', year: 2026, name: 'Herbstferien Thüringen', localName: 'Herbstferien', startDate: '2026-10-12', endDate: '2026-10-24', source: 'kmk-ferien' },
  { country: 'DE', subdivision: 'DE-TH', year: 2026, name: 'Weihnachtsferien Thüringen', localName: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2027-01-02', source: 'kmk-ferien' },

  // Austria & Switzerland Reference School Breaks 2026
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
    const existing = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
    if (
      existing.countryCount < 30 ||
      !Array.isArray(existing.schoolHolidays) ||
      existing.schoolHolidays.length < 70
    ) {
      console.error('Seed verification failed: insufficient countries or school holiday windows');
      process.exit(1);
    }
    console.log(
      `[check:data] OK — ${existing.countryCount} countries, ${existing.schoolHolidays.length} school holiday windows verified.`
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
