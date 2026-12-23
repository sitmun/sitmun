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

  it('counts a workspace-qualified name as published when the workspace service lists its local part', () => {
    expect(splitPublishedWmsNames({ Layer: { Name: 'zones' } }, ['menorca:zones', 'menorca:roads'])).toEqual({
      published: ['menorca:zones'],
      missing: ['menorca:roads']
    });
  });

  it('reports every name when there are no capabilities', () => {
    expect(splitPublishedWmsNames(undefined, ['1'])).toEqual({ published: [], missing: ['1'] });
  });
});
