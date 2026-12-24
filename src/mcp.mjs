#!/usr/bin/env node
/**
 * @shadojus/open-holidays-calendar — Model Context Protocol (MCP) Server
 * Protocol version: 2024-11-05 (JSON-RPC 2.0 over stdio)
 */

import fs from 'node:fs';
import readline from 'node:readline';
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
  subdivisionMatrix,
  gregorianEaster,
  orthodoxEaster,
  normalizeLocation,
  parseIsoDate,
  dayOfWeek,
  resolveYear,
  VERSION,
  COUNTRY_CATALOG
} from './index.mjs';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = [
  {
    name: 'list_countries',
    description:
      'List all 243 supported countries & territories and their 402 subdivision codes (including all 197 sovereign states, 16 German Bundesländer, 9 Austrian states, 26 Swiss cantons, UK nations, US states).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: 'holidays_for_year',
    description:
      'Get deterministic statutory public holidays for a country (and optional subdivision) in a given year.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'ISO 3166-1 alpha-2 country code (e.g. DE, AT, CH, US, GB, JP)' },
        year: { type: 'integer', minimum: 1900, maximum: 2199, description: 'Calendar year (1900-2199), defaults to the current year' },
        subdivision: { type: 'string', description: 'Optional ISO 3166-2 subdivision code (e.g. DE-BY, AT-9, CH-ZH, GB-SCT)' }
      },
      required: ['country'],
      additionalProperties: false
    }
  },
  {
    name: 'check_date',
    description:
      'Check if a calendar date is a statutory public holiday, weekend, or business day, and resolve the next business day.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'ISO date YYYY-MM-DD' },
        country: { type: 'string', description: 'ISO country code' },
        subdivision: { type: 'string', description: 'Optional subdivision code' }
      },
      required: ['date', 'country'],
      additionalProperties: false
    }
  },
  {
    name: 'business_days_between',
    description:
      'Calculate net working/business days, weekend days, and excluded public holidays between startDate and endDate.',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', description: 'Start date YYYY-MM-DD' },
        endDate: { type: 'string', description: 'End date YYYY-MM-DD' },
        country: { type: 'string', description: 'ISO country code' },
        subdivision: { type: 'string', description: 'Optional subdivision code' },
        inclusive: { type: 'boolean', description: 'Whether to include endDate in the range', default: false }
      },
      required: ['startDate', 'endDate', 'country'],
      additionalProperties: false
    }
  },
  {
    name: 'add_business_days',
    description:
      'Add or subtract N working/business days to/from a start date, skipping weekends and statutory public holidays.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Start date YYYY-MM-DD' },
        days: { type: 'integer', description: 'Number of business days to add (or negative to subtract)' },
        country: { type: 'string', description: 'ISO country code' },
        subdivision: { type: 'string', description: 'Optional subdivision code' }
      },
      required: ['date', 'days', 'country'],
      additionalProperties: false
    }
  },
  {
    name: 'school_holidays',
    description:
      'Get school holiday periods for a country/subdivision/year from the offline seed, or live from ferien-api.de / openholidaysapi.org when live is true. Without a subdivision the windows of all regions are returned; an empty list means no dates are known.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', default: 'DE' },
        subdivision: { type: 'string', description: 'Subdivision code e.g. DE-BY, DE-NW, DE-BE' },
        year: { type: 'integer', minimum: 1900, maximum: 2199, description: 'Calendar year (1900-2199), defaults to the current year' },
        live: { type: 'boolean', default: false }
      },
      additionalProperties: false
    }
  },
  {
    name: 'computus_easter',
    description:
      'Compute exact Meeus/Jones/Butcher Gregorian Easter Sunday and Julian/Orthodox Easter Sunday for a year.',
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer', description: 'Calendar year (1583-9999)' }
      },
      required: ['year'],
      additionalProperties: false
    }
  },
  {
    name: 'subdivision_matrix',
    description:
      'Compare statutory holiday applicability across all subdivisions of a country (e.g. all 16 German Bundesländer).',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', default: 'DE' },
        year: { type: 'integer', minimum: 1900, maximum: 2199, description: 'Calendar year (1900-2199), defaults to the current year' }
      },
      additionalProperties: false
    }
  }
];

/**
 * Handle a single JSON-RPC 2.0 MCP message and return response object (or null for notifications).
 * @param {object} msg
 * @returns {Promise<object | null>}
 */
export async function handleMcpRequest(msg) {
  if (!msg || typeof msg !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' }
    };
  }

  const { id, method, params = {} } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return null;
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: '@shadojus/open-holidays-calendar',
            version: VERSION
          }
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS
        }
      };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};
      let payload;

      switch (toolName) {
        case 'list_countries':
          payload = { countries: listCountries() };
          break;
        case 'holidays_for_year': {
          const year = resolveYear(args.year);
          const { country, subdivision } = normalizeLocation(args.country, args.subdivision || null);
          const holidays = holidaysForYear(country, { year, subdivision });
          payload = { country, subdivision, year, count: holidays.length, holidays };
          break;
        }
        case 'check_date': {
          const { iso } = parseIsoDate(args.date);
          const { country, subdivision } = normalizeLocation(args.country, args.subdivision || null);
          const holiday = isHoliday(iso, country, { subdivision });
          const biz = isBusinessDay(iso, country, { subdivision });
          const nextBiz = nextBusinessDay(iso, country, { subdivision });
          const dow = dayOfWeek(iso);
          payload = {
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
          break;
        }
        case 'business_days_between':
          payload = businessDaysBetween(args.startDate, args.endDate, args.country, {
            subdivision: args.subdivision || null,
            inclusive: Boolean(args.inclusive)
          });
          break;
        case 'add_business_days': {
          const { iso } = parseIsoDate(args.date);
          const { country, subdivision } = normalizeLocation(args.country, args.subdivision || null);
          const resultDate = addBusinessDays(iso, args.days, country, { subdivision });
          payload = {
            startDate: iso,
            daysAdded: Number(args.days),
            country,
            subdivision,
            resultDate
          };
          break;
        }
        case 'school_holidays':
          payload = await fetchSchoolHolidays({
            country: args.country || 'DE',
            subdivision: args.subdivision || null,
            year: resolveYear(args.year),
            live: Boolean(args.live)
          });
          break;
        case 'computus_easter': {
          const y = Number(args.year);
          payload = {
            year: y,
            gregorianEaster: gregorianEaster(y),
            orthodoxEaster: orthodoxEaster(y)
          };
          break;
        }
        case 'subdivision_matrix':
          payload = subdivisionMatrix(args.country || 'DE', resolveYear(args.year));
          break;
        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${toolName}` }
          };
      }

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2)
            }
          ]
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [
          {
            type: 'text',
            text: err instanceof Error ? err.message : String(err)
          }
        ]
      }
    };
  }
}

/**
 * Start reading JSON-RPC 2.0 lines from stdin and writing responses to stdout.
 */
export function startMcpStdio() {
  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' }
        }) + '\n'
      );
      return;
    }
    const response = await handleMcpRequest(parsed);
    if (response) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  });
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
  startMcpStdio();
}
