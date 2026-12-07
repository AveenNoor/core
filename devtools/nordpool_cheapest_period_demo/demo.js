import {mountPlanner} from '/app.js';

async function request(path, options) {
  const response = await fetch('/api/planner' + path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The planner could not complete the request.');
  return body;
}

mountPlanner(document, {
  settings: () => request(''),
  prices: (date, signal) => request('/prices?date=' + encodeURIComponent(date), {signal}),
  recommendation: (payload, signal) => request('/recommendation', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
    signal,
  }),
});
