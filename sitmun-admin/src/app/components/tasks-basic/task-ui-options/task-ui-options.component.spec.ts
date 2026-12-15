import { geographicWarning, recordLabel, recordWarning } from './task-ui-options.component';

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

describe('warning of a picked record', () => {
  const MISSING = 'entity.task.option.threedBaseLayer.missing';
  const layers = [{ id: 1, name: 'Ortho' }, { id: 2, name: 'Topo', warning: 'topo.warning' }];

  it('warns that a stored record is not among the loaded ones', () => {
    expect(recordWarning(layers, 99, MISSING)).toBe(MISSING);
    expect(recordWarning([], 99, MISSING)).toBe(MISSING);
  });

  it('shows a record that no longer exists by its stored name, with the warning', () => {
    expect(recordLabel(layers, 'Old ortho', 99)).toBe('Old ortho');
    expect(recordWarning(layers, 99, MISSING)).toBe(MISSING);
    expect(recordLabel(layers, undefined, 99)).toBe('#99');
    expect(recordLabel(layers, 'Old ortho', 1)).toBe('Ortho');
  });

  it('tells a record that exists but cannot be named from one that no longer exists', () => {
    const UNSUITABLE = 'entity.task.option.threedBaseLayer.unsuitable';
    const others = { ids: new Set([50]), warning: UNSUITABLE };
    expect(recordWarning(layers, 50, MISSING, others)).toBe(UNSUITABLE);
    expect(recordWarning(layers, 99, MISSING, others)).toBe(MISSING);
    expect(recordWarning(layers, 2, MISSING, others)).toBe('topo.warning');
  });

  it('gives the warning of a loaded record, if it has one', () => {
    expect(recordWarning(layers, 1, MISSING)).toBeUndefined();
    expect(recordWarning(layers, 2, MISSING)).toBe('topo.warning');
  });

  it('does not warn before the records load, nor for no record or typed text', () => {
    expect(recordWarning(undefined, 99, MISSING)).toBeUndefined();
    expect(recordWarning(layers, null, MISSING)).toBeUndefined();
    expect(recordWarning(layers, 'ort', MISSING)).toBeUndefined();
  });
});
