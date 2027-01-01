#!/usr/bin/env node
/**
 * @shadojus/open-holidays-calendar — Command-Line Interface (CLI)
 */

import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  listCountries,
  holidaysForYear,
  isHoliday,
  isBusinessDay,
  nextBusinessDay,
  addBusinessDays,
  businessDaysBetween,
  fetchSchoolHolidays,
  gregorianEaster,
  orthodoxEaster,
  normalizeLocation,
  parseIsoDate,
  dayOfWeek,
  subdivisionMatrix,
  resolveYear,
  VERSION,
  COUNTRY_CATALOG
} from './index.mjs';
import { startMcpStdio } from './mcp.mjs';
import { createServer } from './server.mjs';

const HELP_TEXT = `
@shadojus/open-holidays-calendar v${VERSION}
Deterministic Worldwide Public Holidays (Subdivision-Level), School Breaks & Business-Day Calculator

Usage:
  open-holidays-calendar <command> [options]

Commands:
  countries                                       List all 243 supported countries & subdivisions
  holidays <country> [year] [--subdivision CODE]  List statutory public holidays for a country/year
  check <date> <country> [--subdivision CODE]     Check whether a date is a holiday or business day
  between <start> <end> <country> [--subdivision] Calculate net business days between two dates
  add <date> <days> <country> [--subdivision]     Add/subtract N business days from a start date
  school [--country DE] [--subdivision DE-BY]     Get school holiday windows (--year YYYY, --live)
  matrix [country] [year]                         Compare holidays across all subdivisions of a country
  easter [year]                                   Compute Gregorian & Orthodox Easter Sunday

Flags:
  --subdivision, --sub, -s <CODE>  ISO 3166-2 subdivision code (e.g. DE-BY, AT-9, CH-ZH, GB-SCT)
  --year, -y <YYYY>                Target year (default: current year)
  --inclusive                      Include endDate when running 'between'
  --live                           Allow live HTTPS fetch from ferien-api.de / openholidaysapi.org
  --json                           Emit machine-readable JSON output
  --mcp                            Launch MCP 2024-11-05 JSON-RPC 2.0 server over stdio
  --serve [--port 3000]            Launch HTTP REST API server (loopback only)
  --host <ADDRESS>                 Bind address for --serve (default: 127.0.0.1)
  --version, -v                    Print version
  --help, -h                       Show this help text
`.trim();

function parseFlags(argv) {
  const positional = [];
  const unknownFlags = [];
  const flags = {
    json: false,
    mcp: false,
    serve: false,
    help: false,
    version: false,
    inclusive: false,
    live: false,
    subdivision: null,
    country: null,
    year: null,
    port: 3000,
    host: '127.0.0.1'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') flags.json = true;
    else if (arg === '--mcp') flags.mcp = true;
    else if (arg === '--serve') flags.serve = true;
    else if (arg === '--inclusive') flags.inclusive = true;
    else if (arg === '--live') flags.live = true;
    else if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg === '--version' || arg === '-v') flags.version = true;
    else if (arg === '--subdivision' || arg === '--sub' || arg === '-s') {
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        flags.subdivision = argv[++i];
      } else {
        unknownFlags.push(arg);
      }
    } else if (arg === '--country' || arg === '-c') {
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        flags.country = argv[++i];
      } else {
        unknownFlags.push(arg);
      }
    } else if (arg === '--year' || arg === '-y') {
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        flags.year = Number(argv[++i]);
      } else {
        unknownFlags.push(arg);
      }
    } else if (arg === '--port' || arg === '-p') {
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        flags.port = Number(argv[++i]);
      } else {
        unknownFlags.push(arg);
      }
    } else if (arg === '--host') {
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
        flags.host = argv[++i];
      } else {
        unknownFlags.push(arg);
      }
    } else if (arg.startsWith('--host=')) {
      flags.host = arg.slice(arg.indexOf('=') + 1) || '127.0.0.1';
    } else if (arg.startsWith('--subdivision=') || arg.startsWith('--sub=')) {
      flags.subdivision = arg.slice(arg.indexOf('=') + 1);
    } else if (arg.startsWith('--country=')) {
      flags.country = arg.slice(arg.indexOf('=') + 1);
    } else if (arg.startsWith('--year=')) {
      flags.year = Number(arg.slice(arg.indexOf('=') + 1));
    } else if (arg.startsWith('--port=')) {
      flags.port = Number(arg.slice(arg.indexOf('=') + 1));
    } else if (arg.startsWith('--') || (arg.startsWith('-') && arg.length > 1 && !/^-\d+(\.\d+)?$/.test(arg))) {
      unknownFlags.push(arg);
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags, unknownFlags };
}

export async function runCli(argv = process.argv.slice(2)) {
  const { positional, flags, unknownFlags } = parseFlags(argv);

  if (unknownFlags.length > 0) {
    console.error(`Unknown or invalid option: ${unknownFlags.join(', ')}`);
    return 2;
  }

  if (flags.mcp) {
    startMcpStdio();
    return 0;
  }

  if (flags.version) {
    console.log(VERSION);
    return 0;
  }

  if (flags.help || (positional.length === 0 && !flags.serve)) {
    console.log(HELP_TEXT);
    return 0;
  }

  if (flags.serve || positional[0] === 'serve') {
    const server = createServer();
    server.listen(flags.port, flags.host, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : flags.port;
      console.log(`@shadojus/open-holidays-calendar listening on http://${flags.host}:${boundPort}`);
    });
    return 0;
  }

  const cmd = positional[0];

  if (cmd === 'countries') {
    const countries = listCountries();
    if (flags.json) {
      console.log(JSON.stringify({ count: countries.length, countries }, null, 2));
    } else {
      for (const c of countries) {
        console.log(`${c.code.padEnd(4)} ${c.name.padEnd(22)} (${c.subdivisionCount} subdivisions)`);
      }
    }
    return 0;
  }

  if (cmd === 'holidays') {
    const countryArg = positional[1] || flags.country || 'DE';
    const yearArg = resolveYear(positional[2] ?? flags.year);
    const { country, subdivision } = normalizeLocation(countryArg, flags.subdivision);
    const holidays = holidaysForYear(country, { year: yearArg, subdivision });
    if (flags.json) {
      console.log(JSON.stringify({ country, subdivision, year: yearArg, count: holidays.length, holidays }, null, 2));
    } else {
      console.log(`Holidays for ${subdivision || country} in ${yearArg} (${holidays.length}):`);
      for (const h of holidays) {
        const scope = h.nationwide ? 'Nationwide' : h.subdivision || 'Regional';
        console.log(`  ${h.date}  ${h.localName.padEnd(30)} (${h.name}) [${scope}]`);
      }
    }
    return 0;
  }

  if (cmd === 'check') {
    const dateArg = positional[1];
    const countryArg = positional[2] || flags.country || 'DE';
    if (!dateArg) {
      console.error('Usage: open-holidays-calendar check <YYYY-MM-DD> <country> [--subdivision CODE]');
      return 1;
    }
    const { iso } = parseIsoDate(dateArg);
    const { country, subdivision } = normalizeLocation(countryArg, flags.subdivision);
    const holiday = isHoliday(iso, country, { subdivision });
    const biz = isBusinessDay(iso, country, { subdivision });
    const nextBiz = nextBusinessDay(iso, country, { subdivision });
    const dow = dayOfWeek(iso);
    const payload = {
      date: iso,
      country,
      subdivision,
      dayOfWeek: dow,
      isWeekend: COUNTRY_CATALOG[country].weekend.includes(dow),
      isHoliday: holiday !== null,
      isBusinessDay: biz,
      holiday,
      nextBusinessDay: nextBiz
    };
    if (flags.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(
        `${iso} (${subdivision || country}): businessDay=${biz}, holiday=${holiday ? holiday.localName : 'none'}, nextBusinessDay=${nextBiz}`
      );
    }
    return 0;
  }

  if (cmd === 'between') {
    const startArg = positional[1];
    const endArg = positional[2];
    const countryArg = positional[3] || flags.country || 'DE';
    if (!startArg || !endArg) {
      console.error('Usage: open-holidays-calendar between <startDate> <endDate> <country> [--subdivision CODE]');
      return 1;
    }
    const result = businessDaysBetween(startArg, endArg, countryArg, {
      subdivision: flags.subdivision,
      inclusive: flags.inclusive
    });
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `${result.startDate} -> ${result.endDate} (${result.subdivision || result.country}): ${result.businessDays} business days (${result.calendarDays} calendar, ${result.weekendDays} weekend, ${result.holidayDays} holidays)`
      );
    }
    return 0;
  }

  if (cmd === 'add') {
    const dateArg = positional[1];
    const daysRaw = positional[2];
    const daysArg = typeof daysRaw === 'string' && /^\s*[+-]?\d+\s*$/.test(daysRaw) ? Number(daysRaw) : NaN;
    const countryArg = positional[3] || flags.country || 'DE';
    if (!dateArg || !Number.isInteger(daysArg)) {
      console.error('Usage: open-holidays-calendar add <YYYY-MM-DD> <days> <country> [--subdivision CODE]');
      return 1;
    }
    const { iso } = parseIsoDate(dateArg);
    const { country, subdivision } = normalizeLocation(countryArg, flags.subdivision);
    const resultDate = addBusinessDays(iso, daysArg, country, { subdivision });
    if (flags.json) {
      console.log(JSON.stringify({ startDate: iso, daysAdded: daysArg, country, subdivision, resultDate }, null, 2));
    } else {
      console.log(`${iso} + ${daysArg} business days (${subdivision || country}) = ${resultDate}`);
    }
    return 0;
  }

  if (cmd === 'school') {
    const countryArg = flags.country || positional[1] || 'DE';
    const subArg = flags.subdivision || positional[2] || null;
    const yearArg = resolveYear(flags.year ?? positional[3]);
    const res = await fetchSchoolHolidays({
      country: countryArg,
      subdivision: subArg,
      year: yearArg,
      live: flags.live
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`School holidays for ${res.subdivision || res.country} (${res.year}) [${res.mode}]:`);
      for (const w of res.windows) {
        const region = res.subdivision ? '' : `  [${w.subdivision || res.country}]`;
        console.log(`  ${w.startDate} .. ${w.endDate}  ${w.name}${region}`);
      }
    }
    return 0;
  }

  if (cmd === 'matrix') {
    const result = subdivisionMatrix(positional[1] || flags.country || 'DE', resolveYear(positional[2] ?? flags.year));
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Subdivision matrix for ${result.country} (${result.year}):`);
      for (const [sub, count] of Object.entries(result.totalsBySubdivision)) {
        console.log(`  ${sub}: ${count} holidays`);
      }
    }
    return 0;
  }

  if (cmd === 'easter') {
    const yearArg = Number(positional[1] ?? flags.year ?? resolveYear());
    const payload = {
      year: yearArg,
      gregorianEaster: gregorianEaster(yearArg),
      orthodoxEaster: orthodoxEaster(yearArg)
    };
    if (flags.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(`Easter ${yearArg}: Gregorian=${payload.gregorianEaster}, Orthodox=${payload.orthodoxEaster}`);
    }
    return 0;
  }

  console.error(`Unknown command: ${cmd}`);
  console.log(HELP_TEXT);
  return 1;
}

function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    const entryReal = fs.realpathSync(process.argv[1]);
    const selfReal = fs.realpathSync(fileURLToPath(metaUrl));
    return pathToFileURL(entryReal).href === pathToFileURL(selfReal).href;
  } catch {
    try {
      return pathToFileURL(process.argv[1]).href === metaUrl;
    } catch {
      return false;
    }
  }
}

if (isMainModule(import.meta.url)) {
  runCli().then((code) => {
    if (code !== 0) process.exitCode = code;
  }).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
