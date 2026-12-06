"""Register the electricity price planner with the Home Assistant frontend."""

from pathlib import Path

from homeassistant.components import panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

PANEL_PATH = "nordpool-planner"
ASSET_URL = "/nordpool_planner_static"
ASSET_DIR = Path(__file__).with_name("planner_assets")


async def async_register_planner_panel(hass: HomeAssistant, _component: str) -> None:
    """Expose the bundled planner once the frontend is ready."""
    await hass.http.async_register_static_paths(
        [StaticPathConfig(ASSET_URL, str(ASSET_DIR), cache_headers=False)]
    )
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="nordpool-planner",
        sidebar_title="Electricity price planner",
        sidebar_icon="mdi:lightning-bolt",
        module_url=f"{ASSET_URL}/panel.js",
        embed_iframe=False,
    )
