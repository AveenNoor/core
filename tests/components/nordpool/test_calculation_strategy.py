"""Evaluate an alternative calculation strategy for Nord Pool QS2."""

from datetime import UTC, datetime, timedelta
from itertools import pairwise

import pytest

from homeassistant.components.nordpool.cheapest_period import (
    PriceInterval,
    find_cheapest_period,
)


def test_power_profile_strategy_experiment() -> None:
    """Compare average-price and power-profile strategies in isolation."""
    start = datetime(2026, 1, 1, 17, tzinfo=UTC)
    hour = timedelta(hours=1)
    duration = 2 * hour

    intervals = tuple(
        PriceInterval(
            start + index * hour,
            start + (index + 1) * hour,
            price,
        )
        for index, price in enumerate((4, 1, 2, 6))
    )
    original = intervals

    # Existing production calculation strategy.
    default_result = find_cheapest_period(
        intervals,
        start,
        start + 4 * hour,
        duration,
    )

    assert default_result.start == start + hour
    assert default_result.end == start + 3 * hour
    assert default_result.average_price == pytest.approx(1.5)

    # Experimental strategy for two consecutive one-hour power stages.
    power_profile = (0.5, 2.0)

    candidates = [
        (
            first.start,
            second.end,
            first.price * power_profile[0] + second.price * power_profile[1],
        )
        for first, second in pairwise(intervals)
        if first.end == second.start
        and first.end - first.start == hour
        and second.end - second.start == hour
    ]

    assert [candidate[2] for candidate in candidates] == pytest.approx([4.0, 4.5, 13.0])

    alternative_result = min(
        candidates,
        key=lambda candidate: (candidate[2], candidate[0]),
    )

    assert alternative_result[0] == start
    assert alternative_result[1] == start + duration
    assert alternative_result[2] == pytest.approx(4.0)
    assert alternative_result[0] != default_result.start

    # The original strategy remains unchanged.
    assert intervals == original
    assert (
        find_cheapest_period(
            intervals,
            start,
            start + 4 * hour,
            duration,
        )
        == default_result
    )
