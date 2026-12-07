"""Adapt recorded SE3 prices for the offline planner demonstration."""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
import json
from pathlib import Path

RECORDED_DATE = date(2026, 12, 5)


class PlannerError(ValueError):
    """Report a planner error."""


class Planner:
    """Supply recorded prices to the offline planner."""

    def __init__(self, calculate: Callable[[dict], dict]) -> None:
        """Use the repository calculator for recorded recommendations."""
        self.calculate = calculate

    def prices(self, delivery_date: date) -> list[dict]:
        """Return chart prices in SEK/kWh with the original interval boundaries."""
        if delivery_date != RECORDED_DATE:
            return []
        start = datetime(2026, 12, 4, 23, tzinfo=UTC)
        path = Path(__file__).with_name("recorded_se3.json")
        raw = json.loads(path.read_text(encoding="utf-8"))
        return [
            {
                "start": (start + timedelta(minutes=index * 15)).isoformat(),
                "end": (start + timedelta(minutes=(index + 1) * 15)).isoformat(),
                "price": price / 1000,
            }
            for index, price in enumerate(raw)
        ]

    def recommendation(self, payload: dict) -> dict:
        """Calculate a recommendation using the recorded delivery day."""
        delivery_date = date.fromisoformat(payload["date"])
        duration = payload["duration_minutes"]
        if type(duration) is not int or not 15 <= duration <= 1440 or duration % 15:
            raise PlannerError(
                "Enter a run time from 15 to 1,440 minutes in 15-minute steps."
            )
        window = {}
        if "window_start" in payload or "window_end" in payload:
            for field in ("window_start", "window_end"):
                instant = datetime.fromisoformat(payload[field])
                if instant.utcoffset() is None:
                    raise PlannerError(
                        "Supply both window times with explicit UTC offsets."
                    )
                window[field] = instant.isoformat()
        intervals = self.prices(delivery_date)
        if not intervals:
            raise PlannerError(
                "No recorded prices for this date. Select 5 December 2026."
            )
        result = self.calculate(
            {
                "intervals": intervals,
                "duration_minutes": duration,
                "window_start": intervals[0]["start"],
                "window_end": intervals[-1]["end"],
                **window,
            }
        )
        return {**result, "area": "SE3", "unit": "SEK/kWh"}
