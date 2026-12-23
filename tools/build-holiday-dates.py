#!/usr/bin/env python3
"""Maintainer tool: rebuild data/holiday-dates.json (dated corrections, national and regional).

Development only, never needed at runtime:
    pip install holidays==0.111            # python-holidays, MIT: the reference
    npm install date-holidays              # cross-check only, nothing is copied from it
    python tools/build-holiday-dates.py --cross-check cross.json

cross.json maps an ISO country or region code ("CH", "CH-ZH") to {"YYYY-MM-DD": "name"} for public
holidays. A national day changes only if both sources disagree with this package, or if the country is
listed in REFERENCE_LED. A region gains the days of the reference and loses a day only if neither source
lists it, so days that apply in most of a region stay.
"""
import argparse
import json
import re
import subprocess
from collections import Counter, defaultdict
from datetime import timedelta
from pathlib import Path

import holidays
from dateutil.easter import easter

ROOT = Path(__file__).resolve().parent.parent
TARGETS = [ROOT / "data" / "holiday-dates.json",
           ROOT / "python" / "shadojus_holidays_calendar" / "holiday-dates.json"]
YEARS = range(2025, 2031)
# Lunar and observation-based calendars that the bundled rules cannot infer.
REFERENCE_LED = {"IN", "NP", "LK", "IR", "BD", "PK", "BN", "MY"}
# Curated by hand elsewhere in this package, or not comparable (UA lists nothing under martial law).
SKIP = {"DE", "AT", "CN", "KR", "KP", "TW", "HK", "UA"}
SKIP_REGIONS = {"GB"}
CONFIRMED = {("IT", "10-04")}  # St Francis, national again from 2026
NOT_A_DAY_OFF = {"IT": {"Easter Sunday", "National Unity Day"}}
FEDERAL_LIST = {"CA"}  # national list = Canada Labour Code, provinces differ
# Not in the gazetted list of the Government of India for these years, only observed by states.
NOT_NATIONWIDE = {("IN", year): {"Maha Shivaratri"} for year in range(2026, 2031)}
# Swiss days that a canton treats like a statutory holiday (list of the Federal Office of Justice): they stay.
SWISS_BERCHTOLD = {"CH-ZH", "CH-OW", "CH-GL", "CH-ZG", "CH-FR", "CH-SO", "CH-SH"}
SWISS_MONDAYS = {"CH-OW", "CH-NW", "CH-ZG", "CH-FR"}  # Easter Monday, Whit Monday, St Stephen's Day
ONLY_ONE_MUNICIPALITY = {("CH-NE", "Corpus Christi")}
REGION_ALIAS = {"NZ-AKL": "AUK"}
ESTIMATED = re.compile(r"\s*\((?:([^()]*)[,،、] ?)?[^()]*\)$")  # last bracket, in any language


def treated_as_holiday(region, year):
    sunday = easter(year)
    days = {"01-02"} if region in SWISS_BERCHTOLD else set()
    if region in SWISS_MONDAYS:
        days |= {(sunday + timedelta(n)).strftime("%m-%d") for n in (1, 50)} | {"12-26"}
    if region == "CH-GR":
        days.add((sunday - timedelta(2)).strftime("%m-%d"))
    return days


def without_estimate(names):
    return "; ".join(ESTIMATED.sub(lambda m: f" ({m[1]})" if m[1] else "", n) for n in names.split("; "))


def reference(country, year, region=None):
    kwargs = {"years": year, **({"subdiv": region} if region else {})}
    local = {d: n for d, n in holidays.country_holidays(country, **kwargs).items() if d.year == year}
    try:
        english = dict(holidays.country_holidays(country, language="en_US", **kwargs).items())
    except Exception:
        english = local
    out = {}
    for day, name in local.items():
        en = english.get(day, name)
        if en in NOT_A_DAY_OFF.get(country, ()) or (f"{country}-{region}", en) in ONLY_ONE_MUNICIPALITY:
            continue
        if not region and en in NOT_NATIONWIDE.get((country, year), ()):
            continue
        est = "estimated" in en
        if est:
            en, name = without_estimate(en), without_estimate(name)
        out[day.strftime("%m-%d")] = (en, name, est)
    return out


def own_rules():
    script = """
      import { COUNTRY_CATALOG, generateCountryHolidays } from './src/rules.mjs';
      const out = {};
      for (const [cc, c] of Object.entries(COUNTRY_CATALOG)) {
        out[cc] = { regions: Object.keys(c.subdivisions || {}), years: {} };
        for (let y = %d; y <= %d; y++) out[cc].years[y] = generateCountryHolidays(cc, y).map((h) => [h.date.slice(5), h.subdivisions]);
      }
      process.stdout.write(JSON.stringify(out));
    """ % (YEARS[0], YEARS[-1])
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                                     check=True, capture_output=True, text=True).stdout)


def year_table(cc, year, regions, own, second, second_region):
    ref = reference(cc, year)
    if not ref:  # e.g. Poya days are only published up to a given year
        return {}
    supported = set(holidays.country_holidays(cc).subdivisions)
    per_region = {}
    if cc not in SKIP_REGIONS:
        for full in regions:
            code = REGION_ALIAS.get(full, full.split("-", 1)[1])
            if code in supported:
                per_region[full] = reference(cc, year, code)
    # A day that at least half of the regions keep stays in the national list and only gains exceptions.
    votes = Counter(d for full, days in per_region.items() for d in set(days) | second_region(full))
    regional = {d for d, n in votes.items() if cc in FEDERAL_LIST or 2 * n >= len(per_region)}
    ours = {d for d, subs in own if not subs}
    drop, add = {}, []
    target = set(ours)
    for day in sorted(ours | set(ref)):
        checked = cc in REFERENCE_LED or (cc, day) in CONFIRMED
        if day not in ours and day in ref and (checked or (second and day in second)):
            target.add(day)
            en, local, est = ref[day]
            add.append([day, en, local, 0, int(est)])
        elif day in ours and day not in ref and day not in regional and (cc in REFERENCE_LED
                                                                            or (second and day not in second)):
            target.discard(day)
            drop[day] = 0
    if per_region:
        known = set(ref).union(*per_region.values())
        missing, extra = defaultdict(list), defaultdict(list)
        for full, days in per_region.items():
            have = target | {d for d, subs in own if subs and full in subs and drop.get(d) != 0}
            for day, entry in days.items():
                if day not in have and not (day in ref and day not in target):
                    missing[(day, *entry)].append(full)
            for day in have - set(days) - second_region(full) - treated_as_holiday(full, year):
                if day in known or day not in target:
                    extra[day].append(full)
        for day, subs in extra.items():
            drop[day] = subs
        for (day, en, local, est), subs in missing.items():
            add.append([day, en, local, subs, int(est)])
    for day, *_, subs, _est in add:  # a new national entry replaces regional entries of the same day
        if not subs and any(d == day and regions_of for d, regions_of in own):
            drop.setdefault(day, 0)
    table = {}
    if drop:
        table["drop"] = dict(sorted(drop.items()))
    if add:
        table["add"] = [row[:4] if not row[4] else row for row in sorted(add, key=lambda r: (r[0], r[1]))]
    return table


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--cross-check", required=True)
    second = json.loads(Path(args.parse_args().cross_check).read_text(encoding="utf-8"))
    head = {
        "schemaVersion": "1.0.0",
        "note": "Dated corrections, applied last. drop: day is not a day off (0 = nowhere, list = not in these regions). "
                "add: [MM-DD, name, local name, regions or 0, 1 if estimated]. Dates from python-holidays (MIT), see SOURCES.json.",
    }
    for path in TARGETS:  # own_rules() must see the package without dated corrections
        path.write_text(json.dumps({**head, "countries": {}}), encoding="utf-8")
    supported = holidays.list_supported_countries()
    countries = {}
    for cc, data in sorted(own_rules().items()):
        if cc in SKIP or cc not in supported:
            continue
        years = {}
        for y in YEARS:
            def listed(code, y=y):
                return {d[5:] for d in second.get(code, {}) if d.startswith(str(y))}
            table = year_table(cc, y, data["regions"], data["years"][str(y)], listed(cc), listed)
            if table:
                years[str(y)] = table
        if years:
            countries[cc] = years
    body = ",\n".join(f"{json.dumps(cc)}:{json.dumps(t, ensure_ascii=False, separators=(',', ':'))}" for cc, t in countries.items())
    text = json.dumps(head, indent=1)[:-2] + ',\n "countries": {\n' + body + "\n}}\n"
    json.loads(text)
    for path in TARGETS:
        path.write_text(text, encoding="utf-8", newline="\n")
    print(f"{len(countries)} countries, {len(text)} bytes")


if __name__ == "__main__":
    main()
