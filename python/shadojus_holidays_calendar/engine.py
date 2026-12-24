"""
shadojus_holidays_calendar.engine
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Pure-Python zero-dependency engine for Computus, statutory public holidays across
30+ countries, school breaks, and business-day / SLA calculations.
"""

from __future__ import annotations

import datetime
import gzip
import json
import math
import re
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Sequence, Union

DateInput = Union[str, datetime.date, datetime.datetime]

ALLOWED_LIVE_HOSTS: tuple[str, ...] = (
    "date.nager.at",
    "ferien-api.de",
    "openholidaysapi.org",
)

_WORLD_CATALOG_CACHE: dict[str, Any] | None = None


def load_world_catalog() -> dict[str, Any]:
    """Load and decompress bundled holidays-world.json.gz once in memory."""
    global _WORLD_CATALOG_CACHE
    if _WORLD_CATALOG_CACHE is not None:
        return _WORLD_CATALOG_CACHE
    pkg_dir = Path(__file__).resolve().parent
    candidates = [
        pkg_dir / "holidays-world.json.gz",
        pkg_dir.parent.parent / "data" / "holidays-world.json.gz",
        Path.cwd() / "data" / "holidays-world.json.gz",
    ]
    for p in candidates:
        if p.is_file():
            raw = gzip.decompress(p.read_bytes())
            _WORLD_CATALOG_CACHE = json.loads(raw.decode("utf-8"))
            return _WORLD_CATALOG_CACHE
    raise FileNotFoundError("Missing bundled holidays-world.json.gz catalog")

_BUNDLED_JSON: dict[str, Any] = {}


def _load_bundled_json(name: str) -> dict[str, Any]:
    """Load a bundled JSON file (same lookup as the world catalog) once in memory."""
    if name not in _BUNDLED_JSON:
        pkg_dir = Path(__file__).resolve().parent
        candidates = [pkg_dir / name, pkg_dir.parent.parent / "data" / name]
        path = next((p for p in candidates if p.is_file()), None)
        if path is None:
            raise FileNotFoundError(f"Missing bundled {name}")
        _BUNDLED_JSON[name] = json.loads(path.read_text(encoding="utf-8"))
    return _BUNDLED_JSON[name]


def _load_corrections() -> dict[str, Any]:
    return _load_bundled_json("holiday-corrections.json")


WEEKDAY_NAME_TO_INT: dict[str, int] = {
    "mon": 0, "monday": 0,
    "tue": 1, "tues": 1, "tuesday": 1,
    "wed": 2, "wednesday": 2,
    "thu": 3, "thur": 3, "thurs": 3, "thursday": 3,
    "fri": 4, "friday": 4,
    "sat": 5, "saturday": 5,
    "sun": 6, "sunday": 6,
}


MIN_YEAR = 1900
MAX_YEAR = 2199


def resolve_year(value: Any = None) -> int:
    """Validate a year for the holiday rules. Without a value the current UTC year is used."""
    if value is None or value == "":
        return min(MAX_YEAR, max(MIN_YEAR, datetime.datetime.now(datetime.timezone.utc).year))
    year = int(value) if isinstance(value, str) and re.fullmatch(r"\s*\d{1,4}\s*", value) else value
    if isinstance(year, bool) or not isinstance(year, int) or not MIN_YEAR <= year <= MAX_YEAR:
        raise ValueError(f"Year must be an integer between {MIN_YEAR} and {MAX_YEAR}, got {value}")
    return year


def _resolve_weekend(custom: Any, country_code: str) -> tuple[int, ...]:
    """A custom weekend: weekday numbers 0 (Monday) to 6 (Sunday), and at least one working day left."""
    if custom is None:
        return tuple(COUNTRY_CATALOG[country_code]["weekend"])
    days = tuple(custom)
    if not all(isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 6 for d in days) or len(set(days)) >= 7:
        raise ValueError("weekend must list weekday numbers 0 (Monday) to 6 (Sunday) and leave a working day")
    return days


def parse_date(value: DateInput) -> datetime.date:
    """Parse a date string (YYYY-MM-DD) or datetime.date instance into a datetime.date."""
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    if not isinstance(value, str):
        raise TypeError(f"Expected date string YYYY-MM-DD or datetime.date, got {type(value).__name__}")
    s = value.strip()
    match = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", s)
    if not match:
        raise ValueError(f"Invalid ISO date format '{value}'. Expected YYYY-MM-DD.")
    y, m, d = int(match.group(1)), int(match.group(2)), int(match.group(3))
    return datetime.date(y, m, d)


def to_iso_date(value: DateInput) -> str:
    """Return ISO-formatted date string YYYY-MM-DD."""
    return parse_date(value).isoformat()


def gregorian_easter(year: int) -> datetime.date:
    """
    Exact Meeus/Jones/Butcher Gregorian Easter Sunday calculation.
    Valid for all Gregorian calendar years (1583..9999).
    Returns datetime.date.
    """
    Y = int(year)
    if Y < 1583 or Y > 9999:
        raise ValueError(f"Gregorian Easter requires year in 1583..9999, got {year}")
    a = Y % 19
    b = Y // 100
    c = Y % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = ((h + l - 7 * m + 114) % 31) + 1
    return datetime.date(Y, month, day)


def orthodox_easter(year: int) -> datetime.date:
    """
    Exact Meeus Julian Easter Sunday converted to the Gregorian calendar (Orthodox Easter).
    Returns datetime.date.
    """
    Y = int(year)
    if Y < 1583 or Y > 9999:
        raise ValueError(f"Orthodox Easter requires year in 1583..9999, got {year}")
    a = Y % 4
    b = Y % 7
    c = Y % 19
    d = (19 * c + 15) % 30
    e = (2 * a + 4 * b - d + 34) % 7
    month = (d + e + 114) // 31
    day = ((d + e + 114) % 31) + 1
    # Secular difference between Julian and Gregorian calendars
    century_shift = (Y // 100) - (Y // 400) - 2
    julian_base = datetime.date(Y, month, day)
    return julian_base + datetime.timedelta(days=century_shift)


def _resolve_weekday(weekday: int | str) -> int:
    """Convert int or weekday string into 0..6 (where Monday=0, Sunday=6)."""
    if isinstance(weekday, int):
        return weekday % 7
    if isinstance(weekday, str):
        key = weekday.strip().lower()
        if key in WEEKDAY_NAME_TO_INT:
            return WEEKDAY_NAME_TO_INT[key]
    raise ValueError(f"Unknown weekday: {weekday}. Expected 0..6 (0=Monday) or name ('Mon', 'Thursday', ...).")


def nth_weekday(year: int, month: int, weekday: int | str, n: int) -> datetime.date:
    """
    Calculate the nth occurrence of a weekday in a given month.
    weekday: 0..6 (0=Monday, ..., 6=Sunday) or string ('Mon', 'Thu', ...).
    n: 1..5 for 1st..5th occurrence, or -1 for the last occurrence in the month.
    Returns datetime.date.
    """
    Y = int(year)
    M = int(month)
    W = _resolve_weekday(weekday)
    if n > 0:
        first_day = datetime.date(Y, M, 1)
        first_w = first_day.weekday()
        delta = (W - first_w + 7) % 7
        target_day = 1 + delta + (n - 1) * 7
        result = datetime.date(Y, M, target_day)
        if result.month != M:
            raise ValueError(f"No {n}th occurrence of weekday {W} in {Y:04d}-{M:02d}")
        return result
    elif n == -1:
        # Last occurrence: find last day of month
        if M == 12:
            next_first = datetime.date(Y + 1, 1, 1)
        else:
            next_first = datetime.date(Y, M + 1, 1)
        last_day = next_first - datetime.timedelta(days=1)
        delta = (last_day.weekday() - W + 7) % 7
        return last_day - datetime.timedelta(days=delta)
    else:
        raise ValueError(f"Unsupported n={n}. Use n in 1..5 or n=-1 for last occurrence.")


def weekday_before(year: int, month: int, day: int, target_weekday: int | str) -> datetime.date:
    """Find the date with target_weekday strictly before (year, month, day)."""
    ref = datetime.date(year, month, day)
    W = _resolve_weekday(target_weekday)
    delta = (ref.weekday() - W + 7) % 7
    if delta == 0:
        delta = 7
    return ref - datetime.timedelta(days=delta)


def weekday_on_or_after(year: int, month: int, day: int, target_weekday: int | str) -> datetime.date:
    """Find the date with target_weekday on or after (year, month, day)."""
    ref = datetime.date(year, month, day)
    W = _resolve_weekday(target_weekday)
    delta = (W - ref.weekday() + 7) % 7
    return ref + datetime.timedelta(days=delta)


def japanese_vernal_equinox(year: int) -> datetime.date:
    """Japanese Vernal Equinox Day (Shunbun no Hi) astronomical formula established by NAOJ."""
    Y = int(year)
    if Y <= 1979:
        d = int(20.8357 + 0.242194 * (Y - 1980) - ((Y - 1983) // 4))
    elif Y <= 2099:
        d = int(20.8431 + 0.242194 * (Y - 1980) - ((Y - 1980) // 4))
    else:
        d = int(21.851 + 0.242194 * (Y - 1980) - ((Y - 1980) // 4))
    return datetime.date(Y, 3, d)


def japanese_autumnal_equinox(year: int) -> datetime.date:
    """Japanese Autumnal Equinox Day (Shūbun no Hi) astronomical formula established by NAOJ."""
    Y = int(year)
    if Y <= 1979:
        d = int(23.2588 + 0.242194 * (Y - 1980) - ((Y - 1983) // 4))
    elif Y <= 2099:
        d = int(23.2488 + 0.242194 * (Y - 1980) - ((Y - 1980) // 4))
    else:
        d = int(24.2488 + 0.242194 * (Y - 1980) - ((Y - 1980) // 4))
    return datetime.date(Y, 9, d)


def _rata_die_to_date(rd: int) -> datetime.date:
    return datetime.date.fromordinal(int(rd))


def hijri_to_gregorian(h_year: int, h_month: int, h_day: int, use_umm_al_qura: bool = True) -> datetime.date:
    """
    Convert Islamic Hijri date (h_year, h_month 1..12, h_day 1..30) to Gregorian datetime.date.
    Uses Saudi Umm al-Qura astronomical offsets (1999..2101) with deterministic Kuwaiti/Tabular fallback across 1900..2199.
    """
    hy, hm, hd = int(h_year), int(h_month), int(h_day)
    tabular_rd = (
        hd
        + math.ceil(29.5 * (hm - 1))
        + (hy - 1) * 354
        + ((3 + 11 * hy) // 30)
        + 227014
    )
    shift = 0
    if use_umm_al_qura:
        uaq = load_world_catalog().get("ummAlQuraOffsets") or {}
        m_shift = (uaq.get(str(hy)) or {}).get(str(hm))
        if isinstance(m_shift, int):
            shift = m_shift
    return _rata_die_to_date(tabular_rd + shift)


def hijri_dates_in_year(gregorian_year: int, h_month: int, h_day: int, extra_offset_days: int = 0) -> list[datetime.date]:
    """Return all Gregorian dates within gregorian_year on which Hijri (h_month, h_day) falls."""
    Y = int(gregorian_year)
    approx_hy = round((Y - 622) * 33 / 32)
    matches: list[datetime.date] = []
    for hy in range(approx_hy - 2, approx_hy + 3):
        dt = hijri_to_gregorian(hy, h_month, h_day, True)
        if extra_offset_days:
            dt = dt + datetime.timedelta(days=int(extra_offset_days))
        if dt.year == Y:
            matches.append(dt)
    return matches


def _hebrew_elapsed_days(h_year: int) -> int:
    months_elapsed = (235 * h_year - 234) // 19
    parts_elapsed = 12084 + 13753 * months_elapsed
    day = 29 * months_elapsed + (parts_elapsed // 25920)
    if (3 * (day + 1)) % 7 < 3:
        day += 1
    return day


def _rosh_hashanah_rd(h_year: int) -> int:
    ny0 = _hebrew_elapsed_days(h_year - 1)
    ny1 = _hebrew_elapsed_days(h_year)
    ny2 = _hebrew_elapsed_days(h_year + 1)
    delay = 2 if (ny2 - ny1 == 356) else (1 if (ny1 - ny0 == 382) else 0)
    return -1373427 + ny1 + delay


def hebrew_holidays_for_year(gregorian_year: int) -> dict[str, datetime.date]:
    """Exact Gauss/Molad Hebrew statutory holidays for a Gregorian year (valid 1900..2199)."""
    Y = int(gregorian_year)
    rh_autumn = _rosh_hashanah_rd(Y + 3761)
    pesach1 = rh_autumn - 163
    pesach7 = pesach1 + 6
    yom_haatzmaut = pesach1 + 20
    iy5_dow = yom_haatzmaut % 7  # 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
    if iy5_dow == 5:
        yom_haatzmaut -= 1
    elif iy5_dow == 6:
        yom_haatzmaut -= 2
    elif iy5_dow == 1 and Y >= 2004:
        yom_haatzmaut += 1
    return {
        "pesach1": _rata_die_to_date(pesach1),
        "pesach7": _rata_die_to_date(pesach7),
        "yomHaAtzmaut": _rata_die_to_date(yom_haatzmaut),
        "shavuot": _rata_die_to_date(pesach1 + 50),
        "roshHashanah1": _rata_die_to_date(rh_autumn),
        "roshHashanah2": _rata_die_to_date(rh_autumn + 1),
        "yomKippur": _rata_die_to_date(rh_autumn + 9),
        "sukkot1": _rata_die_to_date(rh_autumn + 14),
        "simchatTorah": _rata_die_to_date(rh_autumn + 21),
    }


def _qingming_day(year: int) -> int:
    """Day in April of the Qingming solar term (China Standard Time, valid 1900..2199)."""
    yy = year % 100
    c = 5.59 if year < 2000 else 4.81 if year < 2100 else 5.6
    return math.floor(yy * 0.2422 + c) - math.floor((yy - 1 if year < 2000 else yy) / 4)


def lunar_holiday_date(gregorian_year: int, key: str, offset_days: int = 0, country: str = "") -> datetime.date:
    """Resolve verified lunisolar/astronomical holiday date for 1900..2199.

    `country` matters where the new moon falls on the day after China's (Korea).
    """
    Y = int(gregorian_year)
    eph = (load_world_catalog().get("ephemeris") or {}).get(str(Y)) or {}
    if key == "qingming" and eph:
        mmdd = f"04-{_qingming_day(Y):02d}"
    else:
        lunar = _load_corrections()["lunar"]
        mmdd = (
            lunar.get(country, {}).get(str(Y), {}).get(key)
            or lunar["*"].get(str(Y), {}).get(key)
            or eph.get(key)
        )
    if not mmdd:
        raise ValueError(f"Unsupported lunisolar ephemeris key '{key}' for year {Y}")
    m, d = int(mmdd[:2]), int(mmdd[3:5])
    base = datetime.date(Y, m, d)
    return base + datetime.timedelta(days=int(offset_days)) if offset_days else base


# ---------------------------------------------------------------------------
# Country Catalog (32 Countries)
# Note: weekend in Python is (5, 6) for Saturday/Sunday
# ---------------------------------------------------------------------------
COUNTRY_CATALOG: dict[str, dict[str, Any]] = {
    "DE": {
        "code": "DE",
        "name": "Germany",
        "localName": "Deutschland",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "DE-BW": "Baden-Württemberg",
            "DE-BY": "Bayern",
            "DE-BE": "Berlin",
            "DE-BB": "Brandenburg",
            "DE-HB": "Bremen",
            "DE-HH": "Hamburg",
            "DE-HE": "Hessen",
            "DE-MV": "Mecklenburg-Vorpommern",
            "DE-NI": "Niedersachsen",
            "DE-NW": "Nordrhein-Westfalen",
            "DE-RP": "Rheinland-Pfalz",
            "DE-SL": "Saarland",
            "DE-SN": "Sachsen",
            "DE-ST": "Sachsen-Anhalt",
            "DE-SH": "Schleswig-Holstein",
            "DE-TH": "Thüringen",
        },
    },
    "AT": {
        "code": "AT",
        "name": "Austria",
        "localName": "Österreich",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "AT-1": "Burgenland",
            "AT-2": "Kärnten",
            "AT-3": "Niederösterreich",
            "AT-4": "Oberösterreich",
            "AT-5": "Salzburg",
            "AT-6": "Steiermark",
            "AT-7": "Tirol",
            "AT-8": "Vorarlberg",
            "AT-9": "Wien",
        },
    },
    "CH": {
        "code": "CH",
        "name": "Switzerland",
        "localName": "Schweiz / Suisse / Svizzera",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "CH-ZH": "Zürich", "CH-BE": "Bern", "CH-LU": "Luzern", "CH-UR": "Uri",
            "CH-SZ": "Schwyz", "CH-OW": "Obwalden", "CH-NW": "Nidwalden", "CH-GL": "Glarus",
            "CH-ZG": "Zug", "CH-FR": "Fribourg", "CH-SO": "Solothurn", "CH-BS": "Basel-Stadt",
            "CH-BL": "Basel-Landschaft", "CH-SH": "Schaffhausen", "CH-AR": "Appenzell Ausserrhoden",
            "CH-AI": "Appenzell Innerrhoden", "CH-SG": "St. Gallen", "CH-GR": "Graubünden",
            "CH-AG": "Aargau", "CH-TG": "Thurgau", "CH-TI": "Ticino", "CH-VD": "Vaud",
            "CH-VS": "Valais", "CH-NE": "Neuchâtel", "CH-GE": "Genève", "CH-JU": "Jura",
        },
    },
    "FR": {
        "code": "FR",
        "name": "France",
        "localName": "France",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "FR-57": "Moselle (Alsace-Moselle)",
            "FR-67": "Bas-Rhin (Alsace-Moselle)",
            "FR-68": "Haut-Rhin (Alsace-Moselle)",
            "FR-IDF": "Île-de-France",
        },
    },
    "IT": {
        "code": "IT",
        "name": "Italy",
        "localName": "Italia",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "IT-RM": "Roma", "IT-MI": "Milano", "IT-TO": "Torino",
            "IT-NA": "Napoli", "IT-BZ": "Bolzano / Südtirol",
        },
    },
    "ES": {
        "code": "ES",
        "name": "Spain",
        "localName": "España",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "ES-MD": "Comunidad de Madrid",
            "ES-CT": "Catalunya",
            "ES-AN": "Andalucía",
            "ES-PV": "País Vasco",
            "ES-VC": "Comunitat Valenciana",
            "ES-GA": "Galicia",
        },
    },
    "NL": {
        "code": "NL",
        "name": "Netherlands",
        "localName": "Nederland",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "BE": {
        "code": "BE",
        "name": "Belgium",
        "localName": "België / Belgique",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "BE-VLG": "Vlaanderen",
            "BE-WAL": "Wallonie",
            "BE-BRU": "Brussels-Capital Region",
        },
    },
    "PL": {
        "code": "PL",
        "name": "Poland",
        "localName": "Polska",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "SE": {
        "code": "SE",
        "name": "Sweden",
        "localName": "Sverige",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "NO": {
        "code": "NO",
        "name": "Norway",
        "localName": "Norge",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "FI": {
        "code": "FI",
        "name": "Finland",
        "localName": "Suomi",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "DK": {
        "code": "DK",
        "name": "Denmark",
        "localName": "Danmark",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "GB": {
        "code": "GB",
        "name": "United Kingdom",
        "localName": "United Kingdom",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "GB-ENG": "England",
            "GB-WLS": "Wales",
            "GB-SCT": "Scotland",
            "GB-NIR": "Northern Ireland",
        },
    },
    "IE": {
        "code": "IE",
        "name": "Ireland",
        "localName": "Éire / Ireland",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "US": {
        "code": "US",
        "name": "United States",
        "localName": "United States",
        "region": "Americas",
        "weekend": (5, 6),
        "subdivisions": {
            "US-CA": "California", "US-NY": "New York", "US-TX": "Texas",
            "US-MA": "Massachusetts", "US-IL": "Illinois", "US-FL": "Florida",
            "US-DC": "District of Columbia",
        },
    },
    "CA": {
        "code": "CA",
        "name": "Canada",
        "localName": "Canada",
        "region": "Americas",
        "weekend": (5, 6),
        "subdivisions": {
            "CA-ON": "Ontario", "CA-QC": "Québec", "CA-BC": "British Columbia",
            "CA-AB": "Alberta", "CA-NS": "Nova Scotia",
        },
    },
    "AU": {
        "code": "AU",
        "name": "Australia",
        "localName": "Australia",
        "region": "Oceania",
        "weekend": (5, 6),
        "subdivisions": {
            "AU-NSW": "New South Wales", "AU-VIC": "Victoria", "AU-QLD": "Queensland",
            "AU-WA": "Western Australia", "AU-SA": "South Australia", "AU-TAS": "Tasmania",
            "AU-ACT": "Australian Capital Territory", "AU-NT": "Northern Territory",
        },
    },
    "NZ": {
        "code": "NZ",
        "name": "New Zealand",
        "localName": "Aotearoa / New Zealand",
        "region": "Oceania",
        "weekend": (5, 6),
        "subdivisions": {
            "NZ-AKL": "Auckland", "NZ-WGN": "Wellington", "NZ-CAN": "Canterbury",
        },
    },
    "JP": {
        "code": "JP",
        "name": "Japan",
        "localName": "日本",
        "region": "Asia",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "BR": {
        "code": "BR",
        "name": "Brazil",
        "localName": "Brasil",
        "region": "Americas",
        "weekend": (5, 6),
        "subdivisions": {
            "BR-SP": "São Paulo", "BR-RJ": "Rio de Janeiro",
        },
    },
    "MX": {
        "code": "MX",
        "name": "Mexico",
        "localName": "México",
        "region": "Americas",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "ZA": {
        "code": "ZA",
        "name": "South Africa",
        "localName": "South Africa",
        "region": "Africa",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "PT": {
        "code": "PT",
        "name": "Portugal",
        "localName": "Portugal",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {
            "PT-11": "Lisboa", "PT-13": "Porto",
        },
    },
    "CZ": {
        "code": "CZ",
        "name": "Czechia",
        "localName": "Česko",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "HU": {
        "code": "HU",
        "name": "Hungary",
        "localName": "Magyarország",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "RO": {
        "code": "RO",
        "name": "Romania",
        "localName": "România",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "GR": {
        "code": "GR",
        "name": "Greece",
        "localName": "Ελλάδα",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "BG": {
        "code": "BG",
        "name": "Bulgaria",
        "localName": "България",
        "region": "Europe",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "SG": {
        "code": "SG",
        "name": "Singapore",
        "localName": "Singapore",
        "region": "Asia",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "KR": {
        "code": "KR",
        "name": "South Korea",
        "localName": "대한민국",
        "region": "Asia",
        "weekend": (5, 6),
        "subdivisions": {},
    },
    "IN": {
        "code": "IN",
        "name": "India",
        "localName": "भारत / India",
        "region": "Asia",
        "weekend": (5, 6),
        "subdivisions": {
            "IN-MH": "Maharashtra", "IN-DL": "Delhi", "IN-KA": "Karnataka",
        },
    },
}


def _extend_country_catalog() -> None:
    world = load_world_catalog()
    w_countries = world.get("countries") or {}
    locked_subs = {"DE", "AT", "CH", "GB"}

    for cc, base in list(COUNTRY_CATALOG.items()):
        w_entry = w_countries.get(cc) or {}
        if cc not in locked_subs and w_entry.get("subdivisions"):
            merged = dict(base["subdivisions"])
            merged.update(w_entry["subdivisions"])
            base["subdivisions"] = merged
        base["nameDe"] = w_entry.get("nameDe") or base["name"]
        base["nager"] = bool(w_entry.get("nager"))
        base["openHolidays"] = bool(w_entry.get("openHolidays"))

    for cc in sorted(k for k in w_countries.keys() if k not in COUNTRY_CATALOG):
        w_entry = w_countries[cc]
        js_wknd = w_entry.get("weekend") or [0, 6]
        py_wknd = tuple(sorted(((int(d) + 6) % 7) for d in js_wknd))
        COUNTRY_CATALOG[cc] = {
            "code": cc,
            "name": w_entry["name"],
            "nameDe": w_entry.get("nameDe") or w_entry["name"],
            "localName": w_entry.get("localName") or w_entry["name"],
            "region": w_entry.get("region") or "World",
            "weekend": py_wknd,
            "nager": bool(w_entry.get("nager")),
            "openHolidays": bool(w_entry.get("openHolidays")),
            "subdivisions": dict(w_entry.get("subdivisions") or {}),
        }


_extend_country_catalog()


def normalize_location(country_input: str, subdivision_input: str | None = None) -> tuple[str, str | None]:
    """
    Normalize country code and optional subdivision code.
    Accepts e.g. 'DE', 'DE-BY' or 'GB-ENG' or ('DE', 'BY').
    """
    if not country_input or not isinstance(country_input, str):
        raise TypeError("Country code must be a non-empty string")
    raw = country_input.strip().upper()
    country = raw
    sub = subdivision_input.strip().upper() if subdivision_input else None

    if "-" in raw and raw not in COUNTRY_CATALOG:
        parts = raw.split("-", 1)
        country = parts[0]
        if not sub:
            sub = raw

    entry = COUNTRY_CATALOG.get(country)
    if not entry:
        supported = ", ".join(COUNTRY_CATALOG.keys())
        raise ValueError(f"Unsupported country code '{country_input}'. Supported: {supported}")

    if sub:
        if not sub.startswith(f"{country}-"):
            sub = f"{country}-{sub}"
        if entry["subdivisions"] and sub not in entry["subdivisions"]:
            supported_subs = ", ".join(entry["subdivisions"].keys())
            raise ValueError(f"Unsupported subdivision '{sub}' for {country}. Supported: {supported_subs}")

    return country, sub


def _make_holiday(
    date_str: str,
    name: str,
    local_name: str,
    country: str,
    subdivisions: list[str] | None = None,
    type_: str = "public",
    rule: str = "fixed",
) -> dict[str, Any]:
    return {
        "date": date_str,
        "name": name,
        "localName": local_name or name,
        "local_name": local_name or name,
        "country": country,
        "subdivision": None,
        "subdivisions": list(subdivisions) if subdivisions else None,
        "nationwide": not bool(subdivisions),
        "type": type_,
        "rule": rule,
    }


def _apply_next_weekday_substitute(holidays: list[dict[str, Any]], country: str) -> list[dict[str, Any]]:
    """Substitute Monday/Tuesday bank holiday rules when fixed holiday falls on Saturday or Sunday."""
    occupied = {h["date"] for h in holidays}
    additions = []
    for h in holidays:
        if not h.get("_shift_next_weekday"):
            continue
        del h["_shift_next_weekday"]
        d = parse_date(h["date"])
        w = d.weekday()  # 5=Sat, 6=Sun
        if w in (5, 6):
            candidate = d + datetime.timedelta(days=(2 if w == 5 else 1))
            while candidate.isoformat() in occupied or candidate.weekday() in (5, 6):
                candidate += datetime.timedelta(days=1)
            occupied.add(candidate.isoformat())
            additions.append(
                _make_holiday(
                    date_str=candidate.isoformat(),
                    name=f"{h['name']} (Observed)",
                    local_name=f"{h['localName']} (Observed)",
                    country=country,
                    subdivisions=h.get("subdivisions"),
                    type_=h.get("type", "public"),
                    rule=f"{h.get('rule', '')} (weekend substitute)",
                )
            )
    for h in holidays:
        h.pop("_shift_next_weekday", None)
    return holidays + additions


# Cache for generated raw holidays per country+year
_YEAR_HOLIDAY_CACHE: dict[str, list[dict[str, Any]]] = {}
MAX_YEAR_CACHE_ENTRIES = 1024


_FEAST_PATTERNS = {
    "10-01": re.compile(r"eid al[- ]fitr|id[- ]ul[- ]fitr|ramadan|ramazan|bayram \(fitr|korit", re.I),
    "12-10": re.compile(r"eid al[- ]adha|id[- ]ul[- ]|kurban|tabaski|sacrifice", re.I),
}


def _in_period(entry: dict[str, Any], Y: int) -> bool:
    return entry.get("from", Y) <= Y <= entry.get("to", Y)


def _dedup_and_sort(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for h in items:
        sub_key = ",".join(h["subdivisions"]) if h.get("subdivisions") else "*"
        k = f"{h['date']}|{h['name']}|{sub_key}"
        if k not in seen:
            seen.add(k)
            out.append(h)
    out.sort(key=lambda x: (x["date"], x["name"]))
    return out


def _apply_observed_rules(items: list[dict[str, Any]], spec: dict[str, Any], country: str) -> list[dict[str, Any]]:
    """Statutory weekend substitutes for rule sets that define them (CN, KR, TW)."""
    occupied = {h["date"] for h in items}
    seen: set[str] = set()
    out = list(items)
    for h in sorted(items, key=lambda x: x["date"]):
        d = parse_date(h["date"])
        w = d.weekday()  # 5=Sat, 6=Sun
        shared = bool(spec.get("overlap")) and h["date"] in seen
        seen.add(h["date"])
        if h["name"] in spec.get("exclude", []):
            continue
        on_weekend = w == 6 or (w == 5 and h["name"] not in spec.get("sundayOnly", []))
        if not on_weekend and not shared:
            continue
        back = (
            spec["mode"] == "nearest"
            and h["name"] not in spec.get("nextOnly", [])
            and (w not in (0, 3) if shared else w == 5)
        )
        step = datetime.timedelta(days=-1 if back else 1)
        d += step
        while d.isoformat() in occupied or d.weekday() in (5, 6):
            d += step
        occupied.add(d.isoformat())
        out.append(
            _make_holiday(
                d.isoformat(), f"{h['name']} (Observed)", f"{h['localName']} (Observed)", country,
                h.get("subdivisions"), rule=f"{h['rule']} (weekend substitute)",
            )
        )
    return out


def apply_holiday_corrections(country: str, Y: int, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Apply the documented corrections to a bundled or live holiday list of one country and year."""
    return _apply_dated_corrections(country, Y, _apply_rule_corrections(country, Y, items))


def _apply_dated_corrections(country: str, Y: int, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Dated corrections for a single year: days that no rule can derive, and regional days.

    A nationwide day that some regions do not observe keeps "nationwide" and gains "exceptSubdivisions".
    """
    table = _load_bundled_json("holiday-dates.json")["countries"].get(country, {}).get(str(Y))
    if not table:
        return items
    drop = table.get("drop", {})

    def dropped(h: dict[str, Any]) -> Any:
        return drop.get(h["date"][5:]) if h["date"][:4] == f"{Y:04d}" else None

    out = [h for h in items if dropped(h) != 0]
    for day, name, local_name, subs, *estimated in table.get("add", []):
        rule = "dated (estimated)" if estimated and estimated[0] else "dated"
        out.append(_make_holiday(f"{Y:04d}-{day}", name, local_name, country, subs or None, rule=rule))
    result = []
    for h in out:
        regions = dropped(h)
        if not isinstance(regions, list):
            result.append(h)
        elif h["nationwide"]:
            result.append({**h, "exceptSubdivisions": list(regions)})
        else:
            subs = [s for s in h["subdivisions"] if s not in regions]
            if subs:
                result.append({**h, "subdivisions": subs})
    return _dedup_and_sort(result)


def _applies_in_subdivision(h: dict[str, Any], subdivision: str) -> bool:
    if h["nationwide"]:
        return subdivision not in h.get("exceptSubdivisions", ())
    return subdivision in (h.get("subdivisions") or ())


def _select_for_region(
    items: list[dict[str, Any]], subdivision: str | None, include_regional_all: bool = False
) -> list[dict[str, Any]]:
    """Days that apply in a region; without a region the nationwide days, plus all regional ones on request."""
    if subdivision:
        return [h for h in items if _applies_in_subdivision(h, subdivision)]
    return [h for h in items if h["nationwide"] or include_regional_all]


def _apply_rule_corrections(country: str, Y: int, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    spec = _load_corrections()
    easter = gregorian_easter(Y)
    ortho_easter = orthodox_easter(Y)
    rep = spec["replace"].get(country)
    if rep and _in_period(rep, Y):
        base = _evaluate_catalog_rules(country, Y, rep["rules"], easter, ortho_easter)
        return _dedup_and_sort(_apply_observed_rules(base, rep["observed"], country))
    out = items
    for entry in spec["remove"].get(country, []):
        if _in_period(entry, Y) and not (entry.get("keepEvery") and Y % entry["keepEvery"] == 0):
            out = [h for h in out if h["name"] not in entry["names"]]
    for entry in spec["add"].get(country, []):
        if not _in_period(entry, Y):
            continue
        base = out

        def known(h: dict[str, Any]) -> bool:
            feast = re.match(r"hijri:(\d+-\d+)", h["rule"])
            pattern = _FEAST_PATTERNS.get(feast.group(1)) if feast else None
            day = parse_date(h["date"])
            return any(
                b["nationwide"]
                and (
                    b["date"] == h["date"]
                    or (
                        pattern is not None
                        and pattern.search(b["name"])
                        and b["rule"] != "gazetted"
                        and abs((parse_date(b["date"]) - day).days) <= 6
                    )
                )
                for b in base
            )

        extra = _evaluate_catalog_rules(country, Y, entry["rules"], easter, ortho_easter)
        out = out + [h for h in extra if not known(h)]
    return items if out is items else _dedup_and_sort(out)


def generate_country_holidays(country: str, year: int) -> list[dict[str, Any]]:
    """Statutory holidays of a country and year, including the documented corrections."""
    Y = resolve_year(year)
    items = apply_holiday_corrections(country, Y, _generate_base_holidays(country, Y))
    own = [h for h in items if h["date"][:4] == f"{Y:04d}"]
    # New Year's Day on a Saturday is observed on 31 December, which belongs to this year's list.
    if Y < 2199 and datetime.date(Y + 1, 1, 1).weekday() == 5:
        following = apply_holiday_corrections(country, Y + 1, _generate_base_holidays(country, Y + 1))
        own += [h for h in following if h["date"][:4] == f"{Y:04d}"]
        return _apply_dated_corrections(country, Y, _dedup_and_sort(own))
    return _dedup_and_sort(own)  # always date, then name: the same order as the Node.js engine


def _generate_base_holidays(country: str, year: int) -> list[dict[str, Any]]:
    """Deterministic statutory holiday rules generator for a country and year."""
    Y = resolve_year(year)

    easter = gregorian_easter(Y)
    ortho_easter = orthodox_easter(Y)
    h_list: list[dict[str, Any]] = []

    def fixed(m: int, d: int, name: str, local_name: str, subs: list[str] | None = None, rule: str | None = None, shift_sub: bool = False):
        item = _make_holiday(
            date_str=f"{Y:04d}-{m:02d}-{d:02d}",
            name=name,
            local_name=local_name,
            country=country,
            subdivisions=subs,
            rule=rule or f"fixed:{m:02d}-{d:02d}",
        )
        if shift_sub:
            item["_shift_next_weekday"] = True
        h_list.append(item)

    def easter_offset(offset: int, name: str, local_name: str, subs: list[str] | None = None, ortho: bool = False):
        base = ortho_easter if ortho else easter
        date_val = base + datetime.timedelta(days=offset)
        prefix = "orthodox_easter" if ortho else "easter"
        sign = f"+{offset}" if offset >= 0 else f"{offset}"
        rule_str = prefix if offset == 0 else f"{prefix}{sign}"
        h_list.append(
            _make_holiday(
                date_str=date_val.isoformat(),
                name=name,
                local_name=local_name,
                country=country,
                subdivisions=subs,
                rule=rule_str,
            )
        )

    def nth_dow(m: int, dow: int | str, n: int, name: str, local_name: str, subs: list[str] | None = None):
        date_val = nth_weekday(Y, m, dow, n)
        n_label = "last" if n == -1 else f"{n}th"
        dow_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        w_int = _resolve_weekday(dow)
        h_list.append(
            _make_holiday(
                date_str=date_val.isoformat(),
                name=name,
                local_name=local_name,
                country=country,
                subdivisions=subs,
                rule=f"nth_weekday:{m}:{n_label}_{dow_names[w_int]}",
            )
        )

    if country == "DE":
        # 9 Nationwide Public Holidays
        fixed(1, 1, "New Year's Day", "Neujahr")
        easter_offset(-2, "Good Friday", "Karfreitag")
        easter_offset(1, "Easter Monday", "Ostermontag")
        fixed(5, 1, "Labour Day", "Tag der Arbeit")
        easter_offset(39, "Ascension Day", "Christi Himmelfahrt")
        easter_offset(50, "Whit Monday", "Pfingstmontag")
        fixed(10, 3, "German Unity Day", "Tag der Deutschen Einheit")
        fixed(12, 25, "Christmas Day", "1. Weihnachtstag")
        fixed(12, 26, "Second Day of Christmas", "2. Weihnachtstag")

        # Regional holidays across all 16 Bundesländer
        fixed(1, 6, "Epiphany", "Heilige Drei Könige", ["DE-BW", "DE-BY", "DE-ST"])
        frauentag_states = ["DE-BE", "DE-MV"] if Y >= 2023 else (["DE-BE"] if Y >= 2019 else [])
        if frauentag_states:
            fixed(3, 8, "International Women's Day", "Internationaler Frauentag", frauentag_states)
        easter_offset(0, "Easter Sunday", "Ostersonntag", ["DE-BB"])
        easter_offset(49, "Whit Sunday", "Pfingstsonntag", ["DE-BB"])
        easter_offset(60, "Corpus Christi", "Fronleichnam", ["DE-BW", "DE-BY", "DE-HE", "DE-NW", "DE-RP", "DE-SL"])
        fixed(8, 15, "Assumption Day", "Mariä Himmelfahrt", ["DE-BY", "DE-SL"])
        if Y >= 2019:
            fixed(9, 20, "World Children's Day", "Weltkindertag", ["DE-TH"])
        if Y == 2017:
            fixed(10, 31, "Reformation Day", "Reformationstag", None)
        else:
            ref_states = (
                ["DE-BB", "DE-HB", "DE-HH", "DE-MV", "DE-NI", "DE-SN", "DE-ST", "DE-SH", "DE-TH"]
                if Y >= 2018
                else ["DE-BB", "DE-MV", "DE-SN", "DE-ST", "DE-TH"]
            )
            fixed(10, 31, "Reformation Day", "Reformationstag", ref_states)
        fixed(11, 1, "All Saints' Day", "Allerheiligen", ["DE-BW", "DE-BY", "DE-NW", "DE-RP", "DE-SL"])
        # Buß- und Bettag: Wednesday before Nov 23 (SN)
        buss_tag = weekday_before(Y, 11, 23, "Wed")
        h_list.append(
            _make_holiday(
                date_str=buss_tag.isoformat(),
                name="Repentance and Prayer Day",
                local_name="Buß- und Bettag",
                country="DE",
                subdivisions=["DE-SN"],
                rule="wednesday_before:11-23",
            )
        )

    elif country == "AT":
        # 13 Nationwide Austrian Public Holidays
        fixed(1, 1, "New Year's Day", "Neujahr")
        fixed(1, 6, "Epiphany", "Heilige Drei Könige")
        easter_offset(1, "Easter Monday", "Ostermontag")
        fixed(5, 1, "National Holiday / Labour Day", "Staatsfeiertag")
        easter_offset(39, "Ascension Day", "Christi Himmelfahrt")
        easter_offset(50, "Whit Monday", "Pfingstmontag")
        easter_offset(60, "Corpus Christi", "Fronleichnam")
        fixed(8, 15, "Assumption Day", "Mariä Himmelfahrt")
        fixed(10, 26, "Austrian National Day", "Nationalfeiertag")
        fixed(11, 1, "All Saints' Day", "Allerheiligen")
        fixed(12, 8, "Immaculate Conception", "Mariä Empfängnis")
        fixed(12, 25, "Christmas Day", "Christtag")
        fixed(12, 26, "St. Stephen's Day", "Stefanitag")

        # Austrian State Holidays (Landesfeiertage across AT-1..AT-9)
        fixed(3, 19, "St. Joseph's Day", "Josefstag", ["AT-2", "AT-6", "AT-7", "AT-8"])
        fixed(5, 4, "St. Florian's Day", "Florianitag", ["AT-4"])
        fixed(9, 24, "St. Rupert's Day", "Rupertitag", ["AT-5"])
        fixed(10, 10, "Carinthian Plebiscite Day", "Tag der Volksabstimmung", ["AT-2"])
        fixed(11, 11, "St. Martin's Day", "Martinstag", ["AT-1"])
        fixed(11, 15, "St. Leopold's Day", "Leopolditag", ["AT-3", "AT-9"])

    elif country == "CH":
        fixed(1, 1, "New Year's Day", "Neujahr")
        easter_offset(39, "Ascension Day", "Auffahrt")
        fixed(8, 1, "Swiss National Day", "Bundesfeiertag")
        fixed(12, 25, "Christmas Day", "Weihnachtstag")

        fixed(1, 2, "St. Berchtold's Day", "Berchtoldstag", [
            "CH-ZH", "CH-BE", "CH-LU", "CH-OW", "CH-GL", "CH-ZG", "CH-FR",
            "CH-SO", "CH-SH", "CH-AG", "CH-TG", "CH-VD", "CH-NE", "CH-JU"
        ])
        fixed(1, 6, "Epiphany", "Heilige Drei Könige", ["CH-UR", "CH-SZ", "CH-GR", "CH-TI"])
        fixed(3, 19, "St. Joseph's Day", "Josefstag", [
            "CH-LU", "CH-UR", "CH-SZ", "CH-NW", "CH-ZG", "CH-GR", "CH-TI", "CH-VS"
        ])
        easter_offset(-2, "Good Friday", "Karfreitag", [
            "CH-ZH", "CH-BE", "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-GL",
            "CH-ZG", "CH-FR", "CH-SO", "CH-BS", "CH-BL", "CH-SH", "CH-AR", "CH-AI",
            "CH-SG", "CH-GR", "CH-AG", "CH-TG", "CH-VD", "CH-NE", "CH-GE", "CH-JU"
        ])
        easter_offset(1, "Easter Monday", "Ostermontag", [
            "CH-ZH", "CH-BE", "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-GL",
            "CH-ZG", "CH-FR", "CH-BS", "CH-BL", "CH-SH", "CH-AR", "CH-AI", "CH-SG",
            "CH-GR", "CH-AG", "CH-TG", "CH-TI", "CH-VD", "CH-GE", "CH-JU"
        ])
        fixed(5, 1, "Labour Day", "Tag der Arbeit", [
            "CH-ZH", "CH-BS", "CH-BL", "CH-SH", "CH-AG", "CH-TG", "CH-TI", "CH-NE", "CH-JU"
        ])
        easter_offset(50, "Whit Monday", "Pfingstmontag", [
            "CH-ZH", "CH-BE", "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-GL",
            "CH-ZG", "CH-FR", "CH-BS", "CH-BL", "CH-SH", "CH-AR", "CH-AI", "CH-SG",
            "CH-GR", "CH-AG", "CH-TG", "CH-TI", "CH-VD", "CH-GE", "CH-JU"
        ])
        easter_offset(60, "Corpus Christi", "Fronleichnam", [
            "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-ZG", "CH-FR",
            "CH-SO", "CH-AI", "CH-AG", "CH-TI", "CH-VS", "CH-JU"
        ])
        fixed(8, 15, "Assumption Day", "Mariä Himmelfahrt", [
            "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-ZG", "CH-FR",
            "CH-SO", "CH-AI", "CH-AG", "CH-TI", "CH-VS", "CH-JU"
        ])
        # Jeûne genevois: Thursday after 1st Sunday of September (CH-GE)
        first_sun_sep = nth_weekday(Y, 9, "Sun", 1)
        h_list.append(
            _make_holiday(
                date_str=(first_sun_sep + datetime.timedelta(days=4)).isoformat(),
                name="Genevan Fast",
                local_name="Jeûne genevois",
                country="CH",
                subdivisions=["CH-GE"],
                rule="first_sunday_sep+4",
            )
        )
        # Lundi du Jeûne fédéral: Monday after 3rd Sunday of September (CH-VD)
        third_sun_sep = nth_weekday(Y, 9, "Sun", 3)
        h_list.append(
            _make_holiday(
                date_str=(third_sun_sep + datetime.timedelta(days=1)).isoformat(),
                name="Monday of the Federal Fast",
                local_name="Lundi du Jeûne fédéral",
                country="CH",
                subdivisions=["CH-VD"],
                rule="third_sunday_sep+1",
            )
        )
        fixed(11, 1, "All Saints' Day", "Allerheiligen", [
            "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-GL", "CH-ZG",
            "CH-FR", "CH-SO", "CH-AI", "CH-SG", "CH-AG", "CH-TI", "CH-VS", "CH-JU"
        ])
        fixed(12, 8, "Immaculate Conception", "Mariä Empfängnis", [
            "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-ZG", "CH-FR",
            "CH-AI", "CH-AG", "CH-TI", "CH-VS"
        ])
        fixed(12, 26, "St. Stephen's Day", "Stephanstag", [
            "CH-ZH", "CH-BE", "CH-LU", "CH-UR", "CH-SZ", "CH-OW", "CH-NW", "CH-GL",
            "CH-ZG", "CH-FR", "CH-SO", "CH-BS", "CH-BL", "CH-SH", "CH-AR", "CH-AI",
            "CH-SG", "CH-GR", "CH-AG", "CH-TG", "CH-TI", "CH-NE"
        ])
        fixed(12, 31, "Restoration of the Republic", "Restauration de la République", ["CH-GE"])

    elif country == "FR":
        fixed(1, 1, "New Year's Day", "Jour de l'An")
        easter_offset(-2, "Good Friday", "Vendredi Saint", ["FR-57", "FR-67", "FR-68"])
        easter_offset(1, "Easter Monday", "Lundi de Pâques")
        fixed(5, 1, "Labour Day", "Fête du Travail")
        fixed(5, 8, "Victory in Europe Day", "Victoire 1945")
        easter_offset(39, "Ascension Day", "Ascension")
        easter_offset(50, "Whit Monday", "Lundi de Pentecôte")
        fixed(7, 14, "Bastille Day", "Fête Nationale")
        fixed(8, 15, "Assumption Day", "Assomption")
        fixed(11, 1, "All Saints' Day", "Toussaint")
        fixed(11, 11, "Armistice Day", "Armistice 1918")
        fixed(12, 25, "Christmas Day", "Noël")
        fixed(12, 26, "St. Stephen's Day", "Saint-Étienne", ["FR-57", "FR-67", "FR-68"])

    elif country == "IT":
        fixed(1, 1, "New Year's Day", "Capodanno")
        fixed(1, 6, "Epiphany", "Epifania")
        easter_offset(1, "Easter Monday", "Lunedì dell'Angelo")
        fixed(4, 25, "Liberation Day", "Festa della Liberazione")
        fixed(5, 1, "Labour Day", "Festa dei Lavoratori")
        easter_offset(50, "Whit Monday", "Lunedì di Pentecoste", ["IT-BZ"])
        fixed(6, 2, "Republic Day", "Festa della Repubblica")
        fixed(6, 24, "St. John the Baptist", "San Giovanni Battista", ["IT-TO"])
        fixed(6, 29, "Sts. Peter and Paul", "Santi Pietro e Paolo", ["IT-RM"])
        fixed(8, 15, "Assumption Day", "Ferragosto")
        fixed(9, 19, "St. Januarius", "San Gennaro", ["IT-NA"])
        fixed(11, 1, "All Saints' Day", "Tutti i Santi")
        fixed(12, 7, "St. Ambrose", "Sant'Ambrogio", ["IT-MI"])
        fixed(12, 8, "Immaculate Conception", "Immacolata Concezione")
        fixed(12, 25, "Christmas Day", "Natale")
        fixed(12, 26, "St. Stephen's Day", "Santo Stefano")

    elif country == "ES":
        fixed(1, 1, "New Year's Day", "Año Nuevo")
        fixed(1, 6, "Epiphany", "Epifanía del Señor")
        fixed(2, 28, "Andalusia Day", "Día de Andalucía", ["ES-AN"])
        fixed(3, 19, "St. Joseph's Day", "San José", ["ES-VC", "ES-MC"])
        easter_offset(-3, "Maundy Thursday", "Jueves Santo", [
            "ES-MD", "ES-AN", "ES-PV", "ES-GA", "ES-AR", "ES-AS", "ES-CB", "ES-CL", "ES-CM", "ES-CN", "ES-EX", "ES-IB", "ES-MC", "ES-NC", "ES-RI",
        ])
        easter_offset(-2, "Good Friday", "Viernes Santo")
        easter_offset(1, "Easter Monday", "Lunes de Pascua", ["ES-CT", "ES-PV", "ES-VC", "ES-IB", "ES-NC", "ES-RI"])
        fixed(4, 23, "St. George / Castile and León Day", "San Jorge / Día de Aragón", ["ES-AR", "ES-CL"])
        fixed(5, 1, "Labour Day", "Fiesta del Trabajo")
        fixed(5, 2, "Community of Madrid Day", "Fiesta de la Comunidad de Madrid", ["ES-MD"])
        fixed(6, 24, "St. John's Day", "Sant Joan", ["ES-CT", "ES-VC", "ES-GA"])
        fixed(7, 25, "St. James / National Day of Galicia", "Santiago Apóstol", ["ES-GA", "ES-MD", "ES-PV", "ES-NC"])
        fixed(8, 15, "Assumption Day", "Asunción de la Virgen")
        fixed(9, 11, "National Day of Catalonia", "Diada Nacional de Catalunya", ["ES-CT"])
        fixed(10, 9, "Day of the Valencian Community", "Dia de la Comunitat Valenciana", ["ES-VC"])
        fixed(10, 12, "National Day of Spain", "Fiesta Nacional de España")
        fixed(11, 1, "All Saints' Day", "Todos los Santos")
        fixed(12, 6, "Spanish Constitution Day", "Día de la Constitución Española")
        fixed(12, 8, "Immaculate Conception", "Inmaculada Concepción")
        fixed(12, 25, "Christmas Day", "Natividad del Señor")
        fixed(12, 26, "St. Stephen's Day", "Sant Esteve", ["ES-CT", "ES-IB"])

    elif country == "NL":
        fixed(1, 1, "New Year's Day", "Nieuwjaarsdag")
        easter_offset(-2, "Good Friday", "Goede Vrijdag")
        easter_offset(0, "Easter Sunday", "Eerste Paasdag")
        easter_offset(1, "Easter Monday", "Tweede Paasdag")
        apr27_w = datetime.date(Y, 4, 27).weekday()  # 6=Sun
        kings_d = 26 if apr27_w == 6 else 27
        fixed(4, kings_d, "King's Day", "Koningsdag", rule="fixed:04-27 (Sun->04-26)")
        fixed(5, 5, "Liberation Day", "Bevrijdingsdag")
        easter_offset(39, "Ascension Day", "Hemelvaartsdag")
        easter_offset(49, "Whit Sunday", "Eerste Pinksterdag")
        easter_offset(50, "Whit Monday", "Tweede Pinksterdag")
        fixed(12, 25, "Christmas Day", "Eerste Kerstdag")
        fixed(12, 26, "Second Day of Christmas", "Tweede Kerstdag")

    elif country == "BE":
        fixed(1, 1, "New Year's Day", "Nieuwjaar / Nouvel An")
        easter_offset(1, "Easter Monday", "Paasmaandag / Lundi de Pâques")
        fixed(5, 1, "Labour Day", "Dag van de Arbeid / Fête du Travail")
        easter_offset(39, "Ascension Day", "O.L.H. Hemelvaart / Ascension")
        easter_offset(50, "Whit Monday", "Pinkstermaandag / Lundi de Pentecôte")
        fixed(7, 11, "Day of the Flemish Community", "Feestdag van de Vlaamse Gemeenschap", ["BE-VLG"])
        fixed(7, 21, "Belgian National Day", "Nationale feestdag / Fête nationale")
        fixed(8, 15, "Assumption Day", "O.L.V. Hemelvaart / Assomption")
        fixed(9, 27, "French Community Holiday", "Fête de la Communauté française", ["BE-WAL"])
        fixed(11, 1, "All Saints' Day", "Allerheiligen / Toussaint")
        fixed(11, 11, "Armistice Day", "Wapenstilstand / Armistice")
        fixed(12, 25, "Christmas Day", "Kerstmis / Noël")

    elif country == "PL":
        fixed(1, 1, "New Year's Day", "Nowy Rok")
        fixed(1, 6, "Epiphany", "Święto Trzech Króli")
        easter_offset(0, "Easter Sunday", "Pierwszy dzień Wielkiej Nocy")
        easter_offset(1, "Easter Monday", "Drugi dzień Wielkiej Nocy")
        fixed(5, 1, "Labour Day", "Święto Państwowe")
        fixed(5, 3, "Constitution Day", "Święto Narodowe Trzeciego Maja")
        easter_offset(49, "Pentecost Sunday", "Pierwszy dzień Zielonych Świątek")
        easter_offset(60, "Corpus Christi", "Dzień Bożego Ciała")
        fixed(8, 15, "Assumption of the Blessed Virgin Mary", "Wniebowzięcie Najświętszej Maryi Panny")
        fixed(11, 1, "All Saints' Day", "Wszystkich Świętych")
        fixed(11, 11, "National Independence Day", "Narodowe Święto Niepodległości")
        if Y >= 2025:
            fixed(12, 24, "Christmas Eve", "Wigilia Bożego Narodzenia")
        fixed(12, 25, "Christmas Day", "Pierwszy dzień Bożego Narodzenia")
        fixed(12, 26, "Second Day of Christmas", "Drugi dzień Bożego Narodzenia")

    elif country == "SE":
        fixed(1, 1, "New Year's Day", "Nyårsdagen")
        fixed(1, 6, "Epiphany", "Trettondedag jul")
        easter_offset(-2, "Good Friday", "Långfredagen")
        easter_offset(0, "Easter Sunday", "Påskdagen")
        easter_offset(1, "Easter Monday", "Annandag påsk")
        fixed(5, 1, "May Day", "Första maj")
        easter_offset(39, "Ascension Day", "Kristi himmelsfärdsdag")
        easter_offset(49, "Pentecost Sunday", "Pingstdagen")
        fixed(6, 6, "National Day of Sweden", "Sveriges nationaldag")
        # Midsummer Eve & Midsummer Day (Friday & Saturday in Jun 19..26)
        midsummer_day = weekday_on_or_after(Y, 6, 20, "Sat")
        h_list.append(
            _make_holiday(
                date_str=(midsummer_day - datetime.timedelta(days=1)).isoformat(),
                name="Midsummer Eve",
                local_name="Midsommarafton",
                country="SE",
                rule="friday_between:06-19..06-25",
            )
        )
        h_list.append(
            _make_holiday(
                date_str=midsummer_day.isoformat(),
                name="Midsummer Day",
                local_name="Midsommardagen",
                country="SE",
                rule="saturday_between:06-20..06-26",
            )
        )
        # All Saints' Day: Saturday between Oct 31 and Nov 6
        all_saints = weekday_on_or_after(Y, 10, 31, "Sat")
        h_list.append(
            _make_holiday(
                date_str=all_saints.isoformat(),
                name="All Saints' Day",
                local_name="Alla helgons dag",
                country="SE",
                rule="saturday_between:10-31..11-06",
            )
        )
        fixed(12, 24, "Christmas Eve", "Julafton")
        fixed(12, 25, "Christmas Day", "Juldagen")
        fixed(12, 26, "Second Day of Christmas", "Annandag jul")
        fixed(12, 31, "New Year's Eve", "Nyårsafton")

    elif country == "NO":
        fixed(1, 1, "New Year's Day", "Første nyttårsdag")
        easter_offset(-3, "Maundy Thursday", "Skjærtorsdag")
        easter_offset(-2, "Good Friday", "Langfredag")
        easter_offset(0, "Easter Sunday", "Første påskedag")
        easter_offset(1, "Easter Monday", "Andre påskedag")
        fixed(5, 1, "Labour Day", "Arbeidernes dag")
        fixed(5, 17, "Constitution Day", "Grunnlovsdagen")
        easter_offset(39, "Ascension Day", "Kristi himmelfartsdag")
        easter_offset(49, "Whit Sunday", "Første pinsedag")
        easter_offset(50, "Whit Monday", "Andre pinsedag")
        fixed(12, 25, "Christmas Day", "Første juledag")
        fixed(12, 26, "St. Stephen's Day", "Andre juledag")

    elif country == "FI":
        fixed(1, 1, "New Year's Day", "Uudenvuodenpäivä")
        fixed(1, 6, "Epiphany", "Loppiainen")
        easter_offset(-2, "Good Friday", "Pitkäperjantai")
        easter_offset(0, "Easter Sunday", "Pääsiäispäivä")
        easter_offset(1, "Easter Monday", "Toinen pääsiäispäivä")
        fixed(5, 1, "May Day", "Vappu")
        easter_offset(39, "Ascension Day", "Helatorstai")
        easter_offset(49, "Pentecost", "Helluntaipäivä")
        fi_midsummer = weekday_on_or_after(Y, 6, 20, "Sat")
        h_list.append(
            _make_holiday(
                date_str=(fi_midsummer - datetime.timedelta(days=1)).isoformat(),
                name="Midsummer Eve",
                local_name="Juhannusaatto",
                country="FI",
                rule="friday_between:06-19..06-25",
            )
        )
        h_list.append(
            _make_holiday(
                date_str=fi_midsummer.isoformat(),
                name="Midsummer Day",
                local_name="Juhannuspäivä",
                country="FI",
                rule="saturday_between:06-20..06-26",
            )
        )
        h_list.append(
            _make_holiday(
                date_str=weekday_on_or_after(Y, 10, 31, "Sat").isoformat(),
                name="All Saints' Day",
                local_name="Pyhäinpäivä",
                country="FI",
                rule="saturday_between:10-31..11-06",
            )
        )
        fixed(12, 6, "Independence Day", "Itsenäisyyspäivä")
        fixed(12, 24, "Christmas Eve", "Jouluaatto")
        fixed(12, 25, "Christmas Day", "Joulupäivä")
        fixed(12, 26, "St. Stephen's Day", "Tapaninpäivä")

    elif country == "DK":
        fixed(1, 1, "New Year's Day", "Nytårsdag")
        easter_offset(-3, "Maundy Thursday", "Skærtorsdag")
        easter_offset(-2, "Good Friday", "Langfredag")
        easter_offset(0, "Easter Sunday", "Påskedag")
        easter_offset(1, "Easter Monday", "2. påskedag")
        if Y <= 2023:
            easter_offset(26, "General Prayer Day", "Store bededag")
        easter_offset(39, "Ascension Day", "Kristi himmelfartsdag")
        easter_offset(49, "Whit Sunday", "Pinsedag")
        easter_offset(50, "Whit Monday", "2. pinsedag")
        fixed(6, 5, "Constitution Day", "Grundlovsdag")
        fixed(12, 25, "Christmas Day", "Juledag")
        fixed(12, 26, "Second Day of Christmas", "2. juledag")

    elif country == "GB":
        fixed(1, 1, "New Year's Day", "New Year's Day", shift_sub=True)
        fixed(1, 2, "2nd January", "2nd January", ["GB-SCT"], shift_sub=True)
        fixed(3, 17, "St. Patrick's Day", "St. Patrick's Day", ["GB-NIR"], shift_sub=True)
        easter_offset(-2, "Good Friday", "Good Friday")
        easter_offset(1, "Easter Monday", "Easter Monday", ["GB-ENG", "GB-WLS", "GB-NIR"])
        nth_dow(5, "Mon", 1, "Early May Bank Holiday", "Early May Bank Holiday")
        nth_dow(5, "Mon", -1, "Spring Bank Holiday", "Spring Bank Holiday")
        fixed(7, 12, "Battle of the Boyne (Orangemen’s Day)", "Battle of the Boyne", ["GB-NIR"], shift_sub=True)
        nth_dow(8, "Mon", 1, "Summer Bank Holiday (Scotland)", "Summer Bank Holiday", ["GB-SCT"])
        nth_dow(8, "Mon", -1, "Summer Bank Holiday", "Summer Bank Holiday", ["GB-ENG", "GB-WLS", "GB-NIR"])
        fixed(11, 30, "St. Andrew's Day", "St. Andrew's Day", ["GB-SCT"], shift_sub=True)
        fixed(12, 25, "Christmas Day", "Christmas Day", shift_sub=True)
        fixed(12, 26, "Boxing Day", "Boxing Day", shift_sub=True)
        return _apply_next_weekday_substitute(h_list, "GB")

    elif country == "IE":
        fixed(1, 1, "New Year's Day", "Lá Caille", shift_sub=True)
        if Y >= 2023:
            feb1_w = datetime.date(Y, 2, 1).weekday()  # 4=Fri
            if feb1_w == 4:
                fixed(2, 1, "St. Brigid's Day", "Lá Fhéile Bríde")
            else:
                nth_dow(2, "Mon", 1, "St. Brigid's Day", "Lá Fhéile Bríde")
        fixed(3, 17, "St. Patrick's Day", "Lá Fhéile Pádraig", shift_sub=True)
        easter_offset(1, "Easter Monday", "Luan Cásca")
        nth_dow(5, "Mon", 1, "May Bank Holiday", "Lá Bealtaine")
        nth_dow(6, "Mon", 1, "June Bank Holiday", "Lá Saoire i mí an Mheithimh")
        nth_dow(8, "Mon", 1, "August Bank Holiday", "Lá Saoire i mí Lúnasa")
        nth_dow(10, "Mon", -1, "October Bank Holiday", "Lá Saoire i mí Dheireadh Fómhair")
        fixed(12, 25, "Christmas Day", "Lá Nollag", shift_sub=True)
        fixed(12, 26, "St. Stephen's Day", "Lá Fhéile Stiofáin", shift_sub=True)
        return _apply_next_weekday_substitute(h_list, "IE")

    elif country == "US":
        def add_us_federal(m: int, d: int, name: str, subs: list[str] | None = None):
            iso = f"{Y:04d}-{m:02d}-{d:02d}"
            fixed(m, d, name, name, subs)
            dt = datetime.date(Y, m, d)
            w = dt.weekday()
            if w == 5:  # Saturday -> Friday observance
                h_list.append(
                    _make_holiday(
                        date_str=(dt - datetime.timedelta(days=1)).isoformat(),
                        name=f"{name} (Observed)",
                        local_name=f"{name} (Observed)",
                        country="US",
                        subdivisions=subs,
                        rule=f"observed_fri:{m:02d}-{d:02d}",
                    )
                )
            elif w == 6:  # Sunday -> Monday observance
                h_list.append(
                    _make_holiday(
                        date_str=(dt + datetime.timedelta(days=1)).isoformat(),
                        name=f"{name} (Observed)",
                        local_name=f"{name} (Observed)",
                        country="US",
                        subdivisions=subs,
                        rule=f"observed_mon:{m:02d}-{d:02d}",
                    )
                )

        add_us_federal(1, 1, "New Year's Day")
        nth_dow(1, "Mon", 3, "Martin Luther King Jr. Day", "Martin Luther King Jr. Day")
        nth_dow(2, "Mon", 3, "Washington's Birthday (Presidents' Day)", "Presidents' Day")
        fixed(3, 31, "Cesar Chavez Day", "Cesar Chavez Day", ["US-CA"])
        nth_dow(4, "Mon", 3, "Patriots' Day", "Patriots' Day", ["US-MA", "US-ME"])
        fixed(4, 16, "Emancipation Day", "Emancipation Day", ["US-DC"])
        nth_dow(5, "Mon", -1, "Memorial Day", "Memorial Day")
        if Y >= 2021:
            add_us_federal(6, 19, "Juneteenth National Independence Day")
        add_us_federal(7, 4, "Independence Day")
        nth_dow(9, "Mon", 1, "Labor Day", "Labor Day")
        nth_dow(10, "Mon", 2, "Columbus Day / Indigenous Peoples’ Day", "Columbus Day")
        add_us_federal(11, 11, "Veterans Day")
        thanksgiving = nth_weekday(Y, 11, "Thu", 4)
        h_list.append(
            _make_holiday(
                date_str=thanksgiving.isoformat(),
                name="Thanksgiving Day",
                local_name="Thanksgiving Day",
                country="US",
                rule="nth_weekday:11:4th_Thu",
            )
        )
        h_list.append(
            _make_holiday(
                date_str=(thanksgiving + datetime.timedelta(days=1)).isoformat(),
                name="Day after Thanksgiving",
                local_name="Day after Thanksgiving",
                country="US",
                subdivisions=["US-CA", "US-TX", "US-FL", "US-IL", "US-PA", "US-MI", "US-WA"],
                rule="nth_weekday:11:4th_Thu+1",
            )
        )
        add_us_federal(12, 25, "Christmas Day")

    elif country == "CA":
        fixed(1, 1, "New Year's Day", "New Year's Day / Jour de l'An", shift_sub=True)
        nth_dow(2, "Mon", 3, "Family Day / Louis Riel / Islander Day", "Family Day", ["CA-ON", "CA-BC", "CA-AB", "CA-NS", "CA-MB", "CA-NB", "CA-PE", "CA-SK"])
        easter_offset(-2, "Good Friday", "Good Friday / Vendredi saint")
        easter_offset(1, "Easter Monday", "Easter Monday / Lundi de Pâques", ["CA-QC"])
        victoria_day = weekday_before(Y, 5, 25, "Mon")
        h_list.append(
            _make_holiday(
                date_str=victoria_day.isoformat(),
                name="Victoria Day",
                local_name="Victoria Day / Journée nationale des patriotes",
                country="CA",
                rule="monday_before:05-25",
            )
        )
        fixed(6, 24, "Saint-Jean-Baptiste Day", "Fête nationale du Québec", ["CA-QC"], shift_sub=True)
        fixed(7, 1, "Canada Day", "Canada Day / Fête du Canada", shift_sub=True)
        fixed(6, 21, "National Indigenous Peoples Day", "National Indigenous Peoples Day", ["CA-NT", "CA-NU", "CA-YT"])
        nth_dow(8, "Mon", 1, "Civic Holiday", "Civic Holiday", ["CA-ON", "CA-BC", "CA-AB", "CA-NS", "CA-MB", "CA-NB", "CA-NT", "CA-NU", "CA-SK"])
        nth_dow(9, "Mon", 1, "Labour Day", "Labour Day / Fête du Travail")
        if Y >= 2021:
            fixed(9, 30, "National Day for Truth and Reconciliation", "Journée nationale de la vérité et de la réconciliation", shift_sub=True)
        nth_dow(10, "Mon", 2, "Thanksgiving Day", "Thanksgiving / Action de grâce")
        fixed(11, 11, "Remembrance Day", "Remembrance Day / Jour du Souvenir", ["CA-BC", "CA-AB", "CA-NS", "CA-NB", "CA-NL", "CA-NT", "CA-NU", "CA-PE", "CA-SK", "CA-YT"], shift_sub=True)
        fixed(12, 25, "Christmas Day", "Christmas Day / Noël", shift_sub=True)
        fixed(12, 26, "Boxing Day", "Boxing Day / Lendemain de Noël", ["CA-ON"], shift_sub=True)
        return _apply_next_weekday_substitute(h_list, "CA")

    elif country == "AU":
        fixed(1, 1, "New Year's Day", "New Year's Day", shift_sub=True)
        fixed(1, 26, "Australia Day", "Australia Day", shift_sub=True)
        nth_dow(3, "Mon", 1, "Labour Day (WA)", "Labour Day", ["AU-WA"])
        nth_dow(3, "Mon", 2, "Labour Day / Canberra Day", "Labour Day", ["AU-VIC", "AU-TAS", "AU-ACT", "AU-SA"])
        easter_offset(-2, "Good Friday", "Good Friday")
        easter_offset(-1, "Easter Saturday", "Easter Saturday", ["AU-NSW", "AU-VIC", "AU-QLD", "AU-SA", "AU-ACT", "AU-NT"])
        easter_offset(0, "Easter Sunday", "Easter Sunday", ["AU-NSW", "AU-VIC", "AU-QLD", "AU-ACT"])
        easter_offset(1, "Easter Monday", "Easter Monday")
        fixed(4, 25, "Anzac Day", "Anzac Day")
        nth_dow(5, "Mon", 1, "Labour Day (QLD/NT)", "Labour Day / May Day", ["AU-QLD", "AU-NT"])
        nth_dow(6, "Mon", 2, "King's Birthday", "King's Birthday", ["AU-NSW", "AU-VIC", "AU-SA", "AU-TAS", "AU-ACT", "AU-NT"])
        nth_dow(10, "Mon", 1, "Labour Day (NSW/ACT/SA)", "Labour Day", ["AU-NSW", "AU-ACT", "AU-SA", "AU-QLD"])
        nth_dow(11, "Tue", 1, "Melbourne Cup Day", "Melbourne Cup Day", ["AU-VIC"])
        fixed(12, 25, "Christmas Day", "Christmas Day", shift_sub=True)
        fixed(12, 26, "Boxing Day / Proclamation Day", "Boxing Day", shift_sub=True)
        return _apply_next_weekday_substitute(h_list, "AU")

    elif country == "NZ":
        fixed(1, 1, "New Year's Day", "New Year's Day", shift_sub=True)
        fixed(1, 2, "Day after New Year's Day", "Day after New Year's Day", shift_sub=True)
        fixed(2, 6, "Waitangi Day", "Waitangi Day", shift_sub=True)
        easter_offset(-2, "Good Friday", "Good Friday")
        easter_offset(1, "Easter Monday", "Easter Monday")
        fixed(4, 25, "Anzac Day", "Anzac Day", shift_sub=True)
        nth_dow(6, "Mon", 1, "King's Birthday", "King's Birthday")
        nth_dow(10, "Mon", 4, "Labour Day", "Labour Day")
        fixed(12, 25, "Christmas Day", "Christmas Day", shift_sub=True)
        fixed(12, 26, "Boxing Day", "Boxing Day", shift_sub=True)
        return _apply_next_weekday_substitute(h_list, "NZ")

    elif country == "JP":
        fixed(1, 1, "New Year's Day", "元日 (Ganjitsu)")
        nth_dow(1, "Mon", 2, "Coming of Age Day", "成人の日 (Seijin no Hi)")
        fixed(2, 11, "National Foundation Day", "建国記念の日 (Kenkoku Kinen no Hi)")
        if Y >= 2020:
            fixed(2, 23, "The Emperor's Birthday", "天皇誕生日 (Tennō Tanjōbi)")
        elif Y <= 2018:
            fixed(12, 23, "The Emperor's Birthday", "天皇誕生日 (Tennō Tanjōbi)")
        vernal = japanese_vernal_equinox(Y)
        h_list.append(
            _make_holiday(
                date_str=vernal.isoformat(),
                name="Vernal Equinox Day",
                local_name="春分の日 (Shunbun no Hi)",
                country="JP",
                rule="astronomical:vernal_equinox",
            )
        )
        fixed(4, 29, "Shōwa Day", "昭和の日 (Shōwa no Hi)")
        fixed(5, 3, "Constitution Memorial Day", "憲法記念日 (Kenpō Kinenbi)")
        fixed(5, 4, "Greenery Day", "みどりの日 (Midori no Hi)")
        fixed(5, 5, "Children's Day", "こどもの日 (Kodomo no Hi)")
        nth_dow(7, "Mon", 3, "Marine Day", "海の日 (Umi no Hi)")
        if Y >= 2016:
            fixed(8, 11, "Mountain Day", "山の日 (Yama no Hi)")
        keiro = nth_weekday(Y, 9, "Mon", 3)
        nth_dow(9, "Mon", 3, "Respect for the Aged Day", "敬老の日 (Keirō no Hi)")
        autumnal = japanese_autumnal_equinox(Y)
        # Kokumin no Kyūjitsu (Citizens' Holiday): if 1 day separates Keiro and Autumnal
        if (keiro + datetime.timedelta(days=2)) == autumnal:
            bridge = keiro + datetime.timedelta(days=1)
            h_list.append(
                _make_holiday(
                    date_str=bridge.isoformat(),
                    name="Citizens' Holiday",
                    local_name="国民の休日 (Kokumin no Kyūjitsu)",
                    country="JP",
                    rule="citizens_holiday_bridge",
                )
            )
        h_list.append(
            _make_holiday(
                date_str=autumnal.isoformat(),
                name="Autumnal Equinox Day",
                local_name="秋分の日 (Shūbun no Hi)",
                country="JP",
                rule="astronomical:autumnal_equinox",
            )
        )
        nth_dow(10, "Mon", 2, "Sports Day", "スポーツの日 (Supōtsu no Hi)")
        fixed(11, 3, "Culture Day", "文化の日 (Bunka no Hi)")
        fixed(11, 23, "Labor Thanksgiving Day", "勤労感謝の日 (Kinrō Kansha no Hi)")

        # Furikae Kyūjitsu: substitute holiday when a Japanese national holiday falls on Sunday
        occupied = {h["date"] for h in h_list}
        substitutes = []
        for h in list(h_list):
            if parse_date(h["date"]).weekday() == 6:  # Sunday
                sub_date = parse_date(h["date"]) + datetime.timedelta(days=1)
                while sub_date.isoformat() in occupied:
                    sub_date += datetime.timedelta(days=1)
                occupied.add(sub_date.isoformat())
                substitutes.append(
                    _make_holiday(
                        date_str=sub_date.isoformat(),
                        name=f"{h['name']} (Substitute Holiday)",
                        local_name="振替休日 (Furikae Kyūjitsu)",
                        country="JP",
                        rule=f"{h['rule']} (furikae_kyujitsu)",
                    )
                )
        h_list.extend(substitutes)

    elif country == "BR":
        fixed(1, 1, "New Year's Day", "Confraternização Universal")
        easter_offset(-48, "Carnival Monday", "Segunda-feira de Carnaval")
        easter_offset(-47, "Carnival Tuesday", "Terça-feira de Carnaval")
        easter_offset(-2, "Good Friday", "Sexta-feira da Paixão")
        fixed(4, 21, "Tiradentes Day", "Tiradentes")
        fixed(5, 1, "Labour Day", "Dia do Trabalhador")
        easter_offset(60, "Corpus Christi", "Corpus Christi")
        fixed(7, 9, "Constitutionalist Revolution Day", "Revolução Constitucionalista", ["BR-SP"])
        fixed(9, 7, "Independence Day", "Independência do Brasil")
        fixed(10, 12, "Our Lady of Aparecida", "Nossa Senhora Aparecida")
        fixed(11, 2, "All Souls' Day", "Finados")
        fixed(11, 15, "Republic Proclamation Day", "Proclamação da República")
        if Y >= 2024:
            fixed(11, 20, "Black Awareness Day", "Dia Nacional de Zumbi e da Consciência Negra")
        else:
            fixed(11, 20, "Black Awareness Day", "Dia da Consciência Negra", ["BR-SP", "BR-RJ"])
        fixed(12, 25, "Christmas Day", "Natal")

    elif country == "MX":
        fixed(1, 1, "New Year's Day", "Año Nuevo")
        nth_dow(2, "Mon", 1, "Constitution Day", "Día de la Constitución")
        nth_dow(3, "Mon", 3, "Benito Juárez's Birthday", "Natalicio de Benito Juárez")
        easter_offset(-3, "Maundy Thursday", "Jueves Santo")
        easter_offset(-2, "Good Friday", "Viernes Santo")
        fixed(5, 1, "Labour Day", "Día del Trabajo")
        fixed(9, 16, "Independence Day", "Día de la Independencia")
        if Y >= 2024 and (Y - 2024) % 6 == 0:
            fixed(10, 1, "Presidential Inauguration Day", "Transmisión del Poder Ejecutivo Federal")
        nth_dow(11, "Mon", 3, "Revolution Day", "Día de la Revolución")
        fixed(12, 25, "Christmas Day", "Navidad")

    elif country == "ZA":
        fixed(1, 1, "New Year's Day", "New Year's Day")
        fixed(3, 21, "Human Rights Day", "Human Rights Day")
        easter_offset(-2, "Good Friday", "Good Friday")
        easter_offset(1, "Family Day", "Family Day")
        fixed(4, 27, "Freedom Day", "Freedom Day")
        fixed(5, 1, "Workers' Day", "Workers' Day")
        fixed(6, 16, "Youth Day", "Youth Day")
        fixed(8, 9, "National Women's Day", "National Women's Day")
        fixed(9, 24, "Heritage Day", "Heritage Day")
        fixed(12, 16, "Day of Reconciliation", "Day of Reconciliation")
        fixed(12, 25, "Christmas Day", "Christmas Day")
        fixed(12, 26, "Day of Goodwill", "Day of Goodwill")
        # Sunday shift to Monday
        occupied = {h["date"] for h in h_list}
        za_subs = []
        for h in list(h_list):
            if parse_date(h["date"]).weekday() == 6:
                next_mon = parse_date(h["date"]) + datetime.timedelta(days=1)
                while next_mon.isoformat() in occupied:
                    next_mon += datetime.timedelta(days=1)
                occupied.add(next_mon.isoformat())
                za_subs.append(
                    _make_holiday(
                        date_str=next_mon.isoformat(),
                        name=f"{h['name']} (Observed)",
                        local_name=f"{h['localName']} (Observed)",
                        country="ZA",
                        rule=f"{h['rule']} (Sun->Mon)",
                    )
                )
        h_list.extend(za_subs)

    elif country == "PT":
        fixed(1, 1, "New Year's Day", "Ano Novo")
        easter_offset(-47, "Carnival", "Carnaval")
        easter_offset(-2, "Good Friday", "Sexta-feira Santa")
        easter_offset(0, "Easter Sunday", "Domingo de Páscoa")
        fixed(4, 25, "Freedom Day", "Dia da Liberdade")
        fixed(5, 1, "Labour Day", "Dia do Trabalhador")
        fixed(6, 10, "Portugal Day", "Dia de Portugal, de Camões e das Comunidades Portuguesas")
        fixed(6, 13, "St. Anthony's Day", "Dia de Santo António", ["PT-11", "PT-LI"])
        fixed(6, 24, "St. John's Day", "Dia de São João", ["PT-13", "PT-PO"])
        easter_offset(60, "Corpus Christi", "Corpo de Deus")
        fixed(8, 15, "Assumption Day", "Assunção de Nossa Senhora")
        fixed(10, 5, "Republic Day", "Implantação da República")
        fixed(11, 1, "All Saints' Day", "Dia de Todos os Santos")
        fixed(12, 1, "Restoration of Independence", "Restauração da Independência")
        fixed(12, 8, "Immaculate Conception", "Imaculada Conceição")
        fixed(12, 25, "Christmas Day", "Dia de Natal")

    elif country == "CZ":
        fixed(1, 1, "New Year's Day / Restoration Day", "Den obnovy samostatného českého státu")
        easter_offset(-2, "Good Friday", "Velký pátek")
        easter_offset(1, "Easter Monday", "Velikonoční pondělí")
        fixed(5, 1, "Labour Day", "Svátek práce")
        fixed(5, 8, "Victory in Europe Day", "Den vítězství")
        fixed(7, 5, "Sts. Cyril and Methodius Day", "Den slovanských věrozvěstů Cyrila a Metoděje")
        fixed(7, 6, "Jan Hus Day", "Den upálení mistra Jana Husa")
        fixed(9, 28, "Czech Statehood Day", "Den české státnosti")
        fixed(10, 28, "Independent Czechoslovak State Day", "Den vzniku samostatného československého státu")
        fixed(11, 17, "Struggle for Freedom and Democracy Day", "Den boje za svobodu a demokracii")
        fixed(12, 24, "Christmas Eve", "Štědrý den")
        fixed(12, 25, "Christmas Day", "1. svátek vánoční")
        fixed(12, 26, "St. Stephen's Day", "2. svátek vánoční")

    elif country == "HU":
        fixed(1, 1, "New Year's Day", "Újév")
        fixed(3, 15, "1848 Revolution Memorial Day", "Nemzeti ünnep")
        easter_offset(-2, "Good Friday", "Nagypéntek")
        easter_offset(0, "Easter Sunday", "Húsvétvasárnap")
        easter_offset(1, "Easter Monday", "Húsvéthétfő")
        fixed(5, 1, "Labour Day", "A munka ünnepe")
        easter_offset(49, "Pentecost Sunday", "Pünkösdvasárnap")
        easter_offset(50, "Pentecost Monday", "Pünkösdhétfő")
        fixed(8, 20, "St. Stephen's Day", "Az államalapítás ünnepe")
        fixed(10, 23, "1956 Revolution Memorial Day", "Nemzeti ünnep")
        fixed(11, 1, "All Saints' Day", "Mindenszentek")
        fixed(12, 25, "Christmas Day", "Karácsony")
        fixed(12, 26, "Second Day of Christmas", "Karácsony másnapja")

    elif country == "RO":
        fixed(1, 1, "New Year's Day", "Anul Nou")
        fixed(1, 2, "Day after New Year's Day", "A doua zi după Anul Nou")
        fixed(1, 6, "Epiphany", "Boboteaza")
        fixed(1, 7, "Synaxis of St. John the Baptist", "Sfântul Ioan Botezătorul")
        fixed(1, 24, "Day of the Unification of the Romanian Principalities", "Ziua Unirii Principatelor Române")
        easter_offset(-2, "Orthodox Good Friday", "Vinerea Mare", ortho=True)
        easter_offset(0, "Orthodox Easter Sunday", "Paștele Ortodox", ortho=True)
        easter_offset(1, "Orthodox Easter Monday", "A doua zi de Paște", ortho=True)
        fixed(5, 1, "Labour Day", "Ziua Muncii")
        fixed(6, 1, "Children's Day", "Ziua Copilului")
        easter_offset(49, "Orthodox Pentecost", "Rusaliile", ortho=True)
        easter_offset(50, "Orthodox Pentecost Monday", "A doua zi de Rusalii", ortho=True)
        fixed(8, 15, "Dormition of the Mother of God", "Adormirea Maicii Domnului")
        fixed(11, 30, "St. Andrew's Day", "Sfântul Apostol Andrei")
        fixed(12, 1, "Great Union Day", "Ziua Națională a României")
        fixed(12, 25, "Christmas Day", "Crăciunul")
        fixed(12, 26, "Second Day of Christmas", "A doua zi de Crăciun")

    elif country == "GR":
        fixed(1, 1, "New Year's Day", "Πρωτοχρονιά")
        fixed(1, 6, "Epiphany", "Θεοφάνεια")
        easter_offset(-48, "Clean Monday", "Καθαρά Δευτέρα", ortho=True)
        fixed(3, 25, "Greek Independence Day", "Ευαγγελισμός της Θεοτόκου / 25η Μαρτίου")
        easter_offset(-2, "Orthodox Good Friday", "Μεγάλη Παρασκευή", ortho=True)
        easter_offset(0, "Orthodox Easter Sunday", "Κυριακή του Πάσχα", ortho=True)
        easter_offset(1, "Orthodox Easter Monday", "Δευτέρα του Πάσχα", ortho=True)
        fixed(5, 1, "Labour Day", "Εργατική Πρωτομαγιά")
        easter_offset(50, "Orthodox Whit Monday", "Αγίου Πνεύματος", ortho=True)
        fixed(8, 15, "Dormition of the Mother of God", "Κοίμηση της Θεοτόκου")
        fixed(10, 28, "Ohi Day", "Επέτειος του Όχι")
        fixed(12, 25, "Christmas Day", "Χριστούγεννα")
        fixed(12, 26, "Glorifying Mother of God", "Σύναξη Υπεραγίας Θεοτόκου")

    elif country == "BG":
        fixed(1, 1, "New Year's Day", "Нова година")
        fixed(3, 3, "Liberation Day", "Ден на Освобождението на България")
        easter_offset(-2, "Orthodox Good Friday", "Велики петък", ortho=True)
        easter_offset(-1, "Orthodox Holy Saturday", "Велика събота", ortho=True)
        easter_offset(0, "Orthodox Easter Sunday", "Великден", ortho=True)
        easter_offset(1, "Orthodox Easter Monday", "Велики понеделник", ortho=True)
        fixed(5, 1, "Labour Day", "Ден на труда")
        fixed(5, 6, "St. George's Day", "Гергьовден")
        fixed(5, 24, "Bulgarian Education and Culture and Slavonic Literature Day", "Ден на българската просвета и култура")
        fixed(9, 6, "Unification Day", "Ден на Съединението")
        fixed(9, 22, "Independence Day", "Ден на Независимостта на България")
        fixed(12, 24, "Christmas Eve", "Бъдни вечер")
        fixed(12, 25, "Christmas Day", "Рождество Христово")
        fixed(12, 26, "Second Day of Christmas", "Втори ден на Коледа")

    elif country == "SG":
        fixed(1, 1, "New Year's Day", "New Year's Day")
        h_list.extend(_evaluate_catalog_rules("SG", Y, [
            ["L", "cny", 0, "Chinese New Year", "Chinese New Year", None],
            ["L", "cny", 1, "Chinese New Year (Day 2)", "Chinese New Year (Day 2)", None],
            ["H", 10, 1, 0, "Hari Raya Puasa (Eid al-Fitr)", "Hari Raya Puasa", None],
            ["L", "vesak", 0, "Vesak Day", "Vesak Day", None],
            ["H", 12, 10, 0, "Hari Raya Haji (Eid al-Adha)", "Hari Raya Haji", None],
            ["L", "diwali", 0, "Deepavali", "Deepavali", None],
        ], easter, ortho_easter))
        easter_offset(-2, "Good Friday", "Good Friday")
        fixed(5, 1, "Labour Day", "Labour Day")
        fixed(8, 9, "National Day", "National Day")
        fixed(12, 25, "Christmas Day", "Christmas Day")

    elif country == "KR":
        fixed(1, 1, "New Year's Day", "신정")
        h_list.extend(_evaluate_catalog_rules("KR", Y, [
            ["L", "cny", -1, "Lunar New Year's Eve (Seollal)", "설날 연휴", None],
            ["L", "cny", 0, "Lunar New Year (Seollal)", "설날", None],
            ["L", "cny", 1, "Lunar New Year Holiday", "설날 연휴", None],
            ["L", "l0408", 0, "Buddha's Birthday", "부처님 오신 날", None],
            ["L", "l0815", -1, "Chuseok Eve", "추석 연휴", None],
            ["L", "l0815", 0, "Chuseok (Korean Thanksgiving)", "추석", None],
            ["L", "l0815", 1, "Chuseok Holiday", "추석 연휴", None],
        ], easter, ortho_easter))
        fixed(3, 1, "Independence Movement Day", "삼일절")
        fixed(5, 5, "Children's Day", "어린이날")
        fixed(6, 6, "Memorial Day", "현충일")
        fixed(8, 15, "Liberation Day", "광복절")
        fixed(10, 3, "National Foundation Day", "개천절")
        fixed(10, 9, "Hangul Day", "한글날")
        fixed(12, 25, "Christmas Day", "기독탄신일")

    elif country == "IN":
        fixed(1, 14, "Makar Sankranti / Pongal", "पोंगल / मकर संक्रांति", ["IN-TN", "IN-GJ", "IN-KA", "IN-TG"])
        fixed(1, 26, "Republic Day", "गणतंत्र दिवस")
        h_list.extend(_evaluate_catalog_rules("IN", Y, [
            ["L", "shivaratri", 0, "Maha Shivaratri", "महाशिवरात्रि", ["IN-MH", "IN-UP", "IN-GJ", "IN-KA", "IN-KL", "IN-TG", "IN-HR"]],
            ["L", "holi", 0, "Holi", "होली", None],
            ["H", 10, 1, 0, "Id-ul-Fitr (Eid al-Fitr)", "ईद-उल-फ़ित्र", None],
            ["L", "vesak", 0, "Buddha Purnima", "बुद्ध पूर्णिमा", None],
            ["H", 12, 10, 0, "Id-ul-Zuha (Bakrid / Eid al-Adha)", "ईद-उल-ज़ुहा (बकरीद)", None],
            ["H", 1, 10, 0, "Muharram (Ashura)", "मुहर्रम", None],
            ["H", 3, 12, 0, "Milad-un-Nabi (Prophet's Birthday)", "मिलाद-उन-नबी", None],
            ["L", "dashain", 0, "Dussehra (Vijaya Dashami)", "दशहरा (विजयादशमी)", None],
            ["L", "diwali", 0, "Diwali (Deepavali)", "दीपावली", None],
            ["L", "gurpurab", 0, "Guru Nanak's Birthday (Gurpurab)", "गुरु नानक जयंती", None],
        ], easter, ortho_easter))
        easter_offset(-2, "Good Friday", "Good Friday")
        fixed(4, 14, "Ambedkar Jayanti / Tamil New Year / Vishu", "अम्बेडकर जयंती", ["IN-MH", "IN-TN", "IN-KL", "IN-UP", "IN-KA"])
        fixed(5, 1, "Maharashtra Day / May Day", "Maharashtra Din / May Day", ["IN-MH", "IN-KA", "IN-TN", "IN-WB", "IN-KL"])
        fixed(8, 15, "Independence Day", "स्वतंत्रता दिवस")
        fixed(10, 2, "Gandhi Jayanti", "गांधी जयंती")
        fixed(11, 1, "Karnataka Rajyotsava / Haryana Day", "ಕನ್ನಡ ರಾಜ್ಯೋತ್ಸವ", ["IN-KA", "IN-HR"])
        fixed(12, 25, "Christmas Day", "Christmas Day")

    else:
        world = load_world_catalog()
        c_spec = (world.get("countries") or {}).get(country)
        if not c_spec:
            raise ValueError(f"Unsupported country code '{country}'")
        yr_key = str(Y)
        years_map = c_spec.get("years") or {}
        if yr_key in years_map and isinstance(years_map[yr_key], list):
            for tup in years_map[yr_key]:
                dt_iso = tup[0]
                name = tup[1]
                local_name = tup[2] if len(tup) > 2 and tup[2] else name
                subs = tup[3] if len(tup) > 3 else None
                h_list.append(
                    _make_holiday(
                        date_str=dt_iso,
                        name=name,
                        local_name=local_name,
                        country=country,
                        subdivisions=subs,
                        rule="nager-verified",
                    )
                )
            supp = years_map.get("_supplementRules")
            if isinstance(supp, list):
                existing_dates = {h["date"] for h in h_list}
                for sh in _evaluate_catalog_rules(country, Y, supp, easter, ortho_easter):
                    if sh["date"] not in existing_dates:
                        h_list.append(sh)
        else:
            h_list.extend(_evaluate_catalog_rules(country, Y, c_spec.get("rules") or [], easter, ortho_easter))

    seen: set[str] = set()
    deduped: list[dict[str, Any]] = []
    for h in h_list:
        sub_key = ",".join(h["subdivisions"]) if h.get("subdivisions") else "*"
        k = f"{h['date']}|{h['name']}|{sub_key}"
        if k in seen:
            continue
        seen.add(k)
        deduped.append(h)
    deduped.sort(key=lambda x: (x["date"], x["name"]))
    return deduped


def _evaluate_catalog_rules(
    country: str,
    Y: int,
    rules: Sequence[Sequence[Any]],
    easter: datetime.date,
    ortho_easter: datetime.date,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    heb_cache: dict[str, datetime.date] | None = None
    js_dow_names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    for r in rules:
        kind = r[0]
        if kind == "F":
            _, m, d, name, local_name, subs = r[0], int(r[1]), int(r[2]), r[3], r[4], (r[5] if len(r) > 5 else None)
            try:
                dt = datetime.date(Y, m, d)
            except ValueError:
                continue
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"fixed:{m:02d}-{d:02d}"))
        elif kind == "FS":
            _, m, d, name, local_name, subs = r[0], int(r[1]), int(r[2]), r[3], r[4], (r[5] if len(r) > 5 else None)
            dt = datetime.date(Y, m, d)
            base_rule = f"fixed:{m:02d}-{d:02d}"
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=base_rule))
            if dt.weekday() == 6:  # Sunday -> Monday Observed
                obs = dt + datetime.timedelta(days=1)
                out.append(_make_holiday(obs.isoformat(), f"{name} (Observed)", f"{local_name or name} (Observed)", country, subs, rule=f"{base_rule} (Sun->Mon)"))
        elif kind == "FO":
            _, m, d, name, local_name, subs = r[0], int(r[1]), int(r[2]), r[3], r[4], (r[5] if len(r) > 5 else None)
            dt = datetime.date(Y, m, d)
            base_rule = f"fixed:{m:02d}-{d:02d}"
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=base_rule))
            if dt.weekday() == 5:  # Saturday -> Friday
                obs = dt - datetime.timedelta(days=1)
                out.append(_make_holiday(obs.isoformat(), f"{name} (Observed)", f"{local_name or name} (Observed)", country, subs, rule=f"observed_fri:{m:02d}-{d:02d}"))
            elif dt.weekday() == 6:  # Sunday -> Monday
                obs = dt + datetime.timedelta(days=1)
                out.append(_make_holiday(obs.isoformat(), f"{name} (Observed)", f"{local_name or name} (Observed)", country, subs, rule=f"observed_mon:{m:02d}-{d:02d}"))
        elif kind in ("E", "O"):
            _, offset, name, local_name, subs = r[0], int(r[1]), r[2], r[3], (r[4] if len(r) > 4 else None)
            base = ortho_easter if kind == "O" else easter
            prefix = "orthodox_easter" if kind == "O" else "easter"
            sign = f"+{offset}" if offset >= 0 else f"{offset}"
            dt = base + datetime.timedelta(days=offset)
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=prefix if offset == 0 else f"{prefix}{sign}"))
        elif kind == "N":
            _, m, js_w, n, name, local_name, subs = r[0], int(r[1]), int(r[2]), int(r[3]), r[4], r[5], (r[6] if len(r) > 6 else None)
            py_w = (js_w + 6) % 7
            dt = nth_weekday(Y, m, py_w, n)
            n_label = "last" if n == -1 else f"{n}th"
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"nth_weekday:{m}:{n_label}_{js_dow_names[js_w]}"))
        elif kind == "A":
            _, m, d, js_w, name, local_name, subs = r[0], int(r[1]), int(r[2]), int(r[3]), r[4], r[5], (r[6] if len(r) > 6 else None)
            py_w = (js_w + 6) % 7
            dt = weekday_on_or_after(Y, m, d, py_w)
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"{js_dow_names[js_w].lower()}_on_or_after:{m:02d}-{d:02d}"))
        elif kind == "H":
            _, hm, hd, offset, name, local_name, subs = r[0], int(r[1]), int(r[2]), int(r[3]), r[4], r[5], (r[6] if len(r) > 6 else None)
            for dt in hijri_dates_in_year(Y, hm, hd, offset):
                off_str = (f"+{offset}" if offset > 0 else f"{offset}") if offset else ""
                out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"hijri:{hm:02d}-{hd:02d}{off_str}"))
        elif kind == "L":
            _, key, offset, name, local_name, subs = r[0], str(r[1]), int(r[2]), r[3], r[4], (r[5] if len(r) > 5 else None)
            dt = lunar_holiday_date(Y, key, offset, country)
            off_str = (f"+{offset}" if offset > 0 else f"{offset}") if offset else ""
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"lunar:{key}{off_str}"))
        elif kind == "Q":
            _, name, local_name, subs = r[0], r[1], r[2], (r[3] if len(r) > 3 else None)
            dt = datetime.date(Y, 4, _qingming_day(Y))
            out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule="solar_term:qingming"))
        elif kind == "D":
            _, dates, name, local_name, subs = r[0], r[1], r[2], r[3], (r[4] if len(r) > 4 else None)
            for iso in dates:
                if int(iso[:4]) == Y:
                    out.append(_make_holiday(iso, name, local_name or name, country, subs, rule="gazetted"))
        elif kind == "HEB":
            _, key, name, local_name, subs = r[0], str(r[1]), r[2], r[3], (r[4] if len(r) > 4 else None)
            if heb_cache is None:
                heb_cache = hebrew_holidays_for_year(Y)
            dt = heb_cache.get(key)
            if dt is not None:
                out.append(_make_holiday(dt.isoformat(), name, local_name or name, country, subs, rule=f"hebrew:{key}"))
    return out


def list_countries() -> list[dict[str, Any]]:
    """Return catalog metadata for all supported countries and their subdivisions.

    `weekend` uses Python's weekday numbers (0 = Monday .. 6 = Sunday), like every weekend argument of this
    library. The JSON output of the CLI uses 0 = Sunday .. 6 = Saturday, as the Node.js surfaces do.
    """
    result = []
    for code, c in COUNTRY_CATALOG.items():
        result.append({
            "code": c["code"],
            "name": c["name"],
            "nameDe": c.get("nameDe") or c["name"],
            "localName": c["localName"],
            "region": c["region"],
            "weekend": tuple(c["weekend"]),
            "nager": bool(c.get("nager")),
            "openHolidays": bool(c.get("openHolidays")),
            "subdivisionCount": len(c["subdivisions"]),
            "subdivisions": dict(c["subdivisions"]),
        })
    return result


def holidays_for_year(
    country: str,
    year: int | None = None,
    subdivision: str | None = None,
    include_regional_all: bool = False,
) -> list[dict[str, Any]]:
    """
    Compute statutory public holidays for a country (and optional subdivision) in a given year.
    Without a year the current UTC year is used.
    Returns sorted list of dicts with:
      date, name, localName, country, subdivision, nationwide, type, rule
    """
    country_code, sub_code = normalize_location(country, subdivision)
    year = resolve_year(year)
    cache_key = f"{country_code}:{year}"
    if cache_key not in _YEAR_HOLIDAY_CACHE:
        if len(_YEAR_HOLIDAY_CACHE) >= MAX_YEAR_CACHE_ENTRIES:
            _YEAR_HOLIDAY_CACHE.pop(next(iter(_YEAR_HOLIDAY_CACHE)), None)
        _YEAR_HOLIDAY_CACHE[cache_key] = generate_country_holidays(country_code, year)
    raw = _YEAR_HOLIDAY_CACHE[cache_key]

    return [
        {
            "date": h["date"],
            "name": h["name"],
            "localName": h["localName"],
            "country": country_code,
            "subdivision": sub_code,
            "subdivisions": list(h["subdivisions"]) if h.get("subdivisions") else None,
            "nationwide": h["nationwide"],
            **({"exceptSubdivisions": list(h["exceptSubdivisions"])} if h.get("exceptSubdivisions") else {}),
            "type": h["type"],
            "rule": h["rule"],
        }
        for h in _select_for_region(raw, sub_code, include_regional_all)
    ]


def is_holiday(
    d: DateInput,
    country: str,
    subdivision: str | None = None,
) -> dict[str, Any] | None:
    """
    Check whether a given date is a statutory public holiday in country/subdivision.
    Returns the holiday dict if it is a holiday, or None otherwise.
    """
    dt = parse_date(d)
    country_code, sub_code = normalize_location(country, subdivision)
    hols = holidays_for_year(country_code, year=dt.year, subdivision=sub_code)
    iso = dt.isoformat()
    for h in hols:
        if h["date"] == iso:
            return h
    return None


def is_business_day(
    d: DateInput,
    country: str,
    subdivision: str | None = None,
    weekend: tuple[int, ...] | None = None,
) -> bool:
    """
    Determine if a given date is a business day (neither a weekend day nor a statutory holiday).
    weekend: tuple of weekday indices (0=Monday, ..., 5=Saturday, 6=Sunday). Defaults to country's statutory weekend.
    """
    dt = parse_date(d)
    country_code, sub_code = normalize_location(country, subdivision)
    wknd = _resolve_weekend(weekend, country_code)
    if dt.weekday() in wknd:
        return False
    return is_holiday(dt, country_code, subdivision=sub_code) is None


def next_business_day(
    d: DateInput,
    country: str,
    subdivision: str | None = None,
    weekend: tuple[int, ...] | None = None,
    include_today: bool = False,
) -> str:
    """
    Return the next business day strictly after d (or on/after if include_today=True).
    Returns ISO string YYYY-MM-DD.
    """
    dt = parse_date(d)
    country_code, sub_code = normalize_location(country, subdivision)
    cursor = dt if include_today else (dt + datetime.timedelta(days=1))
    for _ in range(366):
        if is_business_day(cursor, country_code, subdivision=sub_code, weekend=weekend):
            return cursor.isoformat()
        cursor += datetime.timedelta(days=1)
    raise RuntimeError(f"Unable to resolve next business day within 366 days from {dt}")


def add_business_days(
    d: DateInput,
    days: int,
    country: str,
    subdivision: str | None = None,
    weekend: tuple[int, ...] | None = None,
) -> str:
    """
    Add (or subtract) N business days to/from start date.
    - If days == 0: returns start date if it is a business day, or next business day.
    - If days > 0: advances N business days forward.
    - If days < 0: steps |N| business days backward.
    Returns ISO string YYYY-MM-DD.
    """
    dt = parse_date(d)
    if isinstance(days, bool) or not isinstance(days, int):
        raise TypeError(f"Expected integer business days offset, got {days}")
    offset = days
    country_code, sub_code = normalize_location(country, subdivision)

    if offset == 0:
        if is_business_day(dt, country_code, subdivision=sub_code, weekend=weekend):
            return dt.isoformat()
        return next_business_day(dt, country_code, subdivision=sub_code, weekend=weekend)

    step = 1 if offset > 0 else -1
    remaining = abs(offset)
    cursor = dt
    while remaining > 0:
        cursor += datetime.timedelta(days=step)
        if is_business_day(cursor, country_code, subdivision=sub_code, weekend=weekend):
            remaining -= 1
    return cursor.isoformat()


def business_days_between(
    start_date: DateInput,
    end_date: DateInput,
    country: str,
    subdivision: str | None = None,
    inclusive: bool = False,
    weekend: tuple[int, ...] | None = None,
) -> dict[str, Any]:
    """
    Count business days, weekend days, and statutory holidays between start_date and end_date.
    By default counts [start_date, end_date) when inclusive=False, or [start_date, end_date] when inclusive=True.
    Returns summary dict.
    """
    s_dt = parse_date(start_date)
    e_dt = parse_date(end_date)
    country_code, sub_code = normalize_location(country, subdivision)
    wknd = _resolve_weekend(weekend, country_code)

    if s_dt == e_dt and not inclusive:
        return {
            "start_date": s_dt.isoformat(),
            "startDate": s_dt.isoformat(),
            "end_date": e_dt.isoformat(),
            "endDate": e_dt.isoformat(),
            "country": country_code,
            "subdivision": sub_code,
            "inclusive": False,
            "direction": 1,
            "business_days": 0,
            "businessDays": 0,
            "inclusive_business_days": 1 if is_business_day(s_dt, country_code, sub_code, wknd) else 0,
            "inclusiveBusinessDays": 1 if is_business_day(s_dt, country_code, sub_code, wknd) else 0,
            "exclusive_business_days": 0,
            "exclusiveBusinessDays": 0,
            "calendar_days": 0,
            "calendarDays": 0,
            "weekend_days": 0,
            "weekendDays": 0,
            "holiday_days": 0,
            "holidayDays": 0,
            "excluded_holidays": [],
            "excludedHolidays": [],
        }

    forward = s_dt <= e_dt
    low_dt = s_dt if forward else e_dt
    high_dt = e_dt if forward else s_dt
    sign = 1 if forward else -1

    holiday_map: dict[str, dict[str, Any]] = {}
    for y in range(low_dt.year, high_dt.year + 1):
        for h in holidays_for_year(country_code, year=y, subdivision=sub_code):
            holiday_map[h["date"]] = h

    calendar_days = 0
    weekend_days = 0
    holiday_days = 0
    working_days = 0
    excluded_holidays: list[dict[str, Any]] = []

    cursor = low_dt
    limit_cond = (lambda c: c <= high_dt) if inclusive else (lambda c: c < high_dt)
    while limit_cond(cursor):
        calendar_days += 1
        iso = cursor.isoformat()
        is_wknd = cursor.weekday() in wknd
        hol = holiday_map.get(iso)
        if is_wknd:
            weekend_days += 1
        elif hol is not None:
            holiday_days += 1
            excluded_holidays.append({
                "date": hol["date"],
                "name": hol["name"],
                "localName": hol["localName"],
                "rule": hol["rule"],
            })
        else:
            working_days += 1
        cursor += datetime.timedelta(days=1)

    high_is_biz = is_business_day(high_dt, country_code, sub_code, wknd)
    if inclusive:
        inclusive_biz = working_days
        exclusive_biz = max(0, working_days - (1 if high_is_biz else 0))
    else:
        inclusive_biz = working_days + (1 if high_is_biz else 0)
        exclusive_biz = working_days

    return {
        "start_date": s_dt.isoformat(),
        "startDate": s_dt.isoformat(),
        "end_date": e_dt.isoformat(),
        "endDate": e_dt.isoformat(),
        "country": country_code,
        "subdivision": sub_code,
        "inclusive": inclusive,
        "direction": sign,
        "business_days": sign * working_days,
        "businessDays": sign * working_days,
        "inclusive_business_days": sign * inclusive_biz,
        "inclusiveBusinessDays": sign * inclusive_biz,
        "exclusive_business_days": sign * exclusive_biz,
        "exclusiveBusinessDays": sign * exclusive_biz,
        "calendar_days": sign * calendar_days,
        "calendarDays": sign * calendar_days,
        "weekend_days": weekend_days,
        "weekendDays": weekend_days,
        "holiday_days": holiday_days,
        "holidayDays": holiday_days,
        "excluded_holidays": excluded_holidays,
        "excludedHolidays": excluded_holidays,
    }


def subdivision_matrix(country: str = "DE", year: int | None = None) -> dict[str, Any]:
    """Compare statutory holidays across all subdivisions of a country (default: current UTC year)."""
    country_code, _ = normalize_location(country)
    Y = resolve_year(year)
    info = COUNTRY_CATALOG[country_code]
    sub_codes = list(info["subdivisions"].keys())
    all_holidays = generate_country_holidays(country_code, Y)

    rows = []
    for h in all_holidays:
        applicability = {}
        for sub in sub_codes:
            applicability[sub] = _applies_in_subdivision(h, sub)
        rows.append({
            "date": h["date"],
            "name": h["name"],
            "localName": h["localName"],
            "nationwide": h["nationwide"],
            "rule": h["rule"],
            "applicability": applicability,
        })

    totals_by_sub = {}
    for sub in sub_codes:
        totals_by_sub[sub] = sum(1 for r in rows if r["applicability"].get(sub))

    return {
        "country": country_code,
        "year": Y,
        "subdivisions": dict(info["subdivisions"]),
        "totalsBySubdivision": totals_by_sub,
        "holidays": rows,
    }


# ---------------------------------------------------------------------------
# School Holidays (Offline Seed + Deterministic Synthesis + Allowlisted Live)
# ---------------------------------------------------------------------------

def load_seed_json() -> dict[str, Any] | None:
    """Load bundled seed.json from package data first, falling back to repo data/seed.json."""
    pkg_dir = Path(__file__).resolve().parent
    candidates = [
        pkg_dir / "seed.json",
        pkg_dir.parent.parent / "data" / "seed.json",
        Path.cwd() / "data" / "seed.json",
    ]
    for p in candidates:
        if p.is_file():
            try:
                with p.open("r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
    return None


_load_bundled_seed = load_seed_json


_MAX_LIVE_TEXT_LENGTH = 200
_LIVE_REGION_CODE = re.compile(r"[A-Z0-9]{1,4}(-[A-Z0-9]{1,8}){0,3}")


def _live_text(value: Any, fallback: str) -> str:
    """Single short line without control, zero-width or text-direction characters."""
    if not isinstance(value, str):
        return fallback
    chars = []
    for ch in value:
        category = unicodedata.category(ch)
        if category in ("Cc", "Zl", "Zp"):
            chars.append(" ")
        elif category not in ("Cf", "Co", "Cs"):
            chars.append(ch)
    text = re.sub(r" {2,}", " ", "".join(chars)).strip()
    return text[:_MAX_LIVE_TEXT_LENGTH] or fallback


def _live_date(value: Any) -> str | None:
    """``YYYY-MM-DD`` prefix of a live date field, or None when it is not a real calendar date."""
    day = str(value or "")[:10]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        return None
    try:
        return datetime.date.fromisoformat(day).isoformat()
    except ValueError:
        return None


def _live_region_codes(values: Any) -> list[str]:
    if not isinstance(values, list):
        return []
    return [code for code in values if isinstance(code, str) and _LIVE_REGION_CODE.fullmatch(code)]


def _normalize_ferien_api_payload(
    payload: list[dict[str, Any]], country: str = "DE", subdivision: str | None = None, year: int | None = None
) -> list[dict[str, Any]]:
    results = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        start_raw = _live_date(item.get("start") or item.get("startDate"))
        end_raw = _live_date(item.get("end") or item.get("endDate"))
        if not start_raw or not end_raw:
            continue
        codes = _live_region_codes([f"DE-{str(item.get('stateCode') or '').upper()}"])
        sc = codes[0] if codes else subdivision
        raw_name = _live_text(item.get("name"), "Schulferien")
        pretty = raw_name[0].upper() + raw_name[1:]
        item_year = str(item.get("year") or "")
        results.append({
            "country": country,
            "subdivision": sc,
            "year": int(item_year) if re.fullmatch(r"[0-9]{1,4}", item_year) else year,
            "name": pretty,
            "localName": pretty.split()[0],
            "startDate": start_raw,
            "endDate": end_raw,
            "source": "ferien-api.de",
        })
    return results


def assert_allowed_url(url_str: str) -> urllib.parse.ParseResult:
    """Validate that a live URL uses HTTPS and targets an allowlisted host."""
    parsed = urllib.parse.urlparse(url_str)
    if parsed.scheme.lower() != "https":
        raise ValueError(f"Security policy violation: only HTTPS URLs are allowed (got {parsed.scheme})")
    if parsed.username or parsed.password or parsed.port:
        raise ValueError("Security policy violation: credentials and custom ports are not allowed in live URLs")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_LIVE_HOSTS:
        raise ValueError(
            f"Security policy violation: host '{host}' is not in ALLOWED_LIVE_HOSTS ({', '.join(ALLOWED_LIVE_HOSTS)})"
        )
    return parsed


MAX_LIVE_RESPONSE_BYTES = 2_000_000


class _AllowlistedRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Re-check every redirect hop against the live host allowlist."""

    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        assert_allowed_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _fetch_live_bytes(url: str, timeout_sec: float) -> bytes:
    """GET an allowlisted URL with checked redirects and a bounded response size."""
    assert_allowed_url(url)
    req = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "open-holidays-calendar/2.0.0"},
    )
    opener = urllib.request.build_opener(_AllowlistedRedirectHandler())
    with opener.open(req, timeout=timeout_sec) as resp:
        body = resp.read(MAX_LIVE_RESPONSE_BYTES + 1)
    if len(body) > MAX_LIVE_RESPONSE_BYTES:
        raise ValueError("Live response exceeds size limit")
    return body


def _normalize_openholidays_payload(
    payload: list[dict[str, Any]], country: str = "DE", subdivision: str | None = None, year: int | None = None
) -> list[dict[str, Any]]:
    world = load_world_catalog()
    mapped_sub = (world.get("ohSubAliasMap") or {}).get(subdivision, subdivision) if subdivision else None
    results = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        raw_subs = item.get("subdivisions")
        subs = _live_region_codes([s.get("code") for s in raw_subs if isinstance(s, dict)]) if isinstance(raw_subs, list) else []
        if subdivision and not item.get("nationwide") and subs and (subdivision not in subs and mapped_sub not in subs):
            continue
        start_raw = _live_date(item.get("startDate") or item.get("start"))
        end_raw = _live_date(item.get("endDate") or item.get("end") or start_raw)
        if not start_raw or not end_raw:
            continue
        names = item.get("name")
        if isinstance(names, list) and names:
            en_entry = next((n for n in names if isinstance(n, dict) and n.get("language") == "EN"), names[0])
            loc_entry = next((n for n in names if isinstance(n, dict) and n.get("language") == country), names[0])
            name_text = _live_text(en_entry.get("text"), "School Holiday") if isinstance(en_entry, dict) else "School Holiday"
            local_text = _live_text(loc_entry.get("text"), name_text) if isinstance(loc_entry, dict) else name_text
        else:
            name_text = _live_text(names, "School Holiday")
            local_text = name_text
        # Asked for one region: one record for it. Otherwise one record per region the window applies to.
        for region in ([subdivision] if subdivision else subs or [None]):
            results.append({
                "country": country,
                "subdivision": region,
                "year": int(start_raw[:4]),
                "name": name_text,
                "localName": local_text,
                "startDate": start_raw,
                "endDate": end_raw,
                "nationwide": bool(item.get("nationwide")),
                "source": "openholidaysapi.org",
            })
    return results


def fetch_openholidays_live(
    country: str = "DE",
    subdivision: str | None = None,
    year: int | None = None,
    endpoint: str = "SchoolHolidays",
    language_iso_code: str = "EN",
    timeout_sec: float = 15.0,
    fetch_fn: Callable[[str], bytes] | None = None,
) -> list[dict[str, Any]]:
    """Fetch live school or public holidays from allowlisted openholidaysapi.org."""
    ep = "PublicHolidays" if endpoint == "PublicHolidays" else "SchoolHolidays"
    country_code, sub_code = normalize_location(country, subdivision)
    Y = resolve_year(year)
    lang = language_iso_code.strip().upper() or "EN"
    world = load_world_catalog()
    valid_oh_subs = (world.get("ohValidSubs") or {}).get(country_code) or []
    mapped_sub = (world.get("ohSubAliasMap") or {}).get(sub_code, sub_code) if sub_code else None
    url = (
        f"https://openholidaysapi.org/{ep}?countryIsoCode={urllib.parse.quote(country_code)}"
        f"&validFrom={Y:04d}-01-01&validTo={Y:04d}-12-31&languageIsoCode={urllib.parse.quote(lang)}"
    )
    if mapped_sub and (not valid_oh_subs or mapped_sub in valid_oh_subs or sub_code in valid_oh_subs):
        if mapped_sub in valid_oh_subs:
            url += f"&subdivisionCode={urllib.parse.quote(mapped_sub)}"
        elif sub_code and not valid_oh_subs:
            pass
        elif sub_code:
            url += f"&subdivisionCode={urllib.parse.quote(sub_code)}"
    assert_allowed_url(url)
    if fetch_fn is not None:
        body = fetch_fn(url)
    else:
        body = _fetch_live_bytes(url, timeout_sec)
    data = json.loads(body.decode("utf-8"))
    if not isinstance(data, list):
        raise ValueError("Expected openholidaysapi.org response to be a JSON array")
    return _normalize_openholidays_payload(data, country_code, sub_code, Y)


def fetch_nager_holidays_live(
    country: str = "DE",
    subdivision: str | None = None,
    year: int | None = None,
    timeout_sec: float = 15.0,
    fetch_fn: Callable[[str], bytes] | None = None,
) -> list[dict[str, Any]]:
    """Fetch live public holidays from allowlisted date.nager.at with offline fallback."""
    country_code, sub_code = normalize_location(country, subdivision)
    Y = resolve_year(year)
    authoritative = {"DE", "AT", "CH", "GB", "US", "JP"}
    if COUNTRY_CATALOG[country_code].get("nager"):
        url = f"https://date.nager.at/api/v3/PublicHolidays/{Y}/{urllib.parse.quote(country_code)}"
        assert_allowed_url(url)
        try:
            if fetch_fn is not None:
                body = fetch_fn(url)
            else:
                body = _fetch_live_bytes(url, timeout_sec)
            data = json.loads(body.decode("utf-8"))
            if isinstance(data, list) and data:
                if country_code in authoritative:
                    return holidays_for_year(country_code, year=Y, subdivision=sub_code)
                out = []
                for item in data:
                    if not isinstance(item, dict):
                        continue
                    if isinstance(item.get("types"), list) and "Public" not in item["types"]:
                        continue  # bank-only, school-only or optional days are not days off
                    day = _live_date(item.get("date"))
                    if not day:
                        continue
                    counties = item.get("counties")
                    subs = _live_region_codes(counties) if isinstance(counties, list) and counties else None
                    nationwide = subs is None
                    out.append({
                        "date": day,
                        "name": _live_text(item.get("name") or item.get("localName"), "Public Holiday"),
                        "localName": _live_text(item.get("localName") or item.get("name"), "Public Holiday"),
                        "country": country_code,
                        "subdivision": sub_code,
                        "subdivisions": list(subs) if subs else None,
                        "nationwide": nationwide,
                        "type": "public",
                        "rule": "nager-live",
                    })
                if out:
                    fixed_list = _select_for_region(apply_holiday_corrections(country_code, Y, out), sub_code)
                    for h in fixed_list:
                        h["subdivision"] = sub_code
                    return fixed_list
        except Exception:
            pass
    return holidays_for_year(country_code, year=Y, subdivision=sub_code)


def school_holidays(
    country: str = "DE",
    subdivision: str | None = None,
    year: int | None = None,
    live: bool = False,
    timeout_sec: float = 15.0,
    fetch_fn: Callable[[str], bytes] | None = None,
) -> list[dict[str, Any]]:
    """
    Retrieve school holiday windows for a country/subdivision/year.
    Uses offline seed data by default and returns an empty list when no dates are known.
    Without a subdivision the windows of all regions are returned; without a year the current UTC year is used.
    When live=True, fetches from ferien-api.de (for a German state) and/or openholidaysapi.org (allowlisted HTTPS)
    with offline fallback.
    """
    country_code, sub_code = normalize_location(country, subdivision)
    Y = resolve_year(year)

    if live:
        if country_code == "DE" and sub_code:
            state_short = sub_code.replace("DE-", "")
            url = f"https://ferien-api.de/api/v1/holidays/{urllib.parse.quote(state_short)}/{Y}"
            assert_allowed_url(url)
            try:
                if fetch_fn is not None:
                    body = fetch_fn(url)
                else:
                    body = _fetch_live_bytes(url, timeout_sec)
                data = json.loads(body.decode("utf-8"))
                if isinstance(data, list) and data:
                    return _normalize_ferien_api_payload(data, country_code, sub_code, Y)
            except Exception:
                pass

        try:
            oh_windows = fetch_openholidays_live(
                country=country_code,
                subdivision=sub_code,
                year=Y,
                endpoint="SchoolHolidays",
                timeout_sec=timeout_sec,
                fetch_fn=fetch_fn,
            )
            if oh_windows:
                return oh_windows
        except Exception:
            pass

    seed = load_seed_json()
    if seed and "schoolHolidays" in seed:
        matches = [
            w for w in seed["schoolHolidays"]
            if w.get("country") == country_code
            and w.get("year") == Y
            and (not sub_code or w.get("subdivision") == sub_code)
        ]
        if matches:
            return matches

    # No known dates: an empty list is better than invented school breaks.
    return []
