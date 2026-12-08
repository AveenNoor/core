***GA4, Module 5 (Joy Barai)***  
**Step 1: Feature Setup, Configuration and Usage**  
**Overview & Purpose**

The Home Assistant Nord Pool integration (`homeassistant/components/nordpool`) provides a response-only action, `nordpool.get_cheapest_period`, to find the lowest-cost continuous period of a requested duration. Instead of retrieving raw prices with `nordpool.get_prices_for_date` and calculating windows manually in templates, users and automations can invoke the action directly to get a structured result for loads such as dishwashers, EV chargers, or heat pumps.

#### **Setup & Configuration**

* **Nord Pool Integration Setup:** Configure the Nord Pool integration in Home Assistant for your target market area and verify that delivery price data is available. No new config flow or extra entity is introduced for the action itself.  
* **Action & UI Metadata:** The `nordpool.get_cheapest_period` action is registered via `services.py`, with parameter/UI metadata in `services.yaml`, icons in `icons.json`, user-facing labels and error messages in `strings.json` (and `translations/en.json`), and planner panel registration via `planner_panel.py` (`async_register_planner_panel` wired in `__init__.py` when `frontend` is set up, serving assets from `planner_assets/`).  
* **Search Window & Parameters:** Users specify `config_entry`, `date`, and `duration_minutes` (positive integer), along with optional `areas` (single area required for `get_cheapest_period`, otherwise falling back to the config entry), optional `currency` (falling back to the config entry), and optional `window_start` and `window_end` datetimes. Both `window_start` and `window_end` must be provided together if used, `window_end` must be after `window_start`, timestamps are converted to UTC, and delivery days are resolved in `NORDPOOL_TIMEZONE` across up to `2` days (`MAX_WINDOW_DAYS = 2`, adjusting `window_end` by `-1µs` when deriving the ending delivery day), while omitting both searches across the available delivery intervals for `date`.

  #### **Basic Usage**

1. Select the `config_entry` and target market area (single area required) and specify `date`, `duration_minutes`, and optional `window_start`/`window_end` (plus optional `currency`).  
2. Call `nordpool.get_cheapest_period` from a Home Assistant script, automation, **Developer Tools → Actions**, or the planner panel (`planner_assets/panel.js` calls `this.callAction('get_cheapest_period', payload)`).  
3. Use the returned structured fields (`area`, `start`, `end`, `average_price`, `unit`) in automations, scripts, or the planner UI/dashboard (`planner_assets/`).

### **Step 2: Action Inputs, Outputs, Errors and Supported Behavior**

#### **Action Inputs & Constraints**

* **Market Area:** Requires a single market area (`single_area_required`); passing multiple areas or an unsupported area is rejected.  
* **Date, Duration & Search Window:** The action accepts `config_entry` (`required: true`), `date` (`required: true`), and `duration_minutes` (`required: true`, minimum `1` minute in `min` box mode), along with optional `areas` (`multiple: false` selector, falling back to the config entry), optional `currency` (falling back to the config entry), and optional `window_start` and `window_end` `datetime` selectors. When `window_start` or `window_end` is provided, both are required, `window_end` must be after `window_start`, timestamps are converted to UTC, and delivery days are resolved in `NORDPOOL_TIMEZONE` across up to `2` days (`MAX_WINDOW_DAYS = 2`, subtracting `1µs` from `window_end` when deriving the last day), while omitting both uses the available delivery intervals for `date`.  
* **Window Filtering & Contiguity:** Only price intervals lying fully inside `[window_start, window_end]` (`window_start <= interval.start` and `interval.end <= window_end`) are considered, candidate periods must consist of contiguous intervals (`previous.end == current.start`) without gaps or overlaps, `duration` must be positive and fit within the window (`0 < duration <= window_end - window_start`), and overlapping intervals raise `CheapestPeriodError`.

#### **Action Outputs**

* **Structured Response Fields:** On a valid match, the response-only action returns `area`, `start` (ISO timestamp), `end` (ISO timestamp), `average_price` (duration-weighted average in currency/kWh, converted from MWh by dividing by `1000`), and `unit` (`f"{currency}/kWh"`).  
* **Tie-Breaking & Weighting:** When intervals have unequal lengths (derived from each interval's `start` and `end` timestamps), average price is computed using duration weighting; when two valid periods share the lowest average price, the earliest period is returned (`average < best.average_price`), with output timestamps formatted as ISO strings normalized to UTC (`dt_util.as_utc(...)` / `result.start.isoformat()` and `result.end.isoformat()`).

#### **Errors & Supported Behavior**

* **No Partial or Invalid Results:** When no valid continuous period of the requested duration exists—or when inputs are invalid—the action raises an explicit error (`ServiceValidationError` or `CheapestPeriodError`) rather than returning partial or approximate periods.  
* **Error Categories & Edge Cases:** Known error conditions include `single_area_required`, `no_cheapest_period`, `authentication_error`, and `connection_error`, along with window validation errors (`window_start` / `window_end` pairing, `window_end > window_start`, and `MAX_WINDOW_DAYS = 2` in `NORDPOOL_TIMEZONE`). Missing/unavailable area prices (`entry.entry.get(area) is None`) are skipped rather than bridged across, leaving gaps that cannot be crossed; overlapping intervals or windows with gaps/insufficient contiguous duration or unpublished/empty intervals raise `no_cheapest_period` (`CheapestPeriodError` wrapped as `ServiceValidationError`), while cross-midnight and DST-aware intervals are evaluated using timezone-aware timestamps and `NORDPOOL_TIMEZONE` day boundaries.

### 

### 

### 

### 

### 

### 

### 

### 

### 

### 

### 

### 

### 

### **Step 3: Calculation Algorithm, Architecture and Design Decisions**

#### **Architecture & Data Flow**

The feature separates Home Assistant integration handling from the pure calculation logic through a clear adapter boundary:

* **Action Adapter (`services.py`):** Resolves parameters using `get_service_params()`, enforces a single market area (`single_area_required`), fetches delivery prices per resolved delivery day via `client.async_get_delivery_period()`, converts MWh to kWh once by dividing by `1000` (skipping entries where `entry.entry.get(area) is None`), maps records to `PriceInterval` objects, resolves the search window (`_resolve_search_window()` across `NORDPOOL_TIMEZONE` up to `MAX_WINDOW_DAYS = 2`, or falls back to the fetched interval range when `window_start` and `window_end` are omitted), and invokes `find_cheapest_period()`—returning either a structured response or a translated `ServiceValidationError`.  
* **Pure Calculator (`cheapest_period.py`):** Exposes `find_cheapest_period(intervals, window_start, window_end, duration)` with no dependency on Home Assistant runtime, network I/O, or `pynordpool`.  
* **Unchanged Core Components:** `coordinator.py`, `sensor.py`, `entity.py`, and `config_flow.py` remain untouched in the GA3 baseline and across the `assignment-04` commits (`eb058deb2dd..f2dae7df65e`), and PR \#3 (QS1/QS2 evaluation) likewise introduces no production code changes.

#### **Calculation Algorithm**

* **Window Filtering & Contiguity:** Normalizes interval and window bounds to UTC via `_as_utc`, sorts intervals by `start`, raises `CheapestPeriodError` if consecutive intervals overlap (`current.start < previous.end`), filters to intervals wholly within `[window_start, window_end]` (`window_start <= interval.start` and `interval.end <= window_end`), and stops extending a candidate run as soon as a gap (`interval.start != end`) or duration overshoot (`interval.end - first.start > duration`) occurs.  
* **Duration-Weighted Mean & Tie-Breaking:** Computes exact duration weights `(interval.end - interval.start) / duration` across contiguous intervals whose combined span equals `duration` (supporting arbitrary interval lengths, cross-midnight windows, and DST transitions), sums weighted prices with `math.fsum`, and updates the best period only on strict improvement (`average < best.average_price`) so ties keep the earliest period.  
* **Explicit Failure Handling:** Raises `CheapestPeriodError` for invalid interval/window/duration parameters, overlapping intervals, or when no contiguous sequence of complete intervals within the window matches the exact requested `duration`.

#### **Key Design Decisions & Code Comments**

* **Fresh Client Retrieval vs. Coordinator Data (ADR):** Following the GA3 ADR (Option A), the action fetches prices on demand via `client.async_get_delivery_period()` rather than reading coordinator-held data. This avoids restricting queries to coordinator coverage and keeps the calculator independently testable with synthetic data, at the cost of extra retrieval overhead, upstream API/availability risk, and potential snapshot differences from sensor entities.  
* **Evolvability Boundary Notes (QS1 & QS2 in PR \#3):** `cheapest_period.py` remains an isolated pure calculator across `assignment-04` (`f2dae7df65e`) and continues to support 30-minute synthetic intervals and negative prices with zero production changes (Supported), while alternative strategy selection remains demonstrated in test experiments (Partly supported) and full selectable strategy support would still require calculation-contract and service-interface extensions.  
* **Targeted Docstrings & Comments:** Module, class, and function docstrings in `cheapest_period.py` document the contract and inputs/outputs, while `services.py` handles error translation and validation boundaries; inline comments for non-obvious edge cases (such as `window_end - timedelta(microseconds=1)` or gap/overlap handling) are kept minimal and can be expanded where needed.

### **Step 4: Running Feature, Tests and Demonstration**

#### Environment & Running the Feature

* ### Development Environment: Open `/workspaces/core` on the `assignment-04` branch (`f2dae7df65e`, built on `eb058deb2dd`), confirm a clean working tree (`git status --short`), and activate the virtual environment (`source /home/vscode/.local/ha-venv/bin/activate`) so commands run using `/home/vscode/.local/ha-venv/bin/pytest`, `/home/vscode/.local/ha-venv/bin/ruff`, and the repository Python tooling from `/workspaces/core`.

* ### Invoking the Feature: Run `nordpool.get_cheapest_period` in Home Assistant via Developer Tools → Actions (or an automation/script) with the configured entry, date/window parameters (`window_start`, `window_end`), a single `area`, and `duration_minutes` (returning a service response), or open the Electricity price planner panel (`nordpool-planner`) from the Home Assistant sidebar (`planner_panel.py` / `planner_assets/panel.js`), which invokes `get_cheapest_period` for recommendations.

#### Running Automated Tests & Quality Checks

* ### Calculator & Focused Action Tests: Run calculator tests (`pytest tests/components/nordpool/test_cheapest_period.py -q`), action tests (`pytest tests/components/nordpool/test_services.py -q`), and related integration/coordinator tests (`pytest tests/components/nordpool/test_init.py tests/components/nordpool/test_coordinator.py -q`).

* ### Component Regression Suite: Run the Nord Pool component test suite (`pytest tests/components/nordpool -q`, `110 passed`, `111 snapshots passed` in \~4.22s with no failures or unrelated/environment issues) and coverage (`pytest tests/components/nordpool --cov=homeassistant.components.nordpool --cov-report term-missing -q`, `99%` total coverage across `572` statements with `7` missed lines).

* ### Lint, Formatting & Translations: Run `ruff check homeassistant/components/nordpool tests/components/nordpool` (`All checks passed!`), `ruff format --check homeassistant/components/nordpool tests/components/nordpool` (`21 files already formatted`), and `python -m script.translations develop --integration nordpool` (or `python -m script.translations develop`) to verify lint rules, formatting, and translation strings.

#### Running the Local Demonstration

* ### Local Demo Workflow: With `/home/vscode/.local/ha-venv/bin/activate` sourced in `/workspaces/core`, either run Home Assistant (`hass -c <config_dir>`) with the `nordpool` integration configured and `frontend` enabled to open the Electricity price planner panel (`/nordpool-planner`) from the sidebar, or serve the `planner_assets/` bundle (including `/demo.js`) in a local/standalone demo environment.

* ### Demo Data Source: The local/offline demonstration uses recorded/fixture price data (`Offline demo · Recorded SE3 prices` in `planner_assets/app.js` for the available `recordedDate`, rather than live Nord Pool retrieval), while running inside Home Assistant uses the configured `nordpool` integration / live prices so external data availability does not block local verification.

### 

### 

### **Step 5: Dashboard and Home Assistant Action Relationship**

#### **Relationship Between Dashboard/UI and `nordpool.get_cheapest_period`**

* **Core Backend Action:** `nordpool.get_cheapest_period` is the authoritative response-only (`SupportsResponse.ONLY`) Home Assistant action registered in `services.py` that performs price retrieval, window/duration and single-area validation, and cheapest-period calculation. When running inside Home Assistant, the frontend panel (`planner_assets/panel.js`) invokes `this.callAction('get_cheapest_period', payload)` to request cheapest-period recommendations and renders the returned results or surfaces errors in the UI rather than re-implementing backend calculation logic.  
* **Dashboard/Visualization Role:** In GA3, UI metadata (`services.yaml` and `strings.json`) was included while dashboard work remained part of GA4. The planner UI (`planner_panel.py` registers `nordpool-planner` at `/nordpool-planner` with sidebar title `"Electricity price planner"` once `frontend` is ready, backed by `planner_assets/index.html`, `panel.js`, `app.js`, and `style.css`) works both integrated inside Home Assistant as a sidebar panel and in a local/offline demo setup (loading `/demo.js` in `planner_assets/index.html`), exposing controls for `duration` (`15`–`1,440` minutes in `15`\-minute steps), `date`, optional search window (`#limit-to-window` / `#window-fields`), and `#display-timezone` (`Europe/Stockholm` by default) alongside price bars, search-window shading (`#shade` / `#window-key`), and recommended period highlights (`#chart-duration` / `#chart-times`).

#### **Live vs. Synthetic Price Data in the Demonstration**

* **Data Source Transparency:** Any user interface or local demonstration must clearly state whether price values come from live Nord Pool / Home Assistant retrieval or from recorded/fixture data. In `planner_assets/app.js`, `api.settings()` returns `{live, recorded_date}` and updates `#source` to `Live Nord Pool · SE3` when live or `Offline demo · Recorded SE3 prices` in offline mode, explicitly noting that recorded demo prices apply only to the available `recordedDate`.  
* **Fallback & Reliability:** Separating calculation logic from presentation ensures demonstration visuals remain predictable even when external or live price feeds are unavailable. When live Nord Pool retrieval or Home Assistant connectivity is unavailable, the local/offline demo relies on recorded/fixture price data (`recordedDate` / `Offline demo · Recorded SE3 prices`) so UI interactions and cheapest-period views can still be verified locally, with the limitation that recorded/fixture prices represent a fixed recorded dataset rather than live market feeds.

### 

### 

### 

### 

### 

### **Step 6: Changes Since GA3, Known Limitations and Deferred Work**

#### **Changes Since GA3**

* **Baseline & Revision References:** The GA3 baseline started from upstream `f23e2bd8b501c2f9d00072def64404839e37dbbd` and GA2 commit `dc3a0064435d08c795dec956ce0cbf98954b14b4`, with the GA3 submission recorded at commit `e663de47158bbc3e75233dc7ebd2734d8bcaf15b`. GA4 work is on branch `assignment-04` at commit `f2dae7df65e` (built on `eb058deb2dd`), with final submission/PR tracking aligned to this branch state.  
* **Completed GA3 Scope vs. GA4 Updates:** GA3 delivered the `nordpool.get_cheapest_period` action adapter, pure calculator, initial slice (AC1, AC2, AC6), and passing baseline tests (`94 passed`, `111 snapshots` on commit `8fd064064cf`). GA4 expands cheapest-period selection with optional search window bounds (`window_start` and `window_end` validated against `MAX_WINDOW_DAYS = 2`, `window_end > window_start`, and sufficient duration inside the window), contiguous interval requirement handling across missing/unavailable prices, gaps/overlaps, cross-midnight and DST-aware interval handling (`NORDPOOL_TIMEZONE`), and unpublished/incomplete price data handling, alongside the **Electricity price planner** panel (`planner_panel.py` and `planner_assets/`).  
* **Architectural & Quality Evolution:** In GA4 PR \#3 (QS1 & QS2 evaluation), two test files were added (`test_cheapest_period.py` with `qs1-half-hour-negative-prices` and `test_calculation_strategy.py` with `test_power_profile_strategy_experiment`), with `69` relevant tests, `6` snapshots, and Ruff lint/formatting passing without modifying production code or existing action/sensor tests: QS1 is Supported for 30-minute negative-price intervals, whereas QS2 is Partly supported as an isolated strategy experiment. Across the GA4 `assignment-04` branch (`f2dae7df65e`), frontend panel registration (`async_register_planner_panel` in `planner_panel.py` wired via `async_when_setup(hass, "frontend", ...)` in `__init__.py`) and `planner_assets/` (`index.html`, `panel.js`, `app.js`, `style.css`) are separated from the backend calculation logic in `cheapest_period.py` and action registration in `services.py`.

#### **Known Limitations**

* **Retrieval & Snapshot Trade-Offs:** Because `services.py` uses fresh client retrieval (`client.async_get_delivery_period()`), execution depends on upstream availability and may reflect a different price snapshot than coordinator-backed sensor entities. In addition, `get_cheapest_period` requires a single validated `area` (`len(areas) == 1`, raising `ServiceValidationError` with `single_area_required` otherwise), enforces `MAX_WINDOW_DAYS = 2` for time windows, and in standalone/offline planner mode (`planner_assets/app.js`) recorded demo prices apply only to a fixed `recordedDate` rather than live market feeds.  
* **Test, Coverage & Verification Gaps:** In GA3, statement coverage reached `98%` across `533` statements (with branch coverage not reported and missing lines at `cheapest_period.py:68` and `services.py:57,216`), and two of five mutation cases survived (removing the duration upper-bound check and disabling the overlap guard). On `assignment-04` (`f2dae7df65e`), the Nord Pool component suite passes (`110 passed`, `111 snapshots passed`) with `99%` total statement coverage across `572` statements and `7` missed lines (`cheapest_period.py:68` on the `PriceInterval` type guard, `coordinator.py:150, 173, 268`, `sensor.py:39-40`, and `services.py:62` during area normalization/validation), while branch coverage and any mutation re-run on the final GA4 commit remain unverified in the latest test run.

#### **Deferred and Unfinished Work**

* **Intentionally Deferred Non-Core Items:** Full selectable calculation-strategy support across the calculation contract and service interface (beyond PR \#3's isolated test experiment), multi-area cheapest-period aggregation, and non-core UI/polish items outside agreed acceptance criteria remain deferred or unfinished. Keeping those items out of the core delivery avoids over-complicating the `SupportsResponse.ONLY` service schema and keeps the `assignment-04` release focused on validated single-area cheapest-period calculation, window/edge-case handling, and the **Electricity price planner** panel.

### 

  ### **Step 7: Reproducibility Verification**

  #### **Clean Environment Setup Checklist**

* **Documented Prerequisites:** Start from `/workspaces/core` with branch `assignment-04` checked out at revision `f2dae7df65e` (built on `eb058deb2dd`), verify a clean working tree (`git status --short`), and activate the virtual environment (`source /home/vscode/.local/ha-venv/bin/activate`) so `pytest`, `ruff`, and repository scripts run from the expected interpreter without relying on unrecorded global packages.  
* **No Hidden Local Assumptions:** Instructions do not rely on unstated local files, pre-existing manual edits, or live external Nord Pool network access for local verification; any missing/invalid inputs or unavailable upstream data surface explicit validation/service errors or fall back to recorded/fixture data (`Offline demo · Recorded SE3 prices` in `planner_assets/app.js` for `recordedDate`) when running in offline/local demonstration mode.

  #### **Demonstration & Verification Steps**

* **Feature & Action Check:** Verify that `nordpool.get_cheapest_period` (`SupportsResponse.ONLY` in `services.py`) can be invoked with valid parameters (`date`, optional `window_start`/`window_end`, single `area`, and `duration_minutes`) to return structured cheapest-period results, and raises explicit validation/service errors on invalid inputs (such as non-positive or out-of-window `duration_minutes`, `window_end <= window_start`, windows exceeding `MAX_WINDOW_DAYS = 2`, or multiple/invalid areas). Also verify the **Electricity price planner** panel (`nordpool-planner` at `/nordpool-planner` via `planner_panel.py`, or local/standalone `planner_assets/` with `/demo.js`) renders inputs (`duration`, `date`, `#limit-to-window` / `#window-fields`, `#display-timezone`), price intervals, window shading, and recommended period highlights.  
* **Automated Test & Quality Check:** Re-run the documented test and quality commands from `/workspaces/core` with `/home/vscode/.local/ha-venv/bin/activate` active:  
  * `pytest tests/components/nordpool -q` (expected: `110 passed`, `111 snapshots passed`)  
  * `pytest tests/components/nordpool --cov=homeassistant.components.nordpool --cov-report term-missing -q` (expected: `99%` coverage across `572` statements, `7` missed lines)  
  * `ruff check homeassistant/components/nordpool tests/components/nordpool` and `ruff format --check homeassistant/components/nordpool tests/components/nordpool` (expected: all checks and formatting pass)  
  * `python -m script.translations develop --integration nordpool` (expected: `Generating translations for nordpool` without errors)

  #### **Verification Record**

* **Environment & Outcome Summary:** Verified on `2026-12-07` on branch `assignment-04` at commit `f2dae7df65e` (built on `eb058deb2dd`) in `/workspaces/core` using `/home/vscode/.local/ha-venv/bin/activate` with a clean working tree and no undocumented steps required for the test suite (`110 passed`, `111 snapshots passed`, `99%` coverage), Ruff checks, translation generation (`Generating translations for nordpool`), and offline/recorded fixture demonstration (`planner_assets/app.js`). Remaining caveats are that live external Nord Pool market calls and a full Home Assistant runtime (`hass -c <config_dir>`) depend on external/runtime availability, while branch coverage and a final mutation re-run on `f2dae7df65e` were not re-executed in the latest pass.

