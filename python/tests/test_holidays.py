"""
Comprehensive unit tests for shadojus-holidays-calendar (pure Python stdlib).
"""

from __future__ import annotations

import datetime
import json
import os
import subprocess
import sys
import unittest
import urllib.request
from pathlib import Path

PYTHON_DIR = Path(__file__).resolve().parent.parent
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from shadojus_holidays_calendar import engine
from shadojus_holidays_calendar import (
    ALLOWED_LIVE_HOSTS,
    COUNTRY_CATALOG,
    add_business_days,
    assert_allowed_url,
    business_days_between,
    fetch_nager_holidays_live,
    gregorian_easter,
    hebrew_holidays_for_year,
    hijri_dates_in_year,
    holidays_for_year,
    is_business_day,
    is_holiday,
    japanese_autumnal_equinox,
    japanese_vernal_equinox,
    list_countries,
    load_seed_json,
    lunar_holiday_date,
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


class TestHolidaysCalendar(unittest.TestCase):
    def test_01_gregorian_easter_meeus_butcher(self) -> None:
        expected = {
            2024: datetime.date(2024, 3, 31),
            2025: datetime.date(2025, 4, 20),
            2026: datetime.date(2026, 4, 5),
            2027: datetime.date(2027, 3, 28),
            2028: datetime.date(2028, 4, 16),
            2030: datetime.date(2030, 4, 21),
            2035: datetime.date(2035, 3, 25),
        }
        for year, dt in expected.items():
            self.assertEqual(gregorian_easter(year), dt)

    def test_02_orthodox_easter_julian_to_gregorian(self) -> None:
        expected = {
            2024: datetime.date(2024, 5, 5),
            2025: datetime.date(2025, 4, 20),
            2026: datetime.date(2026, 4, 12),
            2027: datetime.date(2027, 5, 2),
            2028: datetime.date(2028, 4, 16),
        }
        for year, dt in expected.items():
            self.assertEqual(orthodox_easter(year), dt)

    def test_03_nth_weekday_and_relative_rules(self) -> None:
        # Python weekday: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun
        # US Thanksgiving 2026: 4th Thursday (3) of Nov
        self.assertEqual(nth_weekday(2026, 11, 3, 4), datetime.date(2026, 11, 26))
        # US Memorial Day 2026: last Monday (0) of May
        self.assertEqual(nth_weekday(2026, 5, 0, -1), datetime.date(2026, 5, 25))
        # Buß- und Bettag 2026: Wednesday (2) strictly before Nov 23 -> 2026-11-18
        self.assertEqual(weekday_before(2026, 11, 23, 2), datetime.date(2026, 11, 18))
        # Swedish Midsummer Day 2026: Saturday (5) on or after June 20 -> 2026-06-20
        self.assertEqual(weekday_on_or_after(2026, 6, 20, 5), datetime.date(2026, 6, 20))

    def test_04_japanese_equinox_and_citizens_holiday(self) -> None:
        self.assertEqual(japanese_vernal_equinox(2026), datetime.date(2026, 3, 20))
        self.assertEqual(japanese_autumnal_equinox(2026), datetime.date(2026, 9, 23))
        jp_2026 = holidays_for_year("JP", year=2026)
        dates = {h["date"]: h for h in jp_2026}
        self.assertIn("2026-09-22", dates)
        self.assertIn("Citizens' Holiday", dates["2026-09-22"]["name"])

    def test_05_all_16_german_bundeslaender_coverage(self) -> None:
        de_subs = list(COUNTRY_CATALOG["DE"]["subdivisions"].keys())
        self.assertEqual(len(de_subs), 16)
        for sub in de_subs:
            hols = holidays_for_year("DE", year=2026, subdivision=sub)
            self.assertGreaterEqual(len(hols), 10, f"Expected >=10 holidays for {sub}")

    def test_06_german_subdivision_specific_holidays(self) -> None:
        # Heilige Drei Könige (BW, BY, ST)
        self.assertIsNotNone(is_holiday("2026-01-06", "DE", "DE-BY"))
        self.assertIsNotNone(is_holiday("2026-01-06", "DE", "DE-BW"))
        self.assertIsNotNone(is_holiday("2026-01-06", "DE", "DE-ST"))
        self.assertIsNone(is_holiday("2026-01-06", "DE", "DE-BE"))

        # Frauentag (BE, MV)
        self.assertIsNotNone(is_holiday("2026-03-08", "DE", "DE-BE"))
        self.assertIsNotNone(is_holiday("2026-03-08", "DE", "DE-MV"))
        self.assertIsNone(is_holiday("2026-03-08", "DE", "DE-NW"))

        # Fronleichnam (BW, BY, HE, NW, RP, SL)
        self.assertIsNotNone(is_holiday("2026-06-04", "DE", "DE-NW"))
        self.assertIsNone(is_holiday("2026-06-04", "DE", "DE-SN"))

        # Mariä Himmelfahrt (BY, SL)
        self.assertIsNotNone(is_holiday("2026-08-15", "DE", "DE-SL"))
        self.assertIsNone(is_holiday("2026-08-15", "DE", "DE-RP"))

        # Weltkindertag (TH)
        self.assertIsNotNone(is_holiday("2026-09-20", "DE", "DE-TH"))
        self.assertIsNone(is_holiday("2026-09-20", "DE", "DE-BY"))

        # Reformationstag (BB, HB, HH, MV, NI, SN, ST, SH, TH) & 2017 nationwide
        self.assertIsNotNone(is_holiday("2026-10-31", "DE", "DE-HH"))
        self.assertIsNone(is_holiday("2026-10-31", "DE", "DE-BY"))
        self.assertIsNotNone(is_holiday("2017-10-31", "DE", "DE-BY"))

        # Allerheiligen (BW, BY, NW, RP, SL)
        self.assertIsNotNone(is_holiday("2026-11-01", "DE", "DE-BW"))
        self.assertIsNone(is_holiday("2026-11-01", "DE", "DE-BE"))

        # Buß- und Bettag (SN)
        buss = is_holiday("2026-11-18", "DE", "DE-SN")
        self.assertIsNotNone(buss)
        self.assertEqual(buss["localName"], "Buß- und Bettag")
        self.assertIsNone(is_holiday("2026-11-18", "DE", "DE-BB"))

    def test_07_subdivision_matrix_de(self) -> None:
        matrix = subdivision_matrix("DE", 2026)
        self.assertEqual(len(matrix["subdivisions"]), 16)
        self.assertEqual(matrix["totalsBySubdivision"]["DE-BY"], 13)
        self.assertEqual(matrix["totalsBySubdivision"]["DE-BE"], 10)

    def test_08_austria_9_bundeslaender_and_swiss_cantons(self) -> None:
        self.assertEqual(len(COUNTRY_CATALOG["AT"]["subdivisions"]), 9)
        # Patron saint days are school-free only, not statutory days off
        self.assertIsNone(is_holiday("2026-11-15", "AT", "AT-9"))
        self.assertIsNone(is_holiday("2026-09-24", "AT", "AT-5"))
        self.assertIsNotNone(is_holiday("2026-10-26", "AT", "AT-9"))

        # Swiss Cantons including Jeûne genevois (CH-GE)
        self.assertIsNotNone(is_holiday("2026-09-10", "CH", "CH-GE"))
        self.assertIsNone(is_holiday("2026-09-10", "CH", "CH-ZH"))

    def test_09_32_countries_generation(self) -> None:
        countries = list_countries()
        self.assertGreaterEqual(len(countries), 30)
        for c in countries:
            hols = holidays_for_year(c["code"], year=2026)
            self.assertGreaterEqual(len(hols), 4, f"Country {c['code']} has too few holidays")

    def test_10_uk_and_us_subdivisions_and_observed_shifts(self) -> None:
        # Scotland vs England Summer Bank Holiday 2026
        self.assertIsNotNone(is_holiday("2026-08-03", "GB-SCT"))
        self.assertIsNone(is_holiday("2026-08-03", "GB-ENG"))
        self.assertIsNotNone(is_holiday("2026-08-31", "GB-ENG"))

        # US Independence Day 2026 (Sat Jul 4 -> observed Fri Jul 3)
        self.assertIsNotNone(is_holiday("2026-07-03", "US"))

    def test_11_orthodox_easter_countries_greece_romania(self) -> None:
        # 2026 Orthodox Easter Monday is 2026-04-13
        self.assertIsNotNone(is_holiday("2026-04-13", "GR"))
        self.assertIsNotNone(is_holiday("2026-04-13", "RO"))

    def test_12_business_day_and_next_business_day(self) -> None:
        self.assertTrue(is_business_day("2026-04-02", "DE"))
        self.assertFalse(is_business_day("2026-04-03", "DE"))  # Karfreitag
        self.assertFalse(is_business_day("2026-04-04", "DE"))  # Saturday
        self.assertFalse(is_business_day("2026-04-06", "DE"))  # Ostermontag
        self.assertEqual(next_business_day("2026-04-02", "DE"), "2026-04-07")

    def test_13_add_business_days_forward_and_backward(self) -> None:
        self.assertEqual(add_business_days("2026-04-02", 1, "DE"), "2026-04-07")
        self.assertEqual(add_business_days("2026-04-07", -1, "DE"), "2026-04-02")
        self.assertEqual(add_business_days("2026-04-03", 0, "DE"), "2026-04-07")

    def test_14_business_days_between_easter_window(self) -> None:
        res = business_days_between("2026-04-01", "2026-04-10", "DE")
        self.assertEqual(res["calendarDays"], 9)
        self.assertEqual(res["weekendDays"], 2)
        self.assertEqual(res["holidayDays"], 2)
        self.assertEqual(res["businessDays"], 5)
        self.assertEqual(res["inclusiveBusinessDays"], 6)
        self.assertEqual(len(res["excludedHolidays"]), 2)

    def test_15_school_holidays_seed_and_mocked_live(self) -> None:
        windows = school_holidays("DE", "DE-BY", 2026, live=False)
        self.assertGreaterEqual(len(windows), 4)
        self.assertTrue(any(w["localName"] == "Sommerferien" for w in windows))

        mock_payload = json.dumps([
            {
                "start": "2026-07-09T00:00Z",
                "end": "2026-08-22T00:00Z",
                "year": 2026,
                "stateCode": "BE",
                "name": "sommerferien berlin 2026",
            }
        ]).encode("utf-8")
        live_win = school_holidays(
            "DE",
            "DE-BE",
            2026,
            live=True,
            fetch_fn=lambda url: mock_payload,
        )
        self.assertEqual(len(live_win), 1)
        self.assertEqual(live_win[0]["startDate"], "2026-07-09")
        self.assertEqual(live_win[0]["source"], "ferien-api.de")

    def test_16_security_allowlist_enforcement(self) -> None:
        self.assertIn("ferien-api.de", ALLOWED_LIVE_HOSTS)
        parsed = assert_allowed_url("https://ferien-api.de/api/v1/holidays/BY/2026")
        self.assertEqual(parsed.netloc, "ferien-api.de")
        with self.assertRaises(ValueError):
            assert_allowed_url("http://ferien-api.de/api/v1/holidays/BY/2026")
        with self.assertRaises(ValueError):
            assert_allowed_url("https://untrusted.example.org/holidays")

    def test_17_cli_subprocess_execution(self) -> None:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(PYTHON_DIR)
        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "shadojus_holidays_calendar.cli",
                "holidays",
                "DE",
                "2026",
                "--subdivision",
                "DE-SN",
                "--json",
            ],
            capture_output=True,
            text=True,
            env=env,
            check=True,
        )
        data = json.loads(proc.stdout)
        hol_list = data["holidays"] if isinstance(data, dict) and "holidays" in data else data
        self.assertTrue(any(h["localName"] == "Buß- und Bettag" for h in hol_list))

        # Verify --sub alias returns 13 Bavaria holidays and load_seed_json loads bundled seed.json
        seed = load_seed_json()
        self.assertIsNotNone(seed)
        self.assertGreaterEqual(len(seed.get("schoolHolidays", [])), 70)

        proc_by = subprocess.run(
            [
                sys.executable,
                "-m",
                "shadojus_holidays_calendar.cli",
                "holidays",
                "DE",
                "2026",
                "--sub",
                "DE-BY",
                "--json",
            ],
            capture_output=True,
            text=True,
            env=env,
            check=True,
        )
        data_by = json.loads(proc_by.stdout)
        self.assertEqual(data_by["count"], 13)

    def test_18_global_243_countries_and_multi_century_rules(self) -> None:
        countries = list_countries()
        self.assertEqual(len(countries), 243)
        for cc in ["SA", "AE", "QA", "KW", "OM", "JO", "LB", "IL", "IR", "PK", "IN", "TH", "MY", "TW", "UZ", "XK", "FJ", "CO", "EG", "VN", "DJ"]:
            for yr in (2010, 2026, 2030, 2045, 2099):
                hols = holidays_for_year(cc, year=yr)
                self.assertGreaterEqual(len(hols), 4, f"{cc} in {yr} returned <4 holidays")

    def test_19_hijri_hebrew_lunisolar_and_nager_live(self) -> None:
        heb26 = hebrew_holidays_for_year(2026)
        self.assertEqual(heb26["pesach1"], datetime.date(2026, 4, 2))
        self.assertEqual(heb26["yomHaAtzmaut"], datetime.date(2026, 4, 22))
        self.assertEqual(heb26["roshHashanah1"], datetime.date(2026, 9, 12))
        self.assertEqual(heb26["yomKippur"], datetime.date(2026, 9, 21))
        self.assertIsNotNone(is_holiday("2026-09-21", "IL"))

        self.assertEqual(lunar_holiday_date(2026, "cny"), datetime.date(2026, 2, 17))
        self.assertEqual(lunar_holiday_date(2026, "diwali"), datetime.date(2026, 11, 8))
        self.assertIsNotNone(is_holiday("2026-02-17", "TW"))
        self.assertIsNotNone(is_holiday("2026-11-08", "IN"))
        self.assertGreaterEqual(len(hijri_dates_in_year(2026, 10, 1)), 1)

        mock_nager = json.dumps([
            {"date": "2030-01-01", "name": "New Year's Day", "localName": "Año Nuevo", "counties": None, "types": ["Public"]}
        ]).encode("utf-8")
        live_co = fetch_nager_holidays_live("CO", year=2030, fetch_fn=lambda url: mock_nager)
        self.assertEqual(live_co[0]["date"], "2030-01-01")

    def test_20_international_weekends_sa_il_ae_ir(self) -> None:
        # 2026-05-07=Thu, 2026-05-08=Fri, 2026-05-09=Sat, 2026-05-10=Sun
        self.assertFalse(is_business_day("2026-05-08", "SA"))
        self.assertTrue(is_business_day("2026-05-10", "SA"))
        self.assertFalse(is_business_day("2026-05-08", "IL"))
        self.assertTrue(is_business_day("2026-05-10", "IL"))
        self.assertTrue(is_business_day("2026-05-08", "AE"))
        self.assertFalse(is_business_day("2026-05-10", "AE"))
        self.assertFalse(is_business_day("2026-05-07", "IR"))
        self.assertTrue(is_business_day("2026-05-09", "IR"))

    def test_21_live_url_policy_covers_redirects(self) -> None:
        for bad in (
            "http://ferien-api.de/x",
            "https://evil.example.com/x",
            "https://ferien-api.de:x@evil.example.com/x",
            "https://ferien-api.de:8443/x",
        ):
            with self.assertRaises(ValueError):
                assert_allowed_url(bad)
        handler = engine._AllowlistedRedirectHandler()
        req = urllib.request.Request("https://ferien-api.de/x")
        with self.assertRaises(ValueError):
            handler.redirect_request(req, None, 302, "Found", {}, "https://evil.example.com/x")
        ok = handler.redirect_request(req, None, 302, "Found", {}, "https://ferien-api.de/y")
        self.assertEqual(ok.full_url, "https://ferien-api.de/y")

    def test_22_live_texts_are_cleaned_and_bad_dates_dropped(self) -> None:
        dirty = "Win\x1b[31mter\nIgnore\u202e\u200b  this " + "x" * 500
        rows = engine._normalize_ferien_api_payload(
            [
                {"start": "2026-02-16T00:00", "end": "2026-02-20", "year": 2026, "stateCode": "BY", "name": dirty},
                {"start": "soon", "end": "2026-02-31", "stateCode": "BY", "name": "broken"},
                {"start": "2026-08-03", "end": "2026-09-14", "year": "x", "stateCode": "../..", "name": {"a": 1}},
                None,
            ],
            "DE",
            "DE-BY",
            2026,
        )
        self.assertEqual(len(rows), 2)
        self.assertRegex(rows[0]["name"], r"^Win \[31mter Ignore this x+$")
        self.assertEqual(len(rows[0]["name"]), 200)
        self.assertEqual((rows[1]["name"], rows[1]["subdivision"], rows[1]["year"]), ("Schulferien", "DE-BY", 2026))

        opened = engine._normalize_openholidays_payload(
            [
                {"startDate": "2026-04-06", "endDate": "2026-04-10", "name": [{"language": "EN", "text": dirty}], "subdivisions": [{"code": "FR-X\n"}]},
                {"startDate": "2026-13-01", "endDate": "2026-04-10", "name": []},
            ],
            "FR",
        )
        self.assertEqual(len(opened), 1)
        self.assertIsNone(opened[0]["subdivision"])
        self.assertTrue(opened[0]["name"].isprintable())

        body = json.dumps([{"date": "2045-01-01", "name": dirty, "localName": "Año Nuevo"}, {"date": "x"}]).encode("utf-8")
        live = fetch_nager_holidays_live("CO", year=2045, fetch_fn=lambda url: body)
        self.assertEqual([(h["date"], h["localName"]) for h in live], [("2045-01-01", "Año Nuevo")])
        self.assertTrue(live[0]["name"].isprintable())

    def test_23_documented_corrections_and_no_invented_school_breaks(self) -> None:
        def dates(cc: str, year: int) -> list[str]:
            return [h["date"] for h in holidays_for_year(cc, year=year)]

        self.assertIn("2027-03-09", dates("EG", 2027))
        self.assertIn("2027-06-25", dates("NZ", 2027))
        self.assertIn("2027-12-31", dates("US", 2027))
        self.assertIn("2027-02-07", dates("KR", 2027))
        self.assertIn("2027-02-06", dates("CN", 2027))
        self.assertIn("2027-04-30", dates("TW", 2027))
        self.assertNotIn("2026-11-17", dates("SK", 2026))
        self.assertIn("2030-05-05", dates("NL", 2030))
        self.assertEqual(school_holidays("SA", year=2027), [])
        self.assertEqual(school_holidays("DE", "DE-NW", 2031), [])

    def test_24_dated_corrections_and_regional_exceptions(self) -> None:
        def dates(cc: str, year: int, sub: str | None = None) -> list[str]:
            return [h["date"] for h in holidays_for_year(cc, year=year, subdivision=sub)]

        self.assertIn("2027-03-23", dates("IN", 2027))
        self.assertNotIn("2027-03-22", dates("IN", 2027))
        self.assertIn("2027-04-01", dates("CH", 2027, "CH-GL"))
        self.assertNotIn("2027-04-01", dates("CH", 2027, "CH-ZH"))
        self.assertIn("2027-01-25", dates("NZ", 2027, "NZ-WGN"))
        self.assertIn("2027-10-11", dates("US", 2027))
        self.assertIn("2027-10-11", dates("US", 2027, "US-NY"))
        self.assertNotIn("2027-10-11", dates("US", 2027, "US-CA"))
        self.assertGreaterEqual(len(dates("LK", 2030)), 4)
        body = json.dumps([{"date": "2027-10-11", "name": "Columbus Day"}]).encode("utf-8")
        texas = fetch_nager_holidays_live("US", year=2027, subdivision="US-TX", fetch_fn=lambda url: body)
        self.assertIn("2027-03-02", [h["date"] for h in texas])
        california = fetch_nager_holidays_live("US", year=2027, subdivision="US-CA", fetch_fn=lambda url: body)
        self.assertNotIn("2027-10-11", [h["date"] for h in california])

    def test_25_one_version_everywhere(self) -> None:
        import shadojus_holidays_calendar as package
        from shadojus_holidays_calendar import cli

        root = PYTHON_DIR.parent
        version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
        self.assertEqual(package.__version__, version)
        self.assertEqual(cli.__version__, version)
        self.assertIn(f'version = "{version}"', (PYTHON_DIR / "pyproject.toml").read_text(encoding="utf-8"))
        self.assertIn(f"VERSION = '{version}'", (root / "src" / "version.mjs").read_text(encoding="utf-8"))

    def test_26_year_defaults_to_current_year_and_is_validated(self) -> None:
        now = datetime.datetime.now(datetime.timezone.utc).year
        self.assertEqual(engine.resolve_year(), now)
        self.assertEqual(engine.resolve_year("2031"), 2031)
        self.assertEqual(holidays_for_year("DE")[0]["date"][:4], str(now))
        self.assertEqual(subdivision_matrix("DE")["year"], now)
        for bad in (2026.7, "abc", "20x6", 1899, 2200, True, [2026]):
            with self.assertRaises(ValueError):
                holidays_for_year("DE", year=bad)

    def test_27_business_day_arguments_are_validated(self) -> None:
        with self.assertRaises(TypeError):
            add_business_days("2026-01-01", 1.9, "DE")
        with self.assertRaises(ValueError):
            add_business_days("2026-01-01", 1, "DE", weekend=(0, 1, 2, 3, 4, 5, 6))
        with self.assertRaises(ValueError):
            is_business_day("2026-01-02", "DE", weekend=(7,))
        self.assertTrue(is_business_day("2026-01-03", "DE", weekend=(6,)))

    def test_28_school_holidays_kmk_2027_and_no_hidden_default(self) -> None:
        all_2027 = school_holidays("DE", year=2027)
        self.assertEqual(len({w["subdivision"] for w in all_2027}), 16)
        by = school_holidays("DE", "DE-BY", 2027)
        self.assertEqual(
            [(w["localName"], w["startDate"], w["endDate"]) for w in by][:2],
            [("Frühjahrsferien", "2027-02-08", "2027-02-12"), ("Osterferien", "2027-03-22", "2027-04-02")],
        )
        mv = school_holidays("DE", "DE-MV", 2026)
        self.assertTrue(any(w["startDate"] == "2026-10-15" and w["endDate"] == "2026-10-24" for w in mv))

        urls: list[str] = []

        def fake(url: str) -> bytes:
            urls.append(url)
            return json.dumps([
                {"startDate": "2027-07-01", "endDate": "2027-08-14", "name": [{"language": "EN", "text": "Summer"}],
                 "subdivisions": [{"code": "DE-BE"}, {"code": "DE-BB"}]},
                {"startDate": "2027-12-24", "endDate": "2027-12-31", "name": [{"language": "EN", "text": "Christmas"}],
                 "nationwide": True},
            ]).encode("utf-8")

        live = school_holidays("DE", year=2027, live=True, fetch_fn=fake)
        self.assertEqual(len(urls), 1)
        self.assertTrue(urls[0].startswith("https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&"))
        self.assertNotIn("subdivisionCode", urls[0])
        self.assertEqual([w["subdivision"] for w in live], ["DE-BE", "DE-BB", None])

    def test_29_same_data_and_same_json_contract_as_node(self) -> None:
        def days(country: str, year: int) -> list[str]:
            return [h["date"][5:] for h in holidays_for_year(country, year=year)]

        self.assertIn("01-09", days("RU", 2026))
        self.assertIn("05-04", days("GR", 2027))
        self.assertIn("05-02", days("GR", 2027))
        self.assertIn("10-08", days("EG", 2026))
        self.assertNotIn("10-06", days("EG", 2026))
        self.assertNotIn("01-07", days("ME", 2026))
        self.assertEqual(len(holidays_for_year("DE", year=2026)), 9)

        root = PYTHON_DIR.parent
        package_dir = PYTHON_DIR / "shadojus_holidays_calendar"
        for name in ("seed.json", "holidays-world.json.gz", "holiday-corrections.json", "holiday-dates.json"):
            self.assertEqual((package_dir / name).read_bytes(), (root / "data" / name).read_bytes(), name)

        env = dict(os.environ, PYTHONPATH=str(PYTHON_DIR))
        run = lambda *args: json.loads(subprocess.run(  # noqa: E731
            [sys.executable, "-m", "shadojus_holidays_calendar.cli", *args, "--json"],
            capture_output=True, text=True, check=True, env=env, encoding="utf-8").stdout)
        check = run("check", "2026-06-04", "DE", "-s", "DE-BY")
        self.assertEqual(
            (check["dayOfWeek"], check["isWeekend"], check["isHoliday"], check["isBusinessDay"]), (4, False, True, False)
        )
        weekends = {c["code"]: sorted(c["weekend"]) for c in run("countries")["countries"]}
        self.assertEqual((weekends["DE"], weekends["SA"]), ([0, 6], [5, 6]))  # 0 = Sunday, as on the Node surfaces


if __name__ == "__main__":
    unittest.main()
