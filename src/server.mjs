#!/usr/bin/env node
/**
 * @shadojus/open-holidays-calendar — Zero-dependency HTTP REST API Server
 * Features:
 * - OpenAPI 3.1.0 (/openapi.json)
 * - Deterministic SHA-256 ETag & HTTP 304 Not Modified
 * - IPv6 /64 prefix-normalized token-bucket RateLimiter (HTTP 429)
 * - Endpoints: /health, /openapi.json, /v1/countries, /v1/holidays/:country/:year,
 *   /v1/check, /v1/business-days/between, /v1/business-days/add, /v1/school-holidays, /v1/matrix
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  listCountries,
  listSources,
  holidaysForYear,
  isHoliday,
  isBusinessDay,
  nextBusinessDay,
  addBusinessDays,
  businessDaysBetween,
  fetchSchoolHolidays,
  subdivisionMatrix,
  dayOfWeek,
  parseIsoDate,
  normalizeLocation,
  resolveYear,
  VERSION,
  COUNTRY_CATALOG
} from './index.mjs';

/**
 * Normalize an IPv4 or IPv6 address into a rate-limit bucket key.
 * Collapses IPv6 addresses to their /64 prefix (first 4 hextets) so rotating
 * SLAAC privacy addresses share a single rate-limit bucket.
 * @param {string} rawIp
 * @returns {string}
 */
export function normalizeIpKey(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return '127.0.0.1';
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (ip === '::1') return '::1/64';
  if (!ip.includes(':')) {
    return ip;
  }
  // Strip zone index if present (e.g. %eth0)
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Expand :: in IPv6 address to 8 hextets
  const halves = ip.split('::');
  let groups = [];
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const missing = Math.max(0, 8 - (left.length + right.length));
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = ip.split(':');
  }
  const normalized = groups.slice(0, 4).map((g) => g.padStart(4, '0'));
  while (normalized.length < 4) normalized.push('0000');
  return `${normalized.join(':')}::/64`;
}

/**
 * Fixed-window / sliding-reset RateLimiter keyed by normalized IP / IPv6 /64 prefix.
 */
export class RateLimiter {
  /**
   * @param {{ maxRequests?: number, windowMs?: number, maxKeys?: number }} [options]
   */
  constructor(options = {}) {
    this.maxRequests = options.maxRequests ?? 120;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.buckets = new Map();
  }

  /**
   * Check and consume 1 request token for `rawIp`.
   * @param {string} rawIp
   * @param {number} [now]
   * @returns {{ allowed: boolean, key: string, remaining: number, retryAfterSec: number, limit: number }}
   */
  consume(rawIp, now = Date.now()) {
    const key = normalizeIpKey(rawIp);
    let bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.delete(key);
      if (this.buckets.size >= this.maxKeys) this.prune(now);
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    const allowed = bucket.count <= this.maxRequests;
    const remaining = Math.max(0, this.maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return {
      allowed,
      key,
      remaining,
      retryAfterSec,
      limit: this.maxRequests
    };
  }

  /** Drop expired buckets, then the oldest ones until there is room for one more key. */
  prune(now = Date.now()) {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) this.buckets.delete(key);
    }
    for (const key of this.buckets.keys()) {
      if (this.buckets.size < this.maxKeys) break;
      this.buckets.delete(key);
    }
  }
}

export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: '@shadojus/open-holidays-calendar API',
    version: VERSION,
    description:
      'Deterministic Worldwide Public Holidays (Subdivision-Level), School Breaks & Business-Day Calculator API.',
    license: {
      name: 'MIT',
      identifier: 'MIT'
    }
  },
  paths: {
    '/health': {
      get: {
        operationId: 'getHealth',
        summary: 'Service health check',
        responses: { '200': { description: 'Healthy status' } }
      }
    },
    '/openapi.json': {
      get: {
        operationId: 'getOpenApiSpec',
        summary: 'OpenAPI 3.1.0 specification',
        responses: { '200': { description: 'OpenAPI 3.1.0 document' } }
      }
    },
    '/v1/countries': {
      get: {
        operationId: 'listCountries',
        summary: 'List all supported countries and subdivisions',
        responses: { '200': { description: 'Country and subdivision catalog' } }
      }
    },
    '/v1/holidays/{country}/{year}': {
      get: {
        operationId: 'getHolidaysForYear',
        summary: 'Get statutory public holidays for a country and year',
        parameters: [
          { name: 'country', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'year', in: 'path', required: true, schema: { type: 'integer', minimum: 1900, maximum: 2199 } },
          { name: 'subdivision', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'includeRegionalAll', in: 'query', required: false, schema: { type: 'boolean' } }
        ],
        responses: {
          '200': { description: 'Deterministic holiday list' },
          '304': { description: 'Not Modified (ETag match)' },
          '400': { description: 'Invalid country, subdivision, or year' }
        }
      }
    },
    '/v1/check': {
      get: {
        operationId: 'checkDate',
        summary: 'Check if a date is a holiday, weekend, or business day',
        parameters: [
          { name: 'date', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          { name: 'country', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'subdivision', in: 'query', required: false, schema: { type: 'string' } }
        ],
        responses: {
          '200': { description: 'Date check verdict and next business day' },
          '400': { description: 'Invalid query parameters' }
        }
      }
    },
    '/v1/business-days/between': {
      get: {
        operationId: 'getBusinessDaysBetween',
        summary: 'Calculate net business days, weekends, and excluded holidays between two dates',
        parameters: [
          { name: 'startDate', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          { name: 'endDate', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          { name: 'country', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'subdivision', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'inclusive', in: 'query', required: false, schema: { type: 'boolean' } }
        ],
        responses: {
          '200': { description: 'Business days calculation result' },
          '400': { description: 'Invalid query parameters' }
        }
      }
    },
    '/v1/business-days/add': {
      get: {
        operationId: 'addBusinessDays',
        summary: 'Add or subtract N business days from a start date',
        parameters: [
          { name: 'date', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          { name: 'days', in: 'query', required: true, schema: { type: 'integer' } },
          { name: 'country', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'subdivision', in: 'query', required: false, schema: { type: 'string' } }
        ],
        responses: {
          '200': { description: 'Target SLA business date' },
          '400': { description: 'Invalid query parameters' }
        }
      }
    },
    '/v1/school-holidays': {
      get: {
        operationId: 'getSchoolHolidays',
        summary: 'Retrieve school holiday windows (offline seed with optional live ferien-api.de / openholidaysapi.org refresh)',
        parameters: [
          { name: 'country', in: 'query', required: false, schema: { type: 'string', default: 'DE' } },
          { name: 'subdivision', in: 'query', required: false, schema: { type: 'string', description: 'Without it the windows of all regions are returned' } },
          { name: 'year', in: 'query', required: false, schema: { type: 'integer', minimum: 1900, maximum: 2199, description: 'Calendar year, defaults to the current year' } },
          { name: 'live', in: 'query', required: false, schema: { type: 'boolean', default: false } }
        ],
        responses: {
          '200': { description: 'School holiday windows' },
          '400': { description: 'Invalid query parameters' }
        }
      }
    },
    '/v1/matrix': {
      get: {
        operationId: 'getSubdivisionMatrix',
        summary: 'Compare statutory holiday applicability across all subdivisions of a country',
        parameters: [
          { name: 'country', in: 'query', required: false, schema: { type: 'string', default: 'DE' } },
          { name: 'year', in: 'query', required: false, schema: { type: 'integer', minimum: 1900, maximum: 2199, description: 'Calendar year, defaults to the current year' } }
        ],
        responses: {
          '200': { description: 'Subdivision holiday comparison matrix' },
          '400': { description: 'Invalid country or year' }
        }
      }
    }
  }
};

function sendJson(req, res, statusCode, payload, rateInfo) {
  const body = JSON.stringify(payload);
  const etag = `"${crypto.createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': statusCode === 200 ? 'public, max-age=60' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match'
  };

  if (rateInfo) {
    headers['X-RateLimit-Limit'] = String(rateInfo.limit);
    headers['X-RateLimit-Remaining'] = String(rateInfo.remaining);
  }

  const ifNoneMatch = req.headers['if-none-match'];
  if (statusCode === 200 && ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}`)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  headers['Content-Length'] = Buffer.byteLength(body);
  res.writeHead(statusCode, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

/**
 * Create an HTTP server instance for `@shadojus/open-holidays-calendar`.
 * `trustProxy` expects exactly one proxy in front that appends the client address to X-Forwarded-For.
 * `maxLiveRequests` bounds live upstream refreshes per window; above it the offline seed is served.
 * @param {{ maxRequests?: number, windowMs?: number, trustProxy?: boolean, maxLiveRequests?: number, fetchImpl?: Function }} [options]
 * @returns {import('node:http').Server}
 */
export function createServer(options = {}) {
  const limiter = new RateLimiter({
    maxRequests: options.maxRequests ?? 120,
    windowMs: options.windowMs ?? 60_000
  });
  const liveLimiter = new RateLimiter({
    maxRequests: options.maxLiveRequests ?? 30,
    windowMs: options.windowMs ?? 60_000,
    maxKeys: 1
  });
  const trustProxy = options.trustProxy === true;

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, If-None-Match'
      });
      res.end();
      return;
    }

    const forwarded = trustProxy ? req.headers['x-forwarded-for'] : undefined;
    const clientIp =
      typeof forwarded === 'string' && forwarded.trim()
        ? forwarded.split(',').at(-1).trim()
        : req.socket?.remoteAddress || '127.0.0.1';

    const rateInfo = limiter.consume(clientIp);
    if (!rateInfo.allowed) {
      const body = JSON.stringify({
        error: 'Too Many Requests',
        message: `Rate limit exceeded for prefix ${rateInfo.key}`,
        retryAfterSeconds: rateInfo.retryAfterSec
      });
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Retry-After': String(rateInfo.retryAfterSec),
        'X-RateLimit-Limit': String(rateInfo.limit),
        'X-RateLimit-Remaining': '0'
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(body);
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(req, res, 405, { error: 'Method Not Allowed' }, rateInfo);
      return;
    }

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

      if (pathname === '/health') {
        sendJson(
          req,
          res,
          200,
          {
            status: 'ok',
            service: '@shadojus/open-holidays-calendar',
            version: VERSION,
            countriesSupported: Object.keys(COUNTRY_CATALOG).length
          },
          rateInfo
        );
        return;
      }

      if (pathname === '/openapi.json') {
        sendJson(req, res, 200, OPENAPI_SPEC, rateInfo);
        return;
      }

      if (pathname === '/v1/countries') {
        const countries = listCountries();
        sendJson(
          req,
          res,
          200,
          {
            count: countries.length,
            countries,
            sources: listSources()
          },
          rateInfo
        );
        return;
      }

      // Match /v1/holidays/:country/:year
      const holMatch = /^\/v1\/holidays\/([^/]+)\/(\d{4})$/.exec(pathname);
      if (holMatch) {
        const rawCountry = decodeURIComponent(holMatch[1]);
        const year = Number(holMatch[2]);
        const rawSub = url.searchParams.get('subdivision');
        const includeRegionalAll = url.searchParams.get('includeRegionalAll') === 'true';
        const { country, subdivision } = normalizeLocation(rawCountry, rawSub);
        const holidays = holidaysForYear(country, { year, subdivision, includeRegionalAll });
        sendJson(
          req,
          res,
          200,
          {
            country,
            subdivision,
            year,
            count: holidays.length,
            holidays
          },
          rateInfo
        );
        return;
      }

      if (pathname === '/v1/check') {
        const dateParam = url.searchParams.get('date');
        const countryParam = url.searchParams.get('country');
        const subParam = url.searchParams.get('subdivision');
        if (!dateParam || !countryParam) {
          sendJson(
            req,
            res,
            400,
            { error: 'Bad Request', message: 'Missing required query parameters: date, country' },
            rateInfo
          );
          return;
        }
        const { iso } = parseIsoDate(dateParam);
        const { country, subdivision } = normalizeLocation(countryParam, subParam);
        const holiday = isHoliday(iso, country, { subdivision });
        const biz = isBusinessDay(iso, country, { subdivision });
        const dow = dayOfWeek(iso);
        const isWknd = COUNTRY_CATALOG[country].weekend.includes(dow);
        const nextBiz = nextBusinessDay(iso, country, { subdivision });
        sendJson(
          req,
          res,
          200,
          {
            date: iso,
            country,
            subdivision,
            dayOfWeek: dow,
            isWeekend: isWknd,
            isHoliday: holiday !== null,
            isBusinessDay: biz,
            holiday,
            nextBusinessDay: nextBiz
          },
          rateInfo
        );
        return;
      }

      if (pathname === '/v1/business-days/between') {
        const startDate = url.searchParams.get('startDate');
        const endDate = url.searchParams.get('endDate');
        const countryParam = url.searchParams.get('country');
        const subParam = url.searchParams.get('subdivision');
        const inclusive = url.searchParams.get('inclusive') === 'true';
        if (!startDate || !endDate || !countryParam) {
          sendJson(
            req,
            res,
            400,
            {
              error: 'Bad Request',
              message: 'Missing required query parameters: startDate, endDate, country'
            },
            rateInfo
          );
          return;
        }
        const result = businessDaysBetween(startDate, endDate, countryParam, {
          subdivision: subParam,
          inclusive
        });
        sendJson(req, res, 200, result, rateInfo);
        return;
      }

      if (pathname === '/v1/business-days/add') {
        const dateParam = url.searchParams.get('date');
        const daysParam = url.searchParams.get('days');
        const countryParam = url.searchParams.get('country');
        const subParam = url.searchParams.get('subdivision');
        if (!dateParam || daysParam === null || !countryParam) {
          sendJson(
            req,
            res,
            400,
            {
              error: 'Bad Request',
              message: 'Missing required query parameters: date, days, country'
            },
            rateInfo
          );
          return;
        }
        const days = /^\s*[+-]?\d+\s*$/.test(daysParam) ? Number(daysParam) : NaN;
        if (!Number.isInteger(days)) {
          sendJson(
            req,
            res,
            400,
            { error: 'Bad Request', message: 'Query parameter "days" must be an integer' },
            rateInfo
          );
          return;
        }
        const { iso } = parseIsoDate(dateParam);
        const { country, subdivision } = normalizeLocation(countryParam, subParam);
        const resultDate = addBusinessDays(iso, days, country, { subdivision });
        sendJson(
          req,
          res,
          200,
          {
            startDate: iso,
            daysAdded: days,
            country,
            subdivision,
            resultDate
          },
          rateInfo
        );
        return;
      }

      if (pathname === '/v1/school-holidays') {
        const countryParam = url.searchParams.get('country') || 'DE';
        const subParam = url.searchParams.get('subdivision');
        const year = resolveYear(url.searchParams.get('year'));
        const liveParam = url.searchParams.get('live');
        const live =
          (liveParam === 'true' || liveParam === '1') && liveLimiter.consume('live').allowed;
        const result = await fetchSchoolHolidays({
          country: countryParam,
          subdivision: subParam,
          year,
          live,
          fetchImpl: options.fetchImpl
        });
        sendJson(
          req,
          res,
          200,
          {
            ...result,
            count: result.windows.length
          },
          rateInfo
        );
        return;
      }

      if (pathname === '/v1/matrix') {
        const countryParam = url.searchParams.get('country') || 'DE';
        const year = resolveYear(url.searchParams.get('year'));
        sendJson(req, res, 200, subdivisionMatrix(countryParam, year), rateInfo);
        return;
      }

      sendJson(req, res, 404, { error: 'Not Found', path: pathname }, rateInfo);
    } catch (err) {
      sendJson(
        req,
        res,
        400,
        {
          error: 'Bad Request',
          message: err instanceof Error ? err.message : String(err)
        },
        rateInfo
      );
    }
  });

  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.maxHeadersCount = 80;

  return server;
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
  const port = Number(process.env.PORT ?? 3000);
  // Loopback by default; set HOST=0.0.0.0 only on purpose (e.g. inside a container).
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(port, host, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`@shadojus/open-holidays-calendar HTTP server listening on http://${host}:${boundPort}`);
  });
}
