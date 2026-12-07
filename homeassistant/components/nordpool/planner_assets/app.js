export function mountPlanner(root, api) {
  const $ = id => root.getElementById(id);
  const MINUTE = 60_000;
  const DAY = 1440 * MINUTE;
  const zone = 'Europe/Stockholm';
  const dateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: zone});
  const wallFormat = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const priceFormat = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 5, minimumFractionDigits: 2});
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const makeTimeFormat = timeZone => new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  let displayZone = zone;
  let timeFormat = makeTimeFormat(displayZone);
  let displayDateFormat = dateFormat;
  const formatTime = instant => timeFormat.format(instant);

  let view = 'day';
  let search;
  let intervals = [];
  let best;
  let live;
  let recordedDate;
  let chartError = '';
  let priceRequest;
  let pendingPrices;
  let emptyPrices = false;
  let recommendationRequest;
  let durationTimer;

  function stockholmInstant(date, time) {
    if (!date || !time) throw new Error('Enter both window times.');
    const wall = Date.parse(date + 'T' + time + ':00Z');
    // Find the UTC candidates on either side of a daylight-saving transition.
    const offsets = new Set([wall - DAY, wall + DAY].map(instant =>
      Date.parse(wallFormat.format(instant).replace(' ', 'T') + ':00Z') - instant
    ));
    const candidates = [...offsets].map(offset => wall - offset)
      .filter(instant => wallFormat.format(instant) === date + ' ' + time);
    if (candidates.length !== 1) {
      throw new Error('Choose a time outside the skipped or repeated daylight-saving hour.');
    }
    return candidates[0];
  }

  function readSearch() {
    const date = $('date').value;
    const limited = $('limit-to-window').checked;
    const start = $('start').value;
    const end = $('end').value === '00:00' ? '24:00' : $('end').value;
    $('settings-summary').textContent = limited ? (start && end ? start + '–' + end : 'Time limit') : 'Full-day search';
    return {date, limited, start, end};
  }

  function formatResultTime(instant) {
    const date = displayDateFormat.format(instant);
    const time = formatTime(instant);
    return date === search.date ? time : date + ' ' + time;
  }

  function nextDate(date) {
    return new Date(Date.parse(date + 'T00:00:00Z') + DAY).toISOString().slice(0, 10);
  }

  function formatChartRange(start, end) {
    const finish = formatTime(end);
    const crossesDate = displayDateFormat.format(start) !== displayDateFormat.format(end);
    const endLabel = !crossesDate ? finish
      : displayZone === zone && finish === '00:00' ? '24:00'
      : finish + ' (next day)';
    return formatTime(start) + '–' + endLabel;
  }

  function showResult(message = '', error = false) {
    $('result').hidden = !best;
    $('result-status').hidden = Boolean(best);
    $('result-status').textContent = message;
    $('result-status').classList.toggle('error', error);
    if (!best) {
      for (const id of ['result-time', 'result-finish', 'result-price', 'result-scope', 'result-appliance']) {
        $(id).textContent = '';
      }
      return;
    }
    const appliance = $('appliance');
    const label = appliance.value && appliance.value !== 'custom' ? appliance.selectedOptions[0].text + ' · ' : '';
    $('result-time').textContent = formatResultTime(best.start);
    $('result-finish').textContent = displayZone === zone && formatTime(best.end) === '00:00'
      ? 'Midnight'
      : formatResultTime(best.end);
    $('result-price').textContent = priceFormat.format(best.average_price) + ' ' + best.unit;
    $('result-appliance').textContent = label + best.minutes + ' min';
    $('result-scope').textContent = search.limited
      ? 'Delivery date ' + search.date + ' · Lowest average price within ' + search.start + '–' + search.end + ' (Europe/Stockholm)'
      : 'Delivery date ' + search.date + ' · Lowest average price for the full day';
  }

  function markBand(element, start, end, from, to) {
    const left = Math.max(start, from);
    const right = Math.min(end, to);
    element.hidden = !(right > left);
    if (!element.hidden) {
      element.style.left = (left - from) / (to - from) * 100 + '%';
      element.style.width = (right - left) / (to - from) * 100 + '%';
    }
  }

  function chartBounds() {
    const first = stockholmInstant(search.date, '00:00');
    const last = stockholmInstant(nextDate(search.date), '00:00');
    if (view === 'day') return [first, last];
    const hasWindow = search.windowEnd > search.windowStart;
    const start = hasWindow ? search.windowStart : (best?.start ?? first);
    const end = hasWindow ? search.windowEnd : (best?.end ?? first + 120 * MINUTE);
    const step = 30 * MINUTE;
    const from = Math.min(Math.floor(start / step) * step, last - 120 * MINUTE);
    return [from, Math.min(last, Math.max(from + 120 * MINUTE, Math.ceil(end / step) * step))];
  }

  function noPricesMessage() {
    if (!live) {
      return 'Recorded demo prices are available only for ' + recordedDate
        + '. Open the Electricity price planner in Home Assistant for live prices.';
    }
    if (search.date > dateFormat.format(Date.now())) {
      return 'Nord Pool has not published prices for this date yet. Try again after the day-ahead prices are published.';
    }
    return 'Nord Pool returned no prices for this delivery date.';
  }

  function showChart() {
    const hasData = intervals.length > 0;
    $('chart-result').hidden = !best;
    $('chart-duration').textContent = best ? 'Recommended run · ' + best.minutes + ' min' : '';
    $('chart-times').textContent = best ? formatChartRange(best.start, best.end) : '';
    $('figure').hidden = $('legend').hidden = !hasData;
    $('empty').hidden = hasData;
    $('empty').textContent = chartError || noPricesMessage();
    $('near').disabled = $('day').disabled = !hasData;
    $('near').setAttribute('aria-pressed', view === 'near');
    $('day').setAttribute('aria-pressed', view === 'day');
    $('inspection').textContent = '';
    if (!hasData) return;

    const [from, to] = chartBounds();
    const span = to - from;
    const x = instant => (instant - from) / span * 100;
    const visible = intervals.filter(interval => interval.start >= from && interval.end <= to);
    const low = Math.min(0, ...visible.map(interval => interval.price));
    const high = Math.max(0, ...visible.map(interval => interval.price));
    const step = Math.max(0.1, Math.ceil((high - low) / 5 * 10) / 10);
    const bottom = Math.floor(low / step) * step;
    const top = Math.max(step, Math.ceil(high / step) * step);
    const y = price => (price - bottom) / (top - bottom) * 100;
    markBand($('cheapest-range'), best?.start, best?.end, from, to);
    markBand($('shade'), search.windowStart, search.windowEnd, from, to);
    $('window-key').hidden = $('shade').hidden;
    $('slot-key').hidden = $('cheapest-range').hidden;

    $('grid').replaceChildren();
    for (let level = bottom + step; level <= top + 1e-8; level += step) {
      const tick = document.createElement('div');
      tick.className = 'tick';
      tick.style.bottom = y(level) + '%';
      const label = document.createElement('span');
      label.textContent = level.toFixed(1);
      tick.append(label);
      $('grid').append(tick);
    }
    $('axis').replaceChildren();
    const tickStep = [30, 60, 120, 180, 240, 360].map(n => n * MINUTE).find(n => n >= span / 5);
    const ticks = [from];
    for (let instant = from + tickStep; instant <= to - tickStep / 2; instant += tickStep) ticks.push(instant);
    for (const instant of [...ticks, to]) {
      const tick = document.createElement('span');
      tick.textContent = displayZone === zone && instant === to && formatTime(instant) === '00:00'
        ? '24:00'
        : formatTime(instant);
      tick.style.left = x(instant) + '%';
      $('axis').append(tick);
    }
    const preferred = visible.findIndex(interval => interval.start === best?.start);
    const buttons = visible.map(({start, end, price}, index) => {
      const active = best && start >= best.start && end <= best.end;
      const description = 'Bar price · ' + formatTime(start) + '–' + formatTime(end) + ' · ' + priceFormat.format(price) + ' SEK/kWh';
      const bar = document.createElement('button');
      bar.type = 'button';
      bar.className = 'bar' + (active ? ' active' : '');
      bar.style.setProperty('--left', 'calc(' + x(start) + '% + 0.5px)');
      bar.style.setProperty('--width', 'max(1px, calc(' + (x(end) - x(start)) + '% - 1px))');
      bar.style.setProperty('--bottom', Math.min(y(price), y(0)) + '%');
      bar.style.setProperty('--height', 'max(2px, ' + Math.abs(y(price) - y(0)) + '%)');
      bar.setAttribute('aria-label', description + (active ? ', recommended period' : ''));
      bar.tabIndex = index === Math.max(0, preferred) ? 0 : -1;
      const inspect = () => { $('inspection').textContent = description; };
      const clear = () => {
        if ($('inspection').textContent === description) $('inspection').textContent = '';
      };
      for (const event of ['focus', 'pointerenter', 'click']) bar.addEventListener(event, inspect);
      bar.addEventListener('pointerleave', () => {
        if (root.activeElement !== bar) clear();
      });
      bar.addEventListener('blur', clear);
      bar.addEventListener('keydown', event => {
        const offset = {ArrowLeft: -1, ArrowRight: 1}[event.key];
        if (!offset) return;
        event.preventDefault();
        const next = buttons[index + offset];
        if (next) {
          bar.tabIndex = -1;
          next.tabIndex = 0;
          next.focus();
        }
      });
      return bar;
    });
    $('bars').classList.toggle('has-selection', Boolean(best));
    $('bars').replaceChildren(...buttons);
  }

  async function loadPrices() {
    priceRequest?.abort();
    const controller = new AbortController();
    priceRequest = controller;
    intervals = [];
    emptyPrices = false;
    chartError = 'Loading prices…';
    showChart();
    try {
      const prices = await api.prices(search.date, controller.signal);
      if (controller.signal.aborted) return;
      intervals = prices.map(({start, end, price}) => ({start: Date.parse(start), end: Date.parse(end), price}))
        .sort((a, b) => a.start - b.start);
      emptyPrices = !intervals.length;
      chartError = '';
    } catch (error) {
      if (controller.signal.aborted) return;
      chartError = error.message;
    }
    showChart();
  }

  async function updateRecommendation(closeSettings = false) {
    recommendationRequest?.abort();
    const controller = new AbortController();
    recommendationRequest = controller;
    const duration = $('duration');
    const valid = duration.validity.valid;
    duration.setAttribute('aria-invalid', !valid);
    $('duration-error').hidden = valid;
    $('duration-error').textContent = valid ? '' : 'Enter a run time from 15 to 1,440 minutes in 15-minute steps.';
    best = undefined;
    showResult(valid ? 'Finding the lowest-cost period…' : 'Enter a valid run time to see a recommendation.');
    showChart();
    if (!valid) return;

    try {
      if (!search.date) throw new Error('Choose a date.');
      const payload = {date: search.date, duration_minutes: duration.valueAsNumber};
      if (search.limited) {
        search.windowStart = stockholmInstant(search.date, search.start);
        search.windowEnd = search.end === '24:00'
          ? stockholmInstant(nextDate(search.date), '00:00')
          : stockholmInstant(search.date, search.end);
        if (search.windowEnd <= search.windowStart) {
          throw new Error('Enter an end time after the start time.');
        }
        payload.window_start = new Date(search.windowStart).toISOString();
        payload.window_end = new Date(search.windowEnd).toISOString();
        if (search.windowEnd - search.windowStart < payload.duration_minutes * MINUTE) {
          throw new Error('The run time is longer than the search window. Shorten the run or widen the window.');
        }
      }
      showChart();
      await pendingPrices;
      if (controller.signal.aborted) return;
      if (emptyPrices) {
        showResult(noPricesMessage());
        return;
      }
      const response = await api.recommendation(payload, controller.signal);
      if (controller.signal.aborted) return;
      const start = Date.parse(response.start);
      const end = Date.parse(response.end);
      best = {...response, start, end, minutes: (end - start) / MINUTE};
      showResult();
      if (closeSettings) {
        $('settings').open = false;
        $('settings').querySelector('summary').focus();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      showResult(error.translation_key === 'no_cheapest_period'
        ? 'No continuous period with available prices fits this run time. Shorten the run or widen the window to include complete price intervals.'
        : error.message, true);
    }
    showChart();
  }

  async function init() {
    $('result').hidden = true;
    $('figure').hidden = $('legend').hidden = true;
    ({live, recorded_date: recordedDate} = await api.settings());
    $('source').textContent = live ? 'Live Nord Pool · SE3' : 'Offline demo · Recorded SE3 prices';
    $('date').value = live ? dateFormat.format(Date.now()) : recordedDate;
    search = readSearch();
    $('appliance').addEventListener('change', event => {
      clearTimeout(durationTimer);
      const minutes = event.target.selectedOptions[0].dataset.minutes;
      if (minutes) $('duration').value = minutes;
      updateRecommendation();
    });
    $('duration').addEventListener('input', () => {
      clearTimeout(durationTimer);
      recommendationRequest?.abort();
      best = undefined;
      showResult('Updating run time…');
      showChart();
      durationTimer = setTimeout(updateRecommendation, 250);
    });
    $('limit-to-window').addEventListener('change', event => {
      $('window-fields').hidden = !event.target.checked;
    });
    $('display-timezone').addEventListener('change', event => {
      displayZone = event.target.value === 'local' ? localZone : event.target.value;
      timeFormat = makeTimeFormat(displayZone);
      displayDateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: displayZone});
      $('chart-timezone').textContent = displayZone;
      if (best) showResult();
      showChart();
    });
    $('search').addEventListener('submit', event => {
      event.preventDefault();
      clearTimeout(durationTimer);
      const previousDate = search.date;
      search = readSearch();
      view = search.limited ? 'near' : 'day';
      if (search.date !== previousDate || !intervals.length) pendingPrices = loadPrices();
      updateRecommendation(true);
    });
    for (const range of ['near', 'day']) {
      $(range).addEventListener('click', () => {
        view = range;
        showChart();
      });
    }
    pendingPrices = loadPrices();
    await updateRecommendation();
  }

  init().catch(error => showResult(error.message, true));
}
