interface CapabilityLayer {
  Name?: string;
  Layer?: CapabilityLayer | CapabilityLayer[];
}

/** Every `<Name>` in a WMS capabilities layer tree. */
function namesIn(layer: CapabilityLayer | CapabilityLayer[] | undefined, into: Set<string>): Set<string> {
  if (Array.isArray(layer)) {
    layer.forEach((child) => namesIn(child, into));
  } else if (layer) {
    if (layer.Name) {
      into.add(layer.Name);
    }
    namesIn(layer.Layer, into);
  }
  return into;
}

/**
 * Splits layer names into those the capabilities publish and those they do not (#568).
 * An ArcGIS group ID, for example, has no `<Name>` and makes api-sitna throw.
 */
export function splitPublishedWmsNames(
  capabilityRoot: CapabilityLayer | CapabilityLayer[] | undefined,
  names: string[]
): { published: string[]; missing: string[] } {
  const known = namesIn(capabilityRoot, new Set());
  return {
    published: names.filter((name) => known.has(name)),
    missing: names.filter((name) => !known.has(name))
  };
}
