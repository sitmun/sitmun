export function featureTypeNames(
  names: readonly (string | null | undefined)[] | string | null | undefined
): string[] {
  const list = Array.isArray(names)
    ? names
    : names == null || names === ''
      ? []
      : [names];
  return list
    .map((name) => (typeof name === 'string' ? name.trim() : ''))
    .filter((name) => name !== '');
}

export function featureTypeLayerTitle(
  title: string | undefined,
  featureType: string,
  count: number
): string | undefined {
  if (title == null || count < 2) {
    return title;
  }
  return `${title} (${featureType})`;
}

// As SITNA's own edit layers: the bare name in featureType and its prefix in featureNS. The api-sitna
// patch puts the prefix back in DescribeFeatureType and WFS-T, which the proxy checks by saved name.
export function wfsFeatureTypeOptions(name: string): { featureType: string; featureNS?: string } {
  const colon = name.indexOf(':');
  return colon > 0
    ? { featureNS: name.slice(0, colon), featureType: name.slice(colon + 1) }
    : { featureType: name };
}
