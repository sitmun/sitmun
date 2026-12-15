import { geographicWarning } from './task-ui-options.component';

describe('3D basemap layer warning', () => {
  const NOT_GEOGRAPHIC = 'entity.task.option.threedBaseLayer.notGeographic';
  const UNKNOWN = 'entity.task.option.threedBaseLayer.unknownProjections';

  it('does not warn when the service declares EPSG:4326', () => {
    expect(geographicWarning(['EPSG:25831', 'EPSG:4326'])).toBeUndefined();
    expect(geographicWarning([' epsg:4326 '])).toBeUndefined();
    expect(geographicWarning(['CRS:84'])).toBeUndefined();
  });

  it('warns when the service declares projections without EPSG:4326', () => {
    expect(geographicWarning(['EPSG:25831', 'EPSG:3857'])).toBe(NOT_GEOGRAPHIC);
    expect(geographicWarning(['EPSG:43260'])).toBe(NOT_GEOGRAPHIC);
  });

  it('says it cannot be checked when the service declares no projection', () => {
    expect(geographicWarning([])).toBe(UNKNOWN);
    expect(geographicWarning(null)).toBe(UNKNOWN);
    expect(geographicWarning(undefined)).toBe(UNKNOWN);
  });
});
