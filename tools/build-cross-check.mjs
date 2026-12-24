#!/usr/bin/env node
/**
 * Maintainer tool: write the second-opinion table that tools/build-holiday-dates.py reads.
 * Development only, never needed at runtime and never bundled:
 *     npm install --no-save date-holidays
 *     node tools/build-cross-check.mjs cross.json
 * Output: { "CH": { "2026-01-01": "Neujahr", ... }, "CH-ZH": { ... } } with public holidays 2025-2030.
 * Nothing from date-holidays is copied into the package; it only confirms or contradicts a date.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { COUNTRY_CATALOG } from '../src/rules.mjs';

const target = process.argv[2];
if (!target) {
  console.error('Usage: node tools/build-cross-check.mjs <output.json>');
  process.exit(2);
}
const Holidays = createRequire(import.meta.url)('date-holidays');
const YEARS = [2025, 2026, 2027, 2028, 2029, 2030];
const DAY_MS = 86_400_000;
const known = new Holidays().getCountries();

function publicDays(...location) {
  const calendar = new Holidays(...location, { types: ['public'] });
  const days = {};
  for (const year of YEARS) {
    for (const h of calendar.getHolidays(year) || []) {
      if (h.type !== 'public') continue;
      const first = Date.parse(`${h.date.slice(0, 10)}T00:00:00Z`);
      const length = Math.max(1, Math.round((h.end - h.start) / DAY_MS));
      for (let i = 0; i < length; i++) {
        const iso = new Date(first + i * DAY_MS).toISOString().slice(0, 10);
        if (YEARS.includes(Number(iso.slice(0, 4)))) days[iso] = h.name;
      }
    }
  }
  return days;
}

const out = {};
for (const [code, country] of Object.entries(COUNTRY_CATALOG)) {
  if (!known[code]) continue;
  out[code] = publicDays(code);
  const states = new Holidays().getStates(code) || {};
  for (const full of Object.keys(country.subdivisions || {})) {
    const short = full.slice(code.length + 1);
    if (states[short]) out[full] = publicDays(code, short);
  }
}
fs.writeFileSync(target, `${JSON.stringify(out)}\n`);
console.log(`${Object.keys(out).length} countries and regions written to ${target}`);
