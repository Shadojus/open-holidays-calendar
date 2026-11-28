"""
shadojus-holidays-calendar
~~~~~~~~~~~~~~~~~~~~~~~~~~
Pure-Python zero-dependency library for statutory public holidays, Computus,
school breaks, and business-day SLA calculations across 30+ countries.
"""

from .engine import (
    ALLOWED_LIVE_HOSTS,
    COUNTRY_CATALOG,
    add_business_days,
    assert_allowed_url,
    business_days_between,
    fetch_openholidays_live,
    generate_country_holidays,
    gregorian_easter,
    holidays_for_year,
    is_business_day,
    is_holiday,
    japanese_autumnal_equinox,
    japanese_vernal_equinox,
    list_countries,
    load_seed_json,
    next_business_day,
    normalize_location,
    nth_weekday,
    orthodox_easter,
    parse_date,
    school_holidays,
    subdivision_matrix,
    to_iso_date,
    weekday_before,
    weekday_on_or_after,
)

__version__ = "1.0.0"
__all__ = [
    "ALLOWED_LIVE_HOSTS",
    "COUNTRY_CATALOG",
    "add_business_days",
    "assert_allowed_url",
    "business_days_between",
    "fetch_openholidays_live",
    "generate_country_holidays",
    "gregorian_easter",
    "holidays_for_year",
    "is_business_day",
    "is_holiday",
    "japanese_autumnal_equinox",
    "japanese_vernal_equinox",
    "list_countries",
    "load_seed_json",
    "next_business_day",
    "normalize_location",
    "nth_weekday",
    "orthodox_easter",
    "parse_date",
    "school_holidays",
    "subdivision_matrix",
    "to_iso_date",
    "weekday_before",
    "weekday_on_or_after",
]
