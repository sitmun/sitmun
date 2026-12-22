interface CapabilityLayer {
  Name?: string;
  Layer?: CapabilityLayer | CapabilityLayer[];
}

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

/** Splits names by whether the capabilities publish them. A workspace's own WMS lists `roads` and also draws `ws:roads`. */
export function splitPublishedWmsNames(
  capabilityRoot: CapabilityLayer | CapabilityLayer[] | undefined,
  names: string[]
): { published: string[]; missing: string[] } {
  const known = namesIn(capabilityRoot, new Set());
  const isPublished = (name: string) => known.has(name) || known.has(name.slice(name.indexOf(':') + 1));
  return {
    published: names.filter(isPublished),
    missing: names.filter((name) => !isPublished(name))
  };
}
