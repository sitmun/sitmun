import { showTerrainAttribution } from './terrain-attribution';

describe('showTerrainAttribution', () => {
  const fakeMap = () => {
    const handlers = new Map<string, (event: { view?: number }) => void>();
    const triggered: { event: string; name: string }[] = [];
    return {
      triggered,
      changeView: (view: number) => handlers.get('viewchange.tc')?.({ view }),
      on: (event: string, handler: (event: { view?: number }) => void) =>
        handlers.set(event, handler),
      trigger: (
        event: string,
        data: { terrainProvider: { getAttribution: () => { name: string } } }
      ) =>
        triggered.push({
          event,
          name: data.terrainProvider.getAttribution().name
        })
    };
  };

  it('adds the attribution when the 3D view opens and removes it when the flat map returns', () => {
    const map = fakeMap();
    showTerrainAttribution(map, 'CC BY 4.0 scne.es');
    expect(map.triggered).toEqual([]);

    // SITNA Consts.view: THREED 1, PRINTING 2, DEFAULT 0.
    map.changeView(1);
    map.changeView(2);
    map.changeView(0);

    expect(map.triggered).toEqual([
      { event: 'terrainprovideradd.tc', name: 'CC BY 4.0 scne.es' },
      { event: 'terrainproviderremove.tc', name: 'CC BY 4.0 scne.es' }
    ]);
  });
});
