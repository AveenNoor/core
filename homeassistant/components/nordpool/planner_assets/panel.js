import {mountPlanner} from './app.js';

class NordPoolPlanner extends HTMLElement {
  set hass(value) {
    this._hass = value;
    this.start();
  }

  connectedCallback() {
    this.start();
  }

  async start() {
    if (!this.isConnected || !this._hass || this.shadowRoot) return;
    const root = this.attachShadow({mode: 'open'});
    try {
      const response = await fetch(new URL('./index.html', import.meta.url));
      if (!response.ok) throw new Error('Unable to load the electricity price planner.');
      const content = new DOMParser().parseFromString(await response.text(), 'text/html');
      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = new URL('./style.css', import.meta.url).href;
      const header = content.querySelector('header');
      const menu = document.createElement('button');
      menu.className = 'planner-menu';
      menu.type = 'button';
      menu.setAttribute('aria-label', 'Toggle Home Assistant menu');
      menu.textContent = '☰';
      menu.addEventListener('click', () => {
        this.dispatchEvent(new Event('hass-toggle-menu', {bubbles: true, composed: true}));
      });
      header.querySelector('.brand').prepend(menu);
      root.append(stylesheet, header, content.querySelector('main'));
      mountPlanner(root, {
        settings: async () => ({live: true}),
        prices: async date => {
          const response = await this.callAction('get_prices_for_date', {date});
          return response.SE3
            .filter(interval => interval.price !== null)
            .map(interval => ({...interval, price: interval.price / 1000}));
        },
        recommendation: payload => this.callAction('get_cheapest_period', payload),
      });
    } catch (error) {
      const message = document.createElement('p');
      message.textContent = error.message || 'Unable to load the electricity price planner.';
      root.replaceChildren(message);
    }
  }

  async callAction(service, data) {
    const entries = await this._hass.callWS({type: 'config_entries/get', domain: 'nordpool'});
    const entry = entries.find(entry => entry.state === 'loaded');
    if (!entry) throw new Error('Set up a Nord Pool integration in Home Assistant first.');
    const result = await this._hass.callWS({
      type: 'call_service',
      domain: 'nordpool',
      service,
      service_data: {config_entry: entry.entry_id, areas: ['SE3'], currency: 'SEK', ...data},
      return_response: true,
    });
    return result.response;
  }
}

customElements.define('nordpool-planner', NordPoolPlanner);
