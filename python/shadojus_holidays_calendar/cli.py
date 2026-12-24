"""
shadojus_holidays_calendar.cli
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Command-Line Interface (CLI) for shadojus-holidays-calendar.
Console script: open-holidays-calendar-py
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Sequence

from .engine import (
    COUNTRY_CATALOG,
    add_business_days,
    business_days_between,
    gregorian_easter,
    holidays_for_year,
    is_business_day,
    is_holiday,
    list_countries,
    next_business_day,
    normalize_location,
    orthodox_easter,
    parse_date,
    resolve_year,
    school_holidays,
    subdivision_matrix,
    to_iso_date,
)
from .version import __version__


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="open-holidays-calendar-py",
        description="Deterministic Worldwide Public Holidays, School Breaks & Business-Day Calculator",
    )
    parser.add_argument("-v", "--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON output")

    subparsers = parser.add_subparsers(dest="command", help="Available subcommands")

    # countries
    p_countries = subparsers.add_parser("countries", help="List all supported countries and subdivisions")
    p_countries.add_argument("--json", action="store_true", help="Emit JSON")

    # holidays
    p_hols = subparsers.add_parser("holidays", help="List statutory public holidays for a country/year")
    p_hols.add_argument("country", nargs="?", default="DE", help="ISO country code (e.g. DE, US, GB-ENG)")
    p_hols.add_argument("year", nargs="?", type=int, default=None, help="Target calendar year (default: current year)")
    p_hols.add_argument("-s", "--sub", "--subdivision", dest="subdivision", default=None, help="Subdivision code (e.g. DE-BY, AT-9)")
    p_hols.add_argument("--json", action="store_true", help="Emit JSON")

    # check
    p_check = subparsers.add_parser("check", help="Check whether a date is a holiday or business day")
    p_check.add_argument("date", help="ISO date string (YYYY-MM-DD)")
    p_check.add_argument("country", nargs="?", default="DE", help="ISO country code (default: DE)")
    p_check.add_argument("-s", "--sub", "--subdivision", dest="subdivision", default=None, help="Subdivision code (e.g. DE-BY)")
    p_check.add_argument("--json", action="store_true", help="Emit JSON")

    # between
    p_between = subparsers.add_parser("between", help="Calculate net business days between two dates")
    p_between.add_argument("start", help="Start date (YYYY-MM-DD)")
    p_between.add_argument("end", help="End date (YYYY-MM-DD)")
    p_between.add_argument("country", nargs="?", default="DE", help="ISO country code (default: DE)")
    p_between.add_argument("-s", "--sub", "--subdivision", dest="subdivision", default=None, help="Subdivision code (e.g. DE-BY)")
    p_between.add_argument("--inclusive", action="store_true", help="Include end date in calculation")
    p_between.add_argument("--json", action="store_true", help="Emit JSON")

    # add
    p_add = subparsers.add_parser("add", help="Add or subtract N business days from a start date")
    p_add.add_argument("date", help="Start date (YYYY-MM-DD)")
    p_add.add_argument("days", type=int, help="Number of business days to add (positive) or subtract (negative)")
    p_add.add_argument("country", nargs="?", default="DE", help="ISO country code (default: DE)")
    p_add.add_argument("-s", "--sub", "--subdivision", dest="subdivision", default=None, help="Subdivision code")
    p_add.add_argument("--json", action="store_true", help="Emit JSON")

    # school
    p_school = subparsers.add_parser("school", help="Get school holiday windows")
    p_school.add_argument("--country", "-c", default="DE", help="Country code (default: DE)")
    p_school.add_argument("--subdivision", "--sub", "-s", dest="subdivision", default=None, help="Subdivision code (e.g. DE-BY)")
    p_school.add_argument("--year", "-y", type=int, default=None, help="Target year (default: current year)")
    p_school.add_argument("--live", action="store_true", help="Allow live HTTPS fetch from ferien-api.de / openholidaysapi.org")
    p_school.add_argument("--json", action="store_true", help="Emit JSON")

    # easter
    p_easter = subparsers.add_parser("easter", help="Compute Gregorian & Orthodox Easter Sunday")
    p_easter.add_argument("year", nargs="?", type=int, default=None, help="Target year (default: current year)")
    p_easter.add_argument("--json", action="store_true", help="Emit JSON")

    # matrix
    p_matrix = subparsers.add_parser("matrix", help="Subdivision statutory holidays comparison matrix")
    p_matrix.add_argument("country", nargs="?", default="DE", help="Country code (default: DE)")
    p_matrix.add_argument("year", nargs="?", type=int, default=None, help="Target year (default: current year)")
    p_matrix.add_argument("--json", action="store_true", help="Emit JSON")

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if not args.command:
        parser.print_help()
        return 0

    use_json = getattr(args, "json", False)

    try:
        if hasattr(args, "year"):
            args.year = resolve_year(args.year)
        if args.command == "countries":
            countries = list_countries()
            if use_json:
                # JSON follows the shared contract of all surfaces: weekend as 0 = Sunday .. 6 = Saturday.
                shared = [{**c, "weekend": [(d + 1) % 7 for d in c["weekend"]]} for c in countries]
                print(json.dumps({"count": len(shared), "countries": shared}, indent=2, ensure_ascii=False))
            else:
                for c in countries:
                    print(f"{c['code']:<4} {c['name']:<24} ({c['subdivisionCount']} subdivisions)")
            return 0

        elif args.command == "holidays":
            country, sub = normalize_location(args.country, args.subdivision)
            hols = holidays_for_year(country, year=args.year, subdivision=sub)
            if use_json:
                print(json.dumps({
                    "country": country,
                    "subdivision": sub,
                    "year": args.year,
                    "count": len(hols),
                    "holidays": hols,
                }, indent=2, ensure_ascii=False))
            else:
                loc_label = sub or country
                print(f"Holidays for {loc_label} in {args.year} ({len(hols)}):")
                for h in hols:
                    scope = "Nationwide" if h["nationwide"] else (h.get("subdivision") or "Regional")
                    print(f"  {h['date']}  {h['localName']:<30} ({h['name']}) [{scope}]")
            return 0

        elif args.command == "check":
            iso = to_iso_date(args.date)
            country, sub = normalize_location(args.country, args.subdivision)
            hol = is_holiday(iso, country, subdivision=sub)
            biz = is_business_day(iso, country, subdivision=sub)
            next_biz = next_business_day(iso, country, subdivision=sub)
            weekday = parse_date(iso).weekday()
            payload = {
                "date": iso,
                "country": country,
                "subdivision": sub,
                "dayOfWeek": (weekday + 1) % 7,  # 0 = Sunday, as on the Node.js surfaces
                "isWeekend": weekday in COUNTRY_CATALOG[country]["weekend"],
                "isHoliday": hol is not None,
                "isBusinessDay": biz,
                "holiday": hol,
                "nextBusinessDay": next_biz,
            }
            if use_json:
                print(json.dumps(payload, indent=2, ensure_ascii=False))
            else:
                loc_label = sub or country
                hol_name = hol["localName"] if hol else "none"
                print(f"{iso} ({loc_label}): businessDay={biz}, holiday={hol_name}, nextBusinessDay={next_biz}")
            return 0

        elif args.command == "between":
            res = business_days_between(
                args.start,
                args.end,
                args.country,
                subdivision=args.subdivision,
                inclusive=args.inclusive,
            )
            if use_json:
                print(json.dumps(res, indent=2, ensure_ascii=False))
            else:
                loc = res["subdivision"] or res["country"]
                print(
                    f"{res['startDate']} -> {res['endDate']} ({loc}): "
                    f"{res['businessDays']} business days ({res['calendarDays']} calendar, "
                    f"{res['weekendDays']} weekend, {res['holidayDays']} holidays)"
                )
            return 0

        elif args.command == "add":
            iso = to_iso_date(args.date)
            country, sub = normalize_location(args.country, args.subdivision)
            result_date = add_business_days(iso, args.days, country, subdivision=sub)
            if use_json:
                print(json.dumps({
                    "startDate": iso,
                    "daysAdded": args.days,
                    "country": country,
                    "subdivision": sub,
                    "resultDate": result_date,
                }, indent=2, ensure_ascii=False))
            else:
                loc = sub or country
                print(f"{iso} + {args.days} business days ({loc}) = {result_date}")
            return 0

        elif args.command == "school":
            windows = school_holidays(
                country=args.country,
                subdivision=args.subdivision,
                year=args.year,
                live=args.live,
            )
            country, sub = normalize_location(args.country, args.subdivision)
            live_sources = {"ferien-api.de", "openholidaysapi.org"}
            mode = "live" if any(w.get("source") in live_sources for w in windows) else "seed"
            if use_json:
                print(json.dumps({
                    "country": country,
                    "subdivision": sub,
                    "year": args.year,
                    "mode": mode,
                    "count": len(windows),
                    "windows": windows,
                }, indent=2, ensure_ascii=False))
            else:
                loc = sub or country
                print(f"School holidays for {loc} ({args.year}) [{mode}]:")
                for w in windows:
                    region = "" if sub else f"  [{w.get('subdivision') or country}]"
                    print(f"  {w.get('startDate')} .. {w.get('endDate')}  {w.get('name')}{region}")
            return 0

        elif args.command == "easter":
            g_easter = gregorian_easter(args.year)
            o_easter = orthodox_easter(args.year)
            payload = {
                "year": args.year,
                "gregorianEaster": g_easter.isoformat(),
                "orthodoxEaster": o_easter.isoformat(),
            }
            if use_json:
                print(json.dumps(payload, indent=2))
            else:
                print(f"Easter {args.year}: Gregorian={g_easter.isoformat()}, Orthodox={o_easter.isoformat()}")
            return 0

        elif args.command == "matrix":
            res = subdivision_matrix(args.country, year=args.year)
            if use_json:
                print(json.dumps(res, indent=2, ensure_ascii=False))
            else:
                print(f"Subdivision matrix for {res['country']} ({res['year']}):")
                for sub, count in res["totalsBySubdivision"].items():
                    print(f"  {sub}: {count} holidays")
            return 0

    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
