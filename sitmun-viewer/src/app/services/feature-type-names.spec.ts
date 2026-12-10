import { wfsFeatureTypeOptions } from './feature-type-names';

describe('wfsFeatureTypeOptions', () => {
  it('splits a prefixed feature type into the SITNA featureNS and featureType', () => {
    expect(wfsFeatureTypeOptions('catalunya:municipis')).toEqual({
      featureNS: 'catalunya',
      featureType: 'municipis'
    });
  });

  it('keeps an unprefixed feature type as it is', () => {
    expect(wfsFeatureTypeOptions('parcels')).toEqual({
      featureType: 'parcels'
    });
  });
});
