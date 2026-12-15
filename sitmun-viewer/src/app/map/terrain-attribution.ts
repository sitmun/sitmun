/** The part of a SITNA map that adds and removes data attributions. */
export interface AttributionEvents {
  on(event: string, handler: (event: { view?: number }) => void): unknown;
  trigger(event: string, data: unknown): unknown;
}

// SITNA Consts.event.VIEWCHANGE, TERRAINPROVIDERADD and TERRAINPROVIDERREMOVE.
const VIEW_CHANGE = 'viewchange.tc';
const ADD = 'terrainprovideradd.tc';
const REMOVE = 'terrainproviderremove.tc';
// SITNA Consts.view: the flat map and the 3D view. Printing, 2, changes nothing.
const FLAT = 0;
const THREED = 1;

/**
 * Shows `name` among the data attributions of SITNA's attribution control while the 3D view is
 * open. SITNA 4.10 shows a terrain's own `attributions` only when the view has no fallback
 * terrains, and removes Cesium's credits, so the terrain is credited through the control's own
 * terrain events.
 */
export function showTerrainAttribution(
  map: AttributionEvents,
  name: string
): void {
  const terrain = { getAttribution: () => ({ name }) };
  map.on(VIEW_CHANGE, (event) => {
    if (event.view === THREED) {
      map.trigger(ADD, { terrainProvider: terrain });
    } else if (event.view === FLAT) {
      map.trigger(REMOVE, { terrainProvider: terrain });
    }
  });
}
