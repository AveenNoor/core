"""Adapt recorded prices and Home Assistant actions for the planner."""

from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, date, datetime, timedelta
import json
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

RECORDED_DATE = date(2026, 12, 5)


class PlannerError(ValueError):
    """Report a planner error."""


class NoRedirect(HTTPRedirectHandler):
    """Keep the Home Assistant access token on the configured origin."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        """Decline to follow redirects."""
        return


class Planner:
    """Supply recorded SE3 prices or live Home Assistant responses."""

    def __init__(
        self, calculate: Callable[[dict], dict], token: str = "", port: int = 8124
    ) -> None:
        """Configure the local Home Assistant connection."""
        self.calculate = calculate
        self.token = token
        self.origin = f"http://127.0.0.1:{port}"

    def request(self, path: str, payload: dict | None = None) -> Any:
        """Make an authenticated request to the configured instance."""
        headers = {"Authorization": f"Bearer {self.token}"}
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload).encode()
        request = Request(self.origin + path, data=body, headers=headers)
        try:
            opener = build_opener(ProxyHandler({}), NoRedirect())
            with opener.open(request, timeout=20) as response:
                return json.load(response)
        except HTTPError as err:
            if err.code in (401, 403):
                raise PlannerError(
                    "Home Assistant denied access. Check the planner access token."
                ) from err
            with suppress(json.JSONDecodeError, AttributeError):
                if message := json.load(err).get("message"):
                    raise PlannerError(message) from err
            raise PlannerError(f"Home Assistant returned HTTP {err.code}.") from err
        except (URLError, TimeoutError, ValueError) as err:
            raise PlannerError(
                "Unable to read a response from Home Assistant."
            ) from err

    def action(self, action: str, delivery_date: date, **fields: Any) -> dict:
        """Call a Nord Pool action and return its service response."""
        entries = self.request("/api/config/config_entries/entry?domain=nordpool")
        entry = next((entry for entry in entries if entry["state"] == "loaded"), None)
        if entry is None:
            raise PlannerError(
                "Load a Nord Pool integration entry in Home Assistant first."
            )
        payload = {
            "config_entry": entry["entry_id"],
            "date": delivery_date.isoformat(),
            "areas": ["SE3"],
            "currency": "SEK",
            **fields,
        }
        response = self.request(
            f"/api/services/nordpool/{action}?return_response", payload
        )
        return response["service_response"]

    def prices(self, delivery_date: date) -> list[dict]:
        """Return chart prices in SEK/kWh with the original interval boundaries."""
        if self.token:
            entries = self.action("get_prices_for_date", delivery_date)["SE3"]
            return [
                {**entry, "price": entry["price"] / 1000}
                for entry in entries
                if entry["price"] is not None
            ]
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
        """Use the Home Assistant recommendation directly in live mode."""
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
        if self.token:
            return self.action(
                "get_cheapest_period",
                delivery_date,
                duration_minutes=duration,
                **window,
            )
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
