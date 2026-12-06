# Nord Pool electricity price planner

## Open the planner in Home Assistant

Run Home Assistant from this checkout and add or load a Nord Pool integration
entry under **Settings → Devices & services**. Open **Electricity price
planner** from the Home Assistant sidebar. The direct path is
`/nordpool-planner` on your Home Assistant URL. For the isolated GA4 instance,
open <http://127.0.0.1:8124/nordpool-planner>.

The panel uses your existing Home Assistant session. It calls
`nordpool.get_prices_for_date` for SE3 prices in SEK and converts SEK/MWh to
SEK/kWh for the chart. The recommendation comes from
`nordpool.get_cheapest_period`. The delivery date defaults to today in Sweden.
Future dates show results once Nord Pool publishes prices, usually around 13:00
Swedish time for the next day. Retry the search after publication if the date
has no prices.

The chart starts in Full day view, with no appliance selected and a 15-minute
run time. Selecting an appliance fills in its preset duration. The duration
remains editable. To restrict the recommendation, expand **Search preferences**,
enable the time window, and submit. The date and window are interpreted in
Swedish time. Set **Finish by** to midnight to include the final price interval
of the delivery date. In **Search preferences**, choose **Display timezone** to show
the recommendation and chart in Stockholm time, UTC, or your browser's local
timezone. Display preferences do not change the delivery date or search window
sent to Home Assistant. The chart uses the actual interval timestamps and labels
the recommended run separately from the price of an individual bar. Use the arrow
keys when focused on a bar to explore adjacent intervals.

To verify the action in Home Assistant, open **Developer Tools → Actions** and
select `nordpool.get_cheapest_period`. Select the Nord Pool entry and a delivery
date with verified prices, then set the area to **SE3**, currency to **SEK**, and
duration to **120** minutes. For a restricted search, enter both window times.
For example, use 08:00 to 10:00 Swedish time on a date with continuous prices
in that window. Check the returned start, end, average price, and unit. Swap
the two window times and confirm Home Assistant rejects the request.

## Recorded demo

Run `python3 devtools/nordpool_cheapest_period_demo/server.py` from the
repository root and open <http://127.0.0.1:8765>. This mode uses recorded SE3 prices
for 5 December 2026 and the repository's calculator. It is an optional backup
for demonstrations and requires no Home Assistant instance or additional
Python packages. It shares the live planner's UI assets.

## Checks

```sh
python3 -m unittest discover -s devtools/nordpool_cheapest_period_demo -p 'test_*.py'
uv run --no-sync pytest -q tests/components/nordpool
```
