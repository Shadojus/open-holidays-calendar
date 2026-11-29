# `shadojus-holidays-calendar` (Python Stdlib Port)

Zero-dependency pure-Python (`>=3.9`) deterministic worldwide public holidays (subdivision-level), Computus, Hijri / Hebrew / Lunisolar calendars, school breaks, and business-day SLA calculator across 243 countries & territories (402 subdivisions).

## Usage

```python
from shadojus_holidays_calendar import (
    gregorian_easter,
    orthodox_easter,
    holidays_for_year,
    is_holiday,
    is_business_day,
    next_business_day,
    add_business_days,
    business_days_between,
    school_holidays,
    subdivision_matrix,
)

print(gregorian_easter(2026))  # datetime.date(2026, 4, 5)
print(orthodox_easter(2026))   # datetime.date(2026, 4, 12)

by_holidays = holidays_for_year("DE", year=2026, subdivision="DE-BY")
print(len(by_holidays))  # 13

print(is_holiday("2026-06-04", "DE", subdivision="DE-BY"))
print(add_business_days("2026-04-02", 1, "DE"))  # "2026-04-07"
print(business_days_between("2026-04-01", "2026-04-10", "DE", subdivision="DE-BY"))
```

## CLI

```bash
python -m shadojus_holidays_calendar.cli holidays DE 2026 --subdivision DE-BY
python -m shadojus_holidays_calendar.cli between 2026-04-01 2026-04-10 DE --subdivision DE-BY --json
```

## Running Tests

```bash
python -m unittest discover -s python/tests -p "test_*.py"
```
