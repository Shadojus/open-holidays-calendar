export interface HolidayRecord {
  date: string;
  name: string;
  localName: string;
  country: string;
  subdivision: string | null;
  subdivisions: string[] | null;
  nationwide: boolean;
  /** Regions in which a nationwide day does not apply. */
  exceptSubdivisions?: string[];
  type: 'public' | 'observance' | 'school';
  /** How the date was derived, e.g. `fixed`, `easter+39`, `hijri:10-1`, `dated`, `dated (estimated)`. */
  rule: string;
}

export interface CountryMetadata {
  code: string;
  name: string;
  nameDe?: string;
  localName: string;
  region: string;
  weekend: number[];
  nager?: boolean;
  openHolidays?: boolean;
  subdivisionCount: number;
  subdivisions: Record<string, string>;
}

export interface HolidayQueryOptions {
  year?: number;
  subdivision?: string | null;
  includeRegionalAll?: boolean;
}

export interface BusinessDayOptions {
  subdivision?: string | null;
  /** Weekday numbers 0 (Sunday) to 6 (Saturday); defaults to the weekend of the country. */
  weekend?: number[];
  includeToday?: boolean;
  inclusive?: boolean;
}

export interface BusinessDaysBetweenResult {
  startDate: string;
  endDate: string;
  country: string;
  subdivision: string | null;
  inclusive: boolean;
  direction: 1 | -1;
  businessDays: number;
  inclusiveBusinessDays: number;
  exclusiveBusinessDays: number;
  calendarDays: number;
  weekendDays: number;
  holidayDays: number;
  excludedHolidays: Array<{
    date: string;
    name: string;
    localName: string;
    rule: string;
  }>;
}

export interface SchoolHolidayWindow {
  country: string;
  /** Region code, or null for a live window that applies to the whole country. */
  subdivision: string | null;
  year: number;
  name: string;
  localName: string;
  startDate: string;
  endDate: string;
  nationwide?: boolean;
  source: string;
}

export interface SeedData {
  schemaVersion: string;
  generatedAt: string;
  countryCount: number;
  schoolHolidays: SchoolHolidayWindow[];
  [key: string]: unknown;
}

export const VERSION: string;
export const MIN_YEAR: number;
export const MAX_YEAR: number;
export const ALLOWED_LIVE_HOSTS: readonly string[];
export const COUNTRY_CATALOG: Record<string, Omit<CountryMetadata, 'subdivisionCount'>>;

/** Validated year (1900-2199); without a value the current UTC year. */
export function resolveYear(value?: number | string | null): number;
export function loadWorldCatalog(): Record<string, unknown>;
export function loadSeedData(): SeedData;
export function generateCountryHolidays(country: string, year: number): Array<Omit<HolidayRecord, 'subdivision'>>;
export function normalizeFerienApiPayload(payload: unknown[], country?: string, subdivision?: string | null, year?: number): SchoolHolidayWindow[];
export function normalizeOpenHolidaysPayload(payload: unknown[], country?: string, subdivision?: string | null, year?: number): SchoolHolidayWindow[];
export function fetchOpenHolidaysLive(options?: {
  type?: 'SchoolHolidays' | 'PublicHolidays';
  country?: string;
  subdivision?: string | null;
  year?: number;
  languageIsoCode?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<SchoolHolidayWindow[]>;
export function formatIsoDate(year: number, month: number, day: number): string;
export function parseIsoDate(input: string | Date): { year: number; month: number; day: number; iso: string };
export function addCalendarDays(isoDate: string, offsetDays: number): string;
export function dayOfWeek(isoDate: string): number;
export function gregorianEaster(year: number): string;
export function orthodoxEaster(year: number): string;
export function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): string;
export function weekdayBefore(year: number, month: number, day: number, targetWeekday: number): string;
export function weekdayOnOrAfter(year: number, month: number, day: number, targetWeekday: number): string;
export function japaneseVernalEquinox(year: number): string;
export function japaneseAutumnalEquinox(year: number): string;
export function hijriToGregorian(hYear: number, hMonth: number, hDay: number, useUmmAlQura?: boolean): string;
export function hijriDatesInYear(gregorianYear: number, hMonth: number, hDay: number, extraOffsetDays?: number): string[];
export function hebrewHolidaysForYear(gregorianYear: number): Record<string, string>;
export function lunarHolidayDate(gregorianYear: number, key: string, offsetDays?: number): string;
export function normalizeLocation(countryInput: string, subdivisionInput?: string | null): { country: string; subdivision: string | null };
export function assertAllowedUrl(inputUrl: string | URL): URL;
export function listCountries(): CountryMetadata[];
export function listSources(): Array<Record<string, unknown>>;
export function holidaysForYear(countryInput: string, options?: HolidayQueryOptions | number): HolidayRecord[];
export function fetchNagerHolidaysLive(options?: {
  country?: string;
  subdivision?: string | null;
  year?: number;
  includeRegionalAll?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{
  country: string;
  subdivision: string | null;
  year: number;
  mode: 'live' | 'seed';
  holidays: HolidayRecord[];
}>;
export function isHoliday(dateInput: string | Date, countryInput: string, options?: { subdivision?: string | null }): HolidayRecord | null;
export function isBusinessDay(dateInput: string | Date, countryInput: string, options?: BusinessDayOptions): boolean;
export function nextBusinessDay(dateInput: string | Date, countryInput: string, options?: BusinessDayOptions): string;
export function addBusinessDays(dateInput: string | Date, days: number, countryInput: string, options?: BusinessDayOptions): string;
export function businessDaysBetween(startDateInput: string | Date, endDateInput: string | Date, countryInput: string, options?: BusinessDayOptions): BusinessDaysBetweenResult;
export function subdivisionMatrix(countryInput?: string, year?: number): {
  country: string;
  year: number;
  subdivisions: Record<string, string>;
  totalsBySubdivision: Record<string, number>;
  holidays: Array<{
    date: string;
    name: string;
    localName: string;
    nationwide: boolean;
    rule: string;
    applicability: Record<string, boolean>;
  }>;
};
export function schoolHolidays(options?: { country?: string; subdivision?: string | null; year?: number }): SchoolHolidayWindow[];
export function fetchSchoolHolidays(options?: {
  country?: string;
  subdivision?: string | null;
  year?: number;
  live?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{
  country: string;
  subdivision: string | null;
  year: number;
  mode: 'live' | 'seed';
  windows: SchoolHolidayWindow[];
}>;
