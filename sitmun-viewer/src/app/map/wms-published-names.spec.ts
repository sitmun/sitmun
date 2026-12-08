import { splitPublishedWmsNames } from './wms-published-names';

describe('splitPublishedWmsNames', () => {
  const root = {
    Layer: [
      { Name: '1' },
      { Layer: [{ Name: '2' }, { Layer: { Name: '3' } }] }
    ]
  };

  it('keeps names found at any depth, in the order given', () => {
    expect(splitPublishedWmsNames(root, ['3', '1', '2'])).toEqual({
      published: ['3', '1', '2'],
      missing: []
    });
  });

  it('reports names the capabilities do not publish', () => {
    expect(splitPublishedWmsNames(root, ['1', '4', '2'])).toEqual({
      published: ['1', '2'],
      missing: ['4']
    });
  });

  it('reports every name when there are no capabilities', () => {
    expect(splitPublishedWmsNames(undefined, ['1'])).toEqual({ published: [], missing: ['1'] });
  });
});
