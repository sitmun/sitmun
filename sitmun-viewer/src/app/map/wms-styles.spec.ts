import { keepWmsStylesInStep, wmsStyles } from './wms-styles';

describe('wmsStyles', () => {
  it('repeats the style once per layer name', () => {
    expect(wmsStyles(['1', '2'], 'default')).toBe('default,default');
    expect(wmsStyles('a,b,c', 's')).toBe('s,s,s');
  });

  it('gives one empty entry per layer name with no style', () => {
    expect(wmsStyles(['1', '2', '3'])).toBe(',,');
    expect(wmsStyles('1,2', '')).toBe(',');
    expect(wmsStyles(['1'])).toBe('');
  });
});

describe('keepWmsStylesInStep', () => {
  it('rewrites STYLES whenever LAYERS changes', () => {
    const calls: Record<string, unknown>[] = [];
    const layer = {
      wrap: {
        setParams: (params: Record<string, unknown>) => calls.push({ ...params })
      }
    };
    keepWmsStylesInStep(layer, 'default');

    layer.wrap.setParams({ LAYERS: 'group', TRANSPARENT: true });
    layer.wrap.setParams({ TIME: '2026' });

    expect(calls).toEqual([
      { LAYERS: 'group', TRANSPARENT: true, STYLES: 'default' },
      { TIME: '2026' }
    ]);
  });
});
