# Nord Pool electricity price planner

Run from the repository root and open <http://127.0.0.1:8765>:

```sh
python3 devtools/nordpool_cheapest_period_demo/server.py
```

This opens the final planner using the recorded SE3 delivery prices for
5 December 2026. Recorded mode uses the repository's cheapest-period calculator.
It requires no Home Assistant instance or additional Python packages.

## Live Home Assistant prices

Use a running checkout that provides `nordpool.get_cheapest_period` with window
support and has a loaded Nord Pool integration. For the isolated GA4 instance,
create a long-lived access token in your Home Assistant profile under **Security**,
then start the server in live mode:

```sh
python3 devtools/nordpool_cheapest_period_demo/server.py --live --port 8766 --ha-port 8124
```

Paste the token into the hidden terminal prompt. For automation, the server can
also read it from the `NORDPOOL_HA_TOKEN` environment variable. The token stays
in the server process and is never sent to the browser. Revoke a temporary
token in Home Assistant when you no longer need it. Open <http://127.0.0.1:8766>.
Both server ports bind only to loopback. On the GA4 Windows laptop, substitute
`py -V:Astral/CPython3.14.7 -B` for `python3` if needed.

Live mode calls `nordpool.get_prices_for_date` for the chart and converts
SEK/MWh to SEK/kWh. It displays the start, finish, and average price from
`nordpool.get_cheapest_period` directly. Live failures appear in the planner;
recorded prices are only used when starting in recorded mode.

The chart starts in Full day view, with no appliance selected and a 15-minute
run time. Selecting an appliance fills in its preset duration. The duration
remains editable. To restrict the recommendation, expand **Search preferences**,
enable the time window, and submit. The date and window are interpreted in
Swedish time. The chart uses the actual interval timestamps and labels the
recommended run separately from the price of an individual bar. Use the arrow
keys when focused on a bar to explore adjacent intervals.

## Checks

```sh
python3 -m unittest discover -s devtools/nordpool_cheapest_period_demo -p 'test_*.py'
uv run --no-sync pytest -q tests/components/nordpool/test_cheapest_period.py
```
