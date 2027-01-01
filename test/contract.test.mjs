import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED_LIVE_HOSTS,
  COUNTRY_CATALOG,
  assertAllowedUrl,
  gregorianEaster,
  orthodoxEaster,
  nthWeekdayOfMonth,
  japaneseVernalEquinox,
  japaneseAutumnalEquinox,
  hijriToGregorian,
  hijriDatesInYear,
  hebrewHolidaysForYear,
  lunarHolidayDate,
  listCountries,
  listSources,
  holidaysForYear,
  fetchNagerHolidaysLive,
  normalizeOpenHolidaysPayload,
  isHoliday,
  isBusinessDay,
  nextBusinessDay,
  addBusinessDays,
  businessDaysBetween,
  subdivisionMatrix,
  schoolHolidays,
  fetchSchoolHolidays,
  fetchOpenHolidaysLive
} from '../src/index.mjs';
import { createServer, normalizeIpKey, RateLimiter } from '../src/server.mjs';
import { handleMcpRequest, MCP_PROTOCOL_VERSION } from '../src/mcp.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli.mjs');

test('1. Computus: Meeus/Jones/Butcher Gregorian Easter & Julian/Orthodox Easter exactness', () => {
  const expectedGregorian = {
    2024: '2024-03-31',
    2025: '2025-04-20',
    2026: '2026-04-05',
    2027: '2027-03-28',
    2028: '2028-04-16',
    2030: '2030-04-21',
    2035: '2035-03-25'
  };
  for (const [year, date] of Object.entries(expectedGregorian)) {
    assert.equal(gregorianEaster(Number(year)), date, `Gregorian Easter mismatch for ${year}`);
  }

  const expectedOrthodox = {
    2024: '2024-05-05',
    2025: '2025-04-20', // Coincides in 2025
    2026: '2026-04-12',
    2027: '2027-05-02',
    2028: '2028-04-16'
  };
  for (const [year, date] of Object.entries(expectedOrthodox)) {
    assert.equal(orthodoxEaster(Number(year)), date, `Orthodox Easter mismatch for ${year}`);
  }
});

test('2. Nth-weekday & astronomical rules (US Thanksgiving, Memorial Day, Japanese Equinox & Happy Monday)', () => {
  // US Thanksgiving 2026: 4th Thursday in November -> 2026-11-26
  assert.equal(nthWeekdayOfMonth(2026, 11, 4, 4), '2026-11-26');
  // US Memorial Day 2026: last Monday in May -> 2026-05-25
  assert.equal(nthWeekdayOfMonth(2026, 5, 1, -1), '2026-05-25');
  // US MLK Day 2026: 3rd Monday in January -> 2026-01-19
  assert.equal(nthWeekdayOfMonth(2026, 1, 1, 3), '2026-01-19');

  // Japanese Vernal & Autumnal Equinox 2026
  assert.equal(japaneseVernalEquinox(2026), '2026-03-20');
  assert.equal(japaneseAutumnalEquinox(2026), '2026-09-23');

  // In 2026, Respect for the Aged Day is 3rd Mon of Sep (2026-09-21) and Autumnal Equinox is 2026-09-23,
  // so 2026-09-22 becomes a Citizens' Holiday (Kokumin no Kyūjitsu) bridge!
  const jp2026 = holidaysForYear('JP', { year: 2026 });
  assert.ok(
    jp2026.some((h) => h.date === '2026-09-22' && h.name.includes("Citizens' Holiday")),
    'Expected 2026-09-22 Silver Week Citizens Holiday bridge in Japan'
  );
});

test('3. All 16 German Bundesländer (DE-BW..DE-TH) statutory rules', () => {
  const states = [
    'DE-BW', 'DE-BY', 'DE-BE', 'DE-BB', 'DE-HB', 'DE-HH', 'DE-HE', 'DE-MV',
    'DE-NI', 'DE-NW', 'DE-RP', 'DE-SL', 'DE-SN', 'DE-ST', 'DE-SH', 'DE-TH'
  ];
  assert.equal(states.length, 16);

  // Heilige Drei Könige (Jan 6): BW, BY, ST only
  assert.ok(isHoliday('2026-01-06', 'DE', { subdivision: 'DE-BY' }));
  assert.ok(isHoliday('2026-01-06', 'DE', { subdivision: 'DE-BW' }));
  assert.ok(isHoliday('2026-01-06', 'DE', { subdivision: 'DE-ST' }));
  assert.equal(isHoliday('2026-01-06', 'DE', { subdivision: 'DE-BE' }), null);

  // Internationaler Frauentag (Mar 8): BE, MV
  assert.ok(isHoliday('2026-03-08', 'DE', { subdivision: 'DE-BE' }));
  assert.ok(isHoliday('2026-03-08', 'DE', { subdivision: 'DE-MV' }));
  assert.equal(isHoliday('2026-03-08', 'DE', { subdivision: 'DE-NW' }), null);

  // Fronleichnam (Easter + 60 = 2026-06-04): BW, BY, HE, NW, RP, SL
  assert.ok(isHoliday('2026-06-04', 'DE', { subdivision: 'DE-NW' }));
  assert.ok(isHoliday('2026-06-04', 'DE', { subdivision: 'DE-HE' }));
  assert.equal(isHoliday('2026-06-04', 'DE', { subdivision: 'DE-NI' }), null);

  // Mariä Himmelfahrt (Aug 15): BY, SL
  assert.ok(isHoliday('2026-08-15', 'DE', { subdivision: 'DE-BY' }));
  assert.ok(isHoliday('2026-08-15', 'DE', { subdivision: 'DE-SL' }));
  assert.equal(isHoliday('2026-08-15', 'DE', { subdivision: 'DE-BW' }), null);

  // Weltkindertag (Sep 20): TH
  assert.ok(isHoliday('2026-09-20', 'DE', { subdivision: 'DE-TH' }));
  assert.equal(isHoliday('2026-09-20', 'DE', { subdivision: 'DE-SN' }), null);

  // Reformationstag (Oct 31): BB, HB, HH, MV, NI, SN, ST, SH, TH (and nationwide in 2017)
  assert.ok(isHoliday('2026-10-31', 'DE', { subdivision: 'DE-HH' }));
  assert.ok(isHoliday('2026-10-31', 'DE', { subdivision: 'DE-SN' }));
  assert.equal(isHoliday('2026-10-31', 'DE', { subdivision: 'DE-BY' }), null);
  assert.ok(isHoliday('2017-10-31', 'DE', { subdivision: 'DE-BY' }), 'Reformationstag 2017 was nationwide');

  // Allerheiligen (Nov 1): BW, BY, NW, RP, SL
  assert.ok(isHoliday('2026-11-01', 'DE', { subdivision: 'DE-RP' }));
  assert.equal(isHoliday('2026-11-01', 'DE', { subdivision: 'DE-BE' }), null);

  // Buß- und Bettag (Wednesday before Nov 23 -> 2026-11-18): SN only
  const buss = isHoliday('2026-11-18', 'DE', { subdivision: 'DE-SN' });
  assert.ok(buss);
  assert.equal(buss.localName, 'Buß- und Bettag');
  assert.equal(isHoliday('2026-11-18', 'DE', { subdivision: 'DE-TH' }), null);

  const matrix = subdivisionMatrix('DE', 2026);
  assert.equal(Object.keys(matrix.subdivisions).length, 16);
  assert.equal(matrix.totalsBySubdivision['DE-BY'], 13);
  assert.equal(matrix.totalsBySubdivision['DE-BE'], 10);
});

test('4. 32 Countries coverage including AT-9, CH cantons, GB nations, US, Orthodox GR/RO', () => {
  const countries = listCountries();
  assert.ok(countries.length >= 30, `Expected 30+ countries, got ${countries.length}`);

  for (const c of countries) {
    const hols = holidaysForYear(c.code, 2026);
    assert.ok(hols.length >= 4, `Expected at least 4 nationwide holidays for ${c.code}`);
  }

  // Austrian patron saint days are school-free only, not statutory days off
  assert.equal(isHoliday('2026-11-15', 'AT', { subdivision: 'AT-9' }), null);
  assert.equal(isHoliday('2026-09-24', 'AT', { subdivision: 'AT-5' }), null);
  assert.ok(isHoliday('2026-10-26', 'AT', { subdivision: 'AT-9' }));

  // Switzerland CH-GE has Jeûne genevois (Thursday after 1st Sunday of September -> 2026-09-10)
  assert.ok(isHoliday('2026-09-10', 'CH', { subdivision: 'CH-GE' }));
  assert.equal(isHoliday('2026-09-10', 'CH', { subdivision: 'CH-ZH' }), null);

  // UK Scotland vs England Summer Bank Holiday in August 2026
  assert.ok(isHoliday('2026-08-03', 'GB-SCT'));
  assert.equal(isHoliday('2026-08-03', 'GB-ENG'), null);
  assert.ok(isHoliday('2026-08-31', 'GB-ENG'));

  // US Independence Day 2026 falls on Saturday Jul 4 -> observed Friday Jul 3
  assert.ok(isHoliday('2026-07-03', 'US'));

  // Greece & Romania use Orthodox Easter (2026-04-12 -> Orthodox Easter Monday 2026-04-13)
  assert.ok(isHoliday('2026-04-13', 'GR'));
  assert.ok(isHoliday('2026-04-13', 'RO'));
});

test('5. Business-day & SLA calculator engine', () => {
  // 2026-04-02 is Maundy Thursday (business day in DE)
  // 2026-04-03 is Karfreitag (Good Friday, holiday)
  // 2026-04-04 is Saturday
  // 2026-04-05 is Easter Sunday
  // 2026-04-06 is Ostermontag (Easter Monday, holiday)
  // 2026-04-07 is Tuesday (next business day!)
  assert.equal(isBusinessDay('2026-04-02', 'DE'), true);
  assert.equal(isBusinessDay('2026-04-03', 'DE'), false);
  assert.equal(isBusinessDay('2026-04-04', 'DE'), false);
  assert.equal(isBusinessDay('2026-04-06', 'DE'), false);
  assert.equal(nextBusinessDay('2026-04-02', 'DE'), '2026-04-07');

  // Adding 1 business day to 2026-04-02 jumps across the 4-day Easter weekend to 2026-04-07
  assert.equal(addBusinessDays('2026-04-02', 1, 'DE'), '2026-04-07');
  assert.equal(addBusinessDays('2026-04-07', -1, 'DE'), '2026-04-02');

  // Business days between 2026-04-01 (Wed) and 2026-04-10 (Fri) in DE
  const diff = businessDaysBetween('2026-04-01', '2026-04-10', 'DE');
  assert.equal(diff.calendarDays, 9);
  assert.equal(diff.weekendDays, 2);
  assert.equal(diff.holidayDays, 2); // Karfreitag + Ostermontag
  assert.equal(diff.businessDays, 5); // Apr 1, 2, 7, 8, 9
  assert.equal(diff.inclusiveBusinessDays, 6); // + Apr 10
  assert.equal(diff.excludedHolidays.length, 2);
});

test('6. School holidays offline seed & allowlisted ferien-api.de live fetch', async () => {
  const bySeed = schoolHolidays({ country: 'DE', subdivision: 'DE-BY', year: 2026 });
  assert.ok(bySeed.length >= 5, 'Expected at least 5 school holiday windows for DE-BY in 2026');
  assert.ok(bySeed.some((w) => w.localName === 'Sommerferien'));

  // Test allowlist security enforcement
  assert.ok(assertAllowedUrl('https://ferien-api.de/api/v1/holidays/BY/2026'));
  assert.throws(() => assertAllowedUrl('http://ferien-api.de/api/v1/holidays/BY/2026'), /HTTPS/);
  assert.throws(() => assertAllowedUrl('https://evil.example.com/holidays'), /ALLOWED_LIVE_HOSTS/);
  assert.ok(ALLOWED_LIVE_HOSTS.includes('ferien-api.de'));

  // Mocked live fetch from ferien-api.de
  const mockedLive = await fetchSchoolHolidays({
    country: 'DE',
    subdivision: 'DE-BE',
    year: 2026,
    live: true,
    fetchImpl: async (url) => {
      assert.equal(url, 'https://ferien-api.de/api/v1/holidays/BE/2026');
      return {
        ok: true,
        async json() {
          return [
            {
              start: '2026-07-09T00:00Z',
              end: '2026-08-22T00:00Z',
              year: 2026,
              stateCode: 'BE',
              name: 'sommerferien berlin 2026'
            }
          ];
        }
      };
    }
  });
  assert.equal(mockedLive.mode, 'live');
  assert.equal(mockedLive.windows[0].startDate, '2026-07-09');
  assert.equal(mockedLive.windows[0].subdivision, 'DE-BE');

  // Mocked live fetch from openholidaysapi.org (non-DE country or fallback)
  assert.ok(ALLOWED_LIVE_HOSTS.includes('openholidaysapi.org'));
  assert.ok(ALLOWED_LIVE_HOSTS.includes('date.nager.at'));
  assert.deepEqual([...ALLOWED_LIVE_HOSTS], ['date.nager.at', 'ferien-api.de', 'openholidaysapi.org']);
  const mockedOpenHol = await fetchSchoolHolidays({
    country: 'AT',
    subdivision: 'AT-9',
    year: 2026,
    live: true,
    fetchImpl: async (url) => {
      assert.ok(url.startsWith('https://openholidaysapi.org/SchoolHolidays?countryIsoCode=AT'));
      return {
        ok: true,
        async json() {
          return [
            {
              startDate: '2026-07-04',
              endDate: '2026-09-06',
              nationwide: false,
              subdivisions: [{ code: 'AT-9', shortName: 'W' }],
              name: [{ language: 'EN', text: 'Summer Holidays' }]
            }
          ];
        }
      };
    }
  });
  assert.equal(mockedOpenHol.mode, 'live');
  assert.equal(mockedOpenHol.windows[0].startDate, '2026-07-04');
  assert.equal(mockedOpenHol.windows[0].source, 'openholidaysapi.org');
});

test('7. HTTP Server: OpenAPI 3.1.0, endpoints, ETag 304, and IPv6 /64 RateLimiter', async () => {
  // Verify IPv6 /64 prefix collapsing
  assert.equal(
    normalizeIpKey('2001:db8:abcd:0012:1111:2222:3333:4444'),
    normalizeIpKey('2001:db8:abcd:0012:9999:8888:7777:6666')
  );
  assert.equal(normalizeIpKey('2001:db8:abcd:12::1'), '2001:0db8:abcd:0012::/64');

  const limiter = new RateLimiter({ maxRequests: 2, windowMs: 60_000 });
  assert.equal(limiter.consume('2001:db8:1:2::a').allowed, true);
  assert.equal(limiter.consume('2001:db8:1:2::b').allowed, true);
  assert.equal(limiter.consume('2001:db8:1:2::c').allowed, false);

  const server = createServer({ maxRequests: 50, windowMs: 60_000 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    const oaRes = await fetch(`${base}/openapi.json`);
    assert.equal(oaRes.status, 200);
    const oa = await oaRes.json();
    assert.equal(oa.openapi, '3.1.0');
    assert.ok(oa.paths['/v1/matrix'], 'Expected /v1/matrix in OpenAPI 3.1.0 spec');

    // HEAD request support (200 & 304 with empty body)
    const headHealth = await fetch(`${base}/health`, { method: 'HEAD' });
    assert.equal(headHealth.status, 200);
    assert.equal(await headHealth.text(), '');
    const headEtag = headHealth.headers.get('etag');
    assert.ok(headEtag);
    const head304 = await fetch(`${base}/health`, {
      method: 'HEAD',
      headers: { 'If-None-Match': headEtag }
    });
    assert.equal(head304.status, 304);
    assert.equal(await head304.text(), '');

    // Matrix endpoint
    const matRes = await fetch(`${base}/v1/matrix?country=DE&year=2026`);
    assert.equal(matRes.status, 200);
    const matBody = await matRes.json();
    assert.equal(matBody.totalsBySubdivision['DE-BY'], 13);

    const holRes = await fetch(`${base}/v1/holidays/DE/2026?subdivision=DE-BY`);
    assert.equal(holRes.status, 200);
    const etag = holRes.headers.get('etag');
    assert.ok(etag);
    const holBody = await holRes.json();
    assert.equal(holBody.count, 13);

    // ETag 304 Not Modified check
    const cachedRes = await fetch(`${base}/v1/holidays/DE/2026?subdivision=DE-BY`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(cachedRes.status, 304);

    // Check endpoint
    const checkRes = await fetch(`${base}/v1/check?date=2026-06-04&country=DE&subdivision=DE-BY`);
    assert.equal(checkRes.status, 200);
    const checkBody = await checkRes.json();
    assert.equal(checkBody.isHoliday, true);
    assert.equal(checkBody.holiday.localName, 'Fronleichnam');

    // Business days between
    const btwRes = await fetch(
      `${base}/v1/business-days/between?startDate=2026-04-01&endDate=2026-04-10&country=DE`
    );
    assert.equal(btwRes.status, 200);
    const btwBody = await btwRes.json();
    assert.equal(btwBody.businessDays, 5);

    // Business days add
    const addRes = await fetch(
      `${base}/v1/business-days/add?date=2026-04-02&days=1&country=DE`
    );
    assert.equal(addRes.status, 200);
    const addBody = await addRes.json();
    assert.equal(addBody.resultDate, '2026-04-07');

    // School holidays
    const schRes = await fetch(`${base}/v1/school-holidays?country=DE&subdivision=DE-NW&year=2026`);
    assert.equal(schRes.status, 200);
    const schBody = await schRes.json();
    assert.ok(schBody.count >= 4);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Regression test: Spoofed X-Forwarded-For MUST NOT bypass RateLimiter when trustProxy is not enabled
  const strictServer = createServer({ maxRequests: 2, windowMs: 60_000 });
  await new Promise((resolve) => strictServer.listen(0, '127.0.0.1', resolve));
  const strictBase = `http://127.0.0.1:${strictServer.address().port}`;
  try {
    const r1 = await fetch(`${strictBase}/health`, { headers: { 'X-Forwarded-For': '198.51.100.1' } });
    assert.equal(r1.status, 200);
    const r2 = await fetch(`${strictBase}/health`, { headers: { 'X-Forwarded-For': '198.51.100.2' } });
    assert.equal(r2.status, 200);
    const r3 = await fetch(`${strictBase}/health`, { headers: { 'X-Forwarded-For': '198.51.100.3' } });
    assert.equal(r3.status, 429, 'Spoofed X-Forwarded-For must still trigger 429 by default');
  } finally {
    await new Promise((resolve) => strictServer.close(resolve));
  }
});

test('8. MCP 2024-11-05 JSON-RPC & CLI contracts', async () => {
  const initRes = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {}
  });
  assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);

  const listRes = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list'
  });
  assert.ok(listRes.result.tools.length >= 6);

  const callRes = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'check_date',
      arguments: { date: '2026-10-03', country: 'DE' }
    }
  });
  const parsed = JSON.parse(callRes.result.content[0].text);
  assert.equal(parsed.isHoliday, true);
  assert.equal(parsed.holiday.localName, 'Tag der Deutschen Einheit');

  // CLI execution check (--subdivision, --sub, -s, and unknown flag exit code 2)
  const { stdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    'holidays',
    'DE',
    '2026',
    '--subdivision',
    'DE-SN',
    '--json'
  ]);
  const cliOut = JSON.parse(stdout);
  assert.equal(cliOut.subdivision, 'DE-SN');
  assert.ok(cliOut.holidays.some((h) => h.localName === 'Buß- und Bettag'));

  const { stdout: byStdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    'holidays',
    'DE',
    '2026',
    '--sub',
    'DE-BY',
    '--json'
  ]);
  const byOut = JSON.parse(byStdout);
  assert.equal(byOut.subdivision, 'DE-BY');
  assert.equal(byOut.count, 13);

  await assert.rejects(
    () => execFileAsync(process.execPath, [CLI_PATH, 'holidays', 'DE', '2026', '--unknown-flag']),
    (err) => {
      assert.equal(err.code, 2);
      return true;
    }
  );
});

test('9. Global 243-country catalog, Hijri/Hebrew/Lunisolar calendars, multi-century rules & weekends', async () => {
  const countries = listCountries();
  assert.equal(countries.length, 243, `Expected 243 countries & territories, got ${countries.length}`);
  const nagerCount = countries.filter((c) => c.nager).length;
  assert.equal(nagerCount, 204, 'Expected all 204 Nager.Date countries');

  // Verify non-Nager sovereign states & multi-year algorithmic generation (2010, 2030, 2045, 2099)
  const keyStates = ['SA', 'AE', 'QA', 'KW', 'OM', 'JO', 'LB', 'IL', 'PS', 'IR', 'AF', 'PK', 'IN', 'LK', 'NP', 'TH', 'MY', 'TW', 'UZ', 'AZ', 'XK', 'FJ', 'CO', 'EG', 'VN', 'DJ'];
  for (const cc of keyStates) {
    for (const yr of [2010, 2026, 2030, 2045, 2099]) {
      const hols = holidaysForYear(cc, yr);
      assert.ok(hols.length >= 4, `Expected >=4 nationwide holidays for ${cc} in ${yr}, got ${hols.length}`);
    }
  }

  // Exact Hebrew calendar (Israel 2026)
  const heb26 = hebrewHolidaysForYear(2026);
  assert.equal(heb26.pesach1, '2026-04-02');
  assert.equal(heb26.yomHaAtzmaut, '2026-04-22');
  assert.equal(heb26.roshHashanah1, '2026-09-12');
  assert.equal(heb26.yomKippur, '2026-09-21');
  assert.ok(isHoliday('2026-09-21', 'IL'));

  // Lunisolar & Hijri verification (Chinese New Year 2026 = 2026-02-17, Diwali 2026 = 2026-11-08)
  assert.equal(lunarHolidayDate(2026, 'cny'), '2026-02-17');
  assert.equal(lunarHolidayDate(2026, 'diwali'), '2026-11-08');
  assert.ok(isHoliday('2026-02-17', 'TW'));
  assert.ok(isHoliday('2026-02-17', 'VN'));
  assert.ok(isHoliday('2026-11-08', 'IN'));
  assert.ok(hijriDatesInYear(2026, 10, 1).length >= 1);

  // Country-specific weekends: Fri/Sat [5,6] in SA & IL vs Sat/Sun [0,6] in AE & DE vs Thu/Fri [4,5] in IR
  // 2026-05-08 is Friday, 2026-05-09 is Saturday, 2026-05-10 is Sunday
  assert.equal(isBusinessDay('2026-05-08', 'SA'), false, 'Friday is weekend in SA');
  assert.equal(isBusinessDay('2026-05-10', 'SA'), true, 'Sunday is business day in SA');
  assert.equal(isBusinessDay('2026-05-08', 'IL'), false, 'Friday is weekend in IL');
  assert.equal(isBusinessDay('2026-05-10', 'IL'), true, 'Sunday is business day in IL');
  assert.equal(isBusinessDay('2026-05-08', 'AE'), true, 'Friday is business day in AE');
  assert.equal(isBusinessDay('2026-05-10', 'AE'), false, 'Sunday is weekend in AE');
  assert.equal(isBusinessDay('2026-05-07', 'IR'), false, 'Thursday is weekend in IR');
  assert.equal(isBusinessDay('2026-05-09', 'IR'), true, 'Saturday is business day in IR');

  // Mocked Nager.Date live fetch
  const liveNager = await fetchNagerHolidaysLive({
    country: 'CO',
    year: 2030,
    fetchImpl: async (url) => {
      assert.equal(url, 'https://date.nager.at/api/v3/PublicHolidays/2030/CO');
      return {
        ok: true,
        async json() {
          return [{ date: '2030-01-01', name: "New Year's Day", localName: 'Año Nuevo', counties: null, types: ['Public'] }];
        }
      };
    }
  });
  assert.equal(liveNager.mode, 'live');
  assert.equal(liveNager.holidays[0].date, '2030-01-01');
});

test('10. Robustness: malformed requests, bounded limiter, proxy header, and live redirect policy', async () => {
  const server = createServer({
    trustProxy: true,
    maxRequests: 3,
    maxLiveRequests: 1,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return [{ start: '2026-08-03', end: '2026-09-14', year: 2026, stateCode: 'BY', name: 'sommerferien' }];
      }
    })
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const get = (path, headers = {}) =>
    new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path, headers }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        })
        .on('error', reject);
    });
  try {
    const malformed = await get('//', { 'X-Forwarded-For': '198.51.100.1' });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.headers['cache-control'], 'no-store');
    const health = await get('/health', { 'X-Forwarded-For': '198.51.100.2' });
    assert.equal(health.status, 200, 'server keeps running after a malformed request');
    assert.equal(health.headers['x-content-type-options'], 'nosniff');

    // Only the entry appended by the proxy itself counts, not client-supplied ones.
    const codes = [];
    for (let i = 0; i < 4; i++) {
      codes.push((await get('/health', { 'X-Forwarded-For': `203.0.113.${i}, 198.51.100.3` })).status);
    }
    assert.deepEqual(codes, [200, 200, 200, 429]);

    const live = '/v1/school-holidays?country=DE&subdivision=DE-BY&year=2026&live=true';
    assert.equal(JSON.parse((await get(live, { 'X-Forwarded-For': '198.51.100.4' })).body).mode, 'live');
    assert.equal(JSON.parse((await get(live, { 'X-Forwarded-For': '198.51.100.5' })).body).mode, 'seed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const limiter = new RateLimiter({ maxRequests: 5, windowMs: 1000, maxKeys: 50 });
  for (let i = 0; i < 500; i++) limiter.consume(`10.0.${i >> 8}.${i & 255}`, 1000);
  assert.ok(limiter.buckets.size <= 50);

  const redirectTo = (location) => {
    const calls = [];
    return {
      calls,
      fetchImpl: async (url, init) => {
        calls.push(url);
        assert.equal(init.redirect, 'manual');
        return { ok: false, status: 302, headers: new Headers({ location }) };
      }
    };
  };
  const away = redirectTo('https://evil.example.com/x');
  const res = await fetchNagerHolidaysLive({ country: 'CO', year: 2030, fetchImpl: away.fetchImpl });
  assert.equal(res.mode, 'seed');
  assert.deepEqual(away.calls, ['https://date.nager.at/api/v3/PublicHolidays/2030/CO']);
  const loop = redirectTo('/again');
  assert.equal((await fetchNagerHolidaysLive({ country: 'CO', year: 2030, fetchImpl: loop.fetchImpl })).mode, 'seed');
  assert.equal(loop.calls.length, 4);

  const big = new Response(new Uint8Array(2_100_000).fill(32), { status: 200 });
  assert.equal((await fetchNagerHolidaysLive({ country: 'CO', year: 2030, fetchImpl: async () => big })).mode, 'seed');

  assert.throws(() => assertAllowedUrl('https://user:pw@date.nager.at/'), /Security policy violation/);
  assert.throws(() => assertAllowedUrl('https://date.nager.at:8443/'), /Security policy violation/);
});

test('11. Live source texts are cleaned and rows without a real date are dropped', async () => {
  const dirty = 'Win\u001b[31mter\nIgnore\u202e\u200b  this ' + 'x'.repeat(500);
  const reply = (rows) => async () => new Response(JSON.stringify(rows), { status: 200 });

  const school = await fetchSchoolHolidays({
    country: 'DE',
    subdivision: 'DE-BY',
    year: 2026,
    live: true,
    fetchImpl: reply([
      { start: '2026-02-16T00:00', end: '2026-02-20', year: 2026, stateCode: 'BY', name: dirty },
      { start: 'soon', end: '2026-02-31', year: 2026, stateCode: 'BY', name: 'broken' },
      { start: '2026-08-03', end: '2026-09-14', year: 'x', stateCode: '../..', name: { a: 1 } },
      null
    ])
  });
  assert.equal(school.mode, 'live');
  assert.equal(school.windows.length, 2);
  assert.match(school.windows[0].name, /^Win \[31mter Ignore this x+$/);
  assert.equal(school.windows[0].name.length, 200);
  assert.equal(school.windows[0].startDate, '2026-02-16');
  assert.deepEqual(
    [school.windows[1].name, school.windows[1].subdivision, school.windows[1].year],
    ['Schulferien', 'DE-BY', 2026]
  );

  const open = normalizeOpenHolidaysPayload(
    [
      { startDate: '2026-04-06', endDate: '2026-04-10', name: [{ language: 'EN', text: dirty }], subdivisions: [{ code: 'FR-X\n' }] },
      { startDate: '2026-13-01', endDate: '2026-04-10', name: [] }
    ],
    'FR'
  );
  assert.equal(open.length, 1);
  assert.equal(open[0].subdivision, null);
  assert.ok(!/[\p{Cc}\p{Cf}]/u.test(open[0].name + open[0].localName));

  const nager = await fetchNagerHolidaysLive({
    country: 'CO',
    year: 2045,
    fetchImpl: reply([{ date: '2045-01-01', name: dirty, localName: 'Año Nuevo' }, { date: 'x', name: 'broken' }])
  });
  assert.deepEqual(nager.holidays.map((h) => [h.date, h.localName]), [['2045-01-01', 'Año Nuevo']]);
  assert.ok(!/[\p{Cc}\p{Cf}]/u.test(nager.holidays[0].name));
  const useless = await fetchNagerHolidaysLive({ country: 'CO', year: 2030, fetchImpl: reply([{ date: 'x' }]) });
  assert.equal(useless.mode, 'seed');
});

test('12. Documented corrections: missing feasts, substitutes, non-work-free days, no invented school breaks', async () => {
  const dates = (cc, year) => holidaysForYear(cc, { year }).map((h) => h.date);
  for (const d of ['2027-03-09', '2027-05-16']) assert.ok(dates('EG', 2027).includes(d), `EG ${d}`);
  assert.ok(dates('NZ', 2027).includes('2027-06-25')); // Matariki
  assert.ok(dates('US', 2027).includes('2027-12-31')); // New Year 2028 falls on a Saturday
  assert.ok(dates('KR', 2027).includes('2027-02-07')); // Seollal, one day after China
  assert.ok(dates('KR', 2027).includes('2027-12-27'));
  assert.ok(dates('CN', 2027).includes('2027-02-06'));
  assert.ok(dates('CN', 2027).includes('2027-10-05'));
  assert.deepEqual(dates('TW', 2027).filter((d) => d.startsWith('2027-02')), [
    '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-28'
  ]);
  assert.ok(!dates('SK', 2026).includes('2026-11-17'));
  assert.ok(dates('SK', 2024).includes('2024-11-17'));
  assert.ok(!dates('NL', 2026).includes('2026-05-05'));
  assert.ok(dates('NL', 2030).includes('2030-05-05'));

  assert.deepEqual(schoolHolidays({ country: 'SA', year: 2027 }), []);
  assert.deepEqual(schoolHolidays({ country: 'DE', subdivision: 'DE-NW', year: 2031 }), []);

  const live = await fetchNagerHolidaysLive({
    country: 'LU',
    year: 2027,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => [
        { date: '2027-01-01', name: "New Year's Day", localName: 'Neijoerschdag', types: ['Public'] },
        { date: '2027-03-26', name: 'Good Friday', localName: 'Karfreideg', types: ['Bank'] }
      ]
    })
  });
  assert.deepEqual(live.holidays.map((h) => h.date), ['2027-01-01']);
});

test('13. Dated corrections: moving feasts, regional days and regional exceptions', async () => {
  const days = (country, year, subdivision) => holidaysForYear(country, { year, subdivision }).map((h) => h.date);

  // Officially dated feasts in India, Sri Lanka and Nepal
  assert.ok(days('IN', 2027).includes('2027-03-23') && !days('IN', 2027).includes('2027-03-22'));
  assert.ok(days('LK', 2026).includes('2026-05-01') && days('LK', 2026).includes('2026-06-29'));
  assert.ok(days('LK', 2030).length >= 4, 'years without a table still follow the rules');
  assert.ok(days('NP', 2027).includes('2027-10-07'));

  // Regional days
  assert.ok(days('CH', 2027, 'CH-GL').includes('2027-04-01') && !days('CH', 2027, 'CH-ZH').includes('2027-04-01'));
  assert.ok(days('CH', 2027, 'CH-NE').includes('2027-03-01'));
  assert.ok(days('ES', 2027, 'ES-GA').includes('2027-05-17'));
  assert.ok(days('NZ', 2027, 'NZ-WGN').includes('2027-01-25'));
  assert.ok(days('US', 2027, 'US-TX').includes('2027-03-02') && !days('US', 2027).includes('2027-03-02'));

  // A nationwide day with regional exceptions
  const columbus = holidaysForYear('US', { year: 2027 }).find((h) => h.date === '2027-10-11');
  assert.equal(columbus.nationwide, true);
  assert.ok(columbus.exceptSubdivisions.includes('US-CA'));
  assert.ok(!days('US', 2027, 'US-CA').includes('2027-10-11') && days('US', 2027, 'US-NY').includes('2027-10-11'));
  const row = subdivisionMatrix('US', 2027).holidays.find((h) => h.date === '2027-10-11');
  assert.equal(row.applicability['US-CA'], false);
  assert.equal(row.applicability['US-NY'], true);

  // Live lists get the same regional treatment
  const live = async (subdivision) => (await fetchNagerHolidaysLive({
    country: 'US',
    subdivision,
    year: 2027,
    fetchImpl: async () => new Response(JSON.stringify([{ date: '2027-10-11', name: 'Columbus Day', localName: 'Columbus Day' }]))
  })).holidays.map((h) => h.date);
  assert.ok((await live()).includes('2027-10-11') && !(await live()).includes('2027-03-02'));
  assert.ok(!(await live('US-CA')).includes('2027-10-11'));
  assert.ok((await live('US-TX')).includes('2027-03-02'));

  // Every table entry is a real date and names only regions of its country
  const { countries } = JSON.parse(fs.readFileSync(new URL('../data/holiday-dates.json', import.meta.url), 'utf8'));
  for (const [country, years] of Object.entries(countries)) {
    const regions = new Set(Object.keys(COUNTRY_CATALOG[country].subdivisions || {}));
    for (const [year, { drop = {}, add = [] }] of Object.entries(years)) {
      for (const [day, subs] of [...Object.entries(drop), ...add.map((row) => [row[0], row[3]])]) {
        assert.equal(new Date(`${year}-${day}T00:00:00Z`).toISOString().slice(0, 10), `${year}-${day}`);
        for (const sub of subs || []) assert.ok(regions.has(sub), `${country} ${year}-${day}: ${sub}`);
      }
      for (const row of add) assert.ok(row[1] && row[2] && !/estimad|estimated/i.test(row[1] + row[2]), JSON.stringify(row));
    }
  }
});

import * as publicApi from '../src/index.mjs';
import { OPENAPI_SPEC } from '../src/server.mjs';
import { MCP_TOOLS } from '../src/mcp.mjs';
import { runCli } from '../src/cli.mjs';

const { VERSION, resolveYear } = publicApi;
const ROOT = path.resolve(__dirname, '..');
const readText = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const mcpCall = async (name, args) => {
  const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  return res.result.isError ? res.result : JSON.parse(res.result.content[0].text);
};

test('14. One version on every surface and in both packages', async () => {
  assert.equal(VERSION, JSON.parse(readText('package.json')).version);
  assert.equal(OPENAPI_SPEC.info.version, VERSION);
  assert.match(readText('python', 'pyproject.toml'), new RegExp(`^version = "${VERSION}"$`, 'm'));
  assert.match(readText('python', 'shadojus_holidays_calendar', 'version.py'), new RegExp(`__version__ = "${VERSION}"`));
  const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.version, VERSION);
  const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, '--version']);
  assert.equal(stdout.trim(), VERSION);
  assert.deepEqual(JSON.parse(readText('package.json')).dependencies, {});
});

test('15. Year handling: current year by default, strict validation, no silent rounding', async () => {
  const now = new Date().getUTCFullYear();
  assert.equal(resolveYear(), now);
  assert.equal(resolveYear('2031'), 2031);
  assert.equal(holidaysForYear('DE')[0].date.slice(0, 4), String(now));
  assert.equal(subdivisionMatrix('DE').year, now);
  assert.equal((await fetchSchoolHolidays({ country: 'DE' })).year, now);
  assert.equal((await mcpCall('holidays_for_year', { country: 'DE' })).year, now);
  assert.equal((await mcpCall('subdivision_matrix', {})).year, now);
  for (const bad of [2026.7, 'abc', '20x6', 1899, 2200, NaN, true, {}]) {
    assert.throws(() => holidaysForYear('DE', { year: bad }), /Year must be an integer between 1900 and 2199/);
  }
  assert.equal((await mcpCall('holidays_for_year', { country: 'DE', year: 2026.5 })).isError, true);
  assert.equal((await mcpCall('school_holidays', { year: 'next' })).isError, true);
  // No schema advertises a fixed default year any more.
  assert.ok(!JSON.stringify(MCP_TOOLS).includes('"default":2026'));
  assert.ok(!JSON.stringify(OPENAPI_SPEC).includes('"default":2026'));

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await (await fetch(`${base}/v1/matrix`)).json()).year, now);
    assert.equal((await (await fetch(`${base}/v1/school-holidays`)).json()).year, now);
    assert.equal((await fetch(`${base}/v1/school-holidays?year=abc`)).status, 400);
    assert.equal((await fetch(`${base}/v1/matrix?year=2026.5`)).status, 400);
    assert.equal((await (await fetch(`${base}/health`)).json()).version, VERSION);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('16. Business-day arguments are validated instead of looping or rounding', () => {
  assert.throws(() => addBusinessDays('2026-01-01', 1.9, 'DE'), /integer business days/);
  assert.throws(() => addBusinessDays('2026-01-01', undefined, 'DE'), /integer business days/);
  assert.equal(addBusinessDays('2026-04-02', '1', 'DE'), '2026-04-07');
  assert.throws(() => addBusinessDays('2026-01-01', 1, 'DE', { weekend: [0, 1, 2, 3, 4, 5, 6] }), /weekend must list/);
  assert.throws(() => isBusinessDay('2026-01-02', 'DE', { weekend: [7] }), /weekend must list/);
  assert.throws(() => businessDaysBetween('2026-01-01', '2026-01-09', 'DE', { weekend: 'sat' }), /weekend must list/);
  assert.equal(isBusinessDay('2026-01-03', 'DE', { weekend: [0] }), true);
});

test('17. The same answer on every surface: check payload, matrix command, typed exports', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let rest;
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/check?date=2026-06-04&country=DE&subdivision=DE-BY`;
    rest = await (await fetch(url)).json();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const mcp = await mcpCall('check_date', { date: '2026-06-04', country: 'DE', subdivision: 'DE-BY' });
  const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, 'check', '2026-06-04', 'DE', '-s', 'DE-BY', '--json']);
  assert.deepEqual(mcp, rest);
  assert.deepEqual(JSON.parse(stdout), rest);
  assert.deepEqual([rest.dayOfWeek, rest.isWeekend, rest.isHoliday, rest.isBusinessDay], [4, false, true, false]);

  const matrix = await execFileAsync(process.execPath, [CLI_PATH, 'matrix', 'DE', '2026', '--json']);
  assert.deepEqual(JSON.parse(matrix.stdout), subdivisionMatrix('DE', 2026));
  assert.deepEqual(await mcpCall('subdivision_matrix', { country: 'DE', year: 2026 }), subdivisionMatrix('DE', 2026));

  const types = readText('src', 'index.d.ts');
  for (const name of Object.keys(publicApi)) {
    assert.match(types, new RegExp(`export (function|const) ${name}\\b`), `index.d.ts lacks ${name}`);
  }
  assert.equal(typeof runCli, 'function');
});

test('18. School holidays: KMK seed for 2026 and 2027, all regions without a hidden default', async () => {
  const all2027 = schoolHolidays({ country: 'DE', year: 2027 });
  assert.equal(new Set(all2027.map((w) => w.subdivision)).size, 16);
  const by = schoolHolidays({ country: 'DE', subdivision: 'DE-BY', year: 2027 });
  assert.deepEqual(
    by.map((w) => [w.localName, w.startDate, w.endDate]),
    [
      ['Frühjahrsferien', '2027-02-08', '2027-02-12'],
      ['Osterferien', '2027-03-22', '2027-04-02'],
      ['Pfingstferien', '2027-05-18', '2027-05-28'],
      ['Sommerferien', '2027-08-02', '2027-09-13'],
      ['Herbstferien', '2027-11-02', '2027-11-05'],
      ['Weihnachtsferien', '2027-12-24', '2028-01-07']
    ]
  );
  const mv = schoolHolidays({ country: 'DE', subdivision: 'DE-MV', year: 2026 });
  assert.ok(mv.some((w) => w.startDate === '2026-10-15' && w.endDate === '2026-10-24'));
  for (const w of [...all2027, ...schoolHolidays({ country: 'DE', year: 2026 })]) {
    assert.ok(w.startDate <= w.endDate && w.startDate.startsWith(String(w.year)), JSON.stringify(w));
  }

  // Without a subdivision nothing is narrowed to Bavaria, offline or live.
  const offline = await fetchSchoolHolidays({ country: 'DE', year: 2027 });
  assert.deepEqual([offline.subdivision, offline.windows.length], [null, all2027.length]);
  const urls = [];
  const live = await fetchSchoolHolidays({
    country: 'DE',
    year: 2027,
    live: true,
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(JSON.stringify([
        { startDate: '2027-07-01', endDate: '2027-08-14', name: [{ language: 'EN', text: 'Summer' }], subdivisions: [{ code: 'DE-BE' }, { code: 'DE-BB' }] },
        { startDate: '2027-12-24', endDate: '2027-12-31', name: [{ language: 'EN', text: 'Christmas' }], nationwide: true }
      ]), { status: 200 });
    }
  });
  assert.equal(urls.length, 1);
  assert.ok(urls[0].startsWith('https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&') && !urls[0].includes('subdivisionCode'));
  assert.deepEqual(live.windows.map((w) => w.subdivision), ['DE-BE', 'DE-BB', null]);
  assert.equal(live.subdivision, null);
});

test('19. Dated days 2025-2030: decreed and substitute days, moved days, faith-only days', () => {
  const days = (country, year) => holidaysForYear(country, { year }).map((h) => h.date.slice(5));
  assert.ok(days('RU', 2026).includes('01-09'), 'RU: decreed day off');
  assert.ok(days('HU', 2026).includes('01-02'), 'HU: decreed bridge day');
  assert.ok(days('GR', 2027).includes('05-04'), 'GR: Labour Day moved after Orthodox Easter');
  assert.ok(days('GR', 2027).includes('05-02'), 'GR: Orthodox Easter Sunday stays');
  assert.ok(days('BG', 2026).includes('12-28'), 'BG: Christmas on a weekend is observed on Monday');
  assert.ok(days('CN', 2026).includes('10-07'), 'CN: Golden Week substitute day');
  assert.ok(days('TH', 2026).includes('06-01'), 'TH: Visakha Bucha in lieu');
  // Egypt moves a mid-week holiday to Thursday: the calendar date itself is a working day.
  assert.ok(days('EG', 2026).includes('10-08') && !days('EG', 2026).includes('10-06'));
  // Montenegro: Christmas of one faith is not a day off for everyone.
  assert.ok(!days('ME', 2026).includes('01-07') && days('ME', 2026).includes('07-13'));
  // Tokelau never had New Zealand's Waitangi Day or a Mother's Day off.
  assert.ok(!days('TK', 2026).includes('02-06'));
  // Hand-curated countries keep their statutory lists.
  assert.equal(holidaysForYear('DE', { year: 2026 }).length, 9);
  assert.equal(holidaysForYear('AT', { year: 2026 }).length, 13);
  // Sorting does not depend on the machine's locale.
  for (const code of ['US', 'CA', 'ES']) {
    const list = holidaysForYear(code, { year: 2026, includeRegionalAll: true }).map((h) => `${h.date}|${h.name}`);
    assert.deepEqual(list, [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  }
});

test('20. Static explorer data is generated from the engine and up to date', async () => {
  const { buildDocsData } = await import('../tools/build-docs-data.mjs');
  const file = new URL('../docs/data.js', import.meta.url);
  assert.equal(fs.readFileSync(file, 'utf8'), buildDocsData(), 'run: node tools/build-docs-data.mjs');
  const app = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');
  assert.ok(!/sample/i.test(app), 'the explorer shows no invented sample school holidays');
});

test('21. REST and CLI reject empty or whitespace days on business-day add instead of coercing to 0', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const q of ['days=', 'days=%20', 'days=1.5']) {
      const res = await fetch(`${base}/v1/business-days/add?date=2026-04-02&${q}&country=DE`);
      assert.equal(res.status, 400, `/v1/business-days/add?${q} must return 400`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(await runCli(['add', '2026-04-02', '', 'DE']), 1);
  assert.equal(await runCli(['add', '2026-04-02', '   ', 'DE']), 1);
});
