import type { AppCfg } from '@api/model/app-cfg';

import { featureTypeNames } from './feature-type-names';

/** The WFS version a proxied layer's search uses when its service declares none, as the backend check does. */
export const DEFAULT_WFS_VERSION = '2.0.0';

/**
 * The parsed WFS capabilities SITNA reads, in the shape its capabilities worker returns:
 * `version`, `Operations` keyed by request, `FeatureTypes` keyed by name without prefix, `Filters`.
 */
export interface WfsCapabilities {
  version: string;
  Operations: Record<string, { DCP: { HTTP: { Get: { href: string } } } }>;
  FeatureTypes: Record<string, { Name: string; Title: string }>;
  Filters: Record<string, never>;
}

/** The address without its query, so a GetCapabilities URL matches the route it was built from. */
function withoutQuery(url: string): string {
  const index = url.indexOf('?');
  return index < 0 ? url : url.slice(0, index);
}

/**
 * The WFS version SITNA reads for a proxied layer: the service's `VERSION` when it is 1.0.0 or 2.0.0,
 * otherwise 2.0.0. SITNA asks again for 1.0.0 when capabilities say 1.1.0, so they never say it.
 */
export function proxiedWfsVersion(version: string | undefined): string {
  const declared = version?.trim();
  return declared === '1.0.0' || declared === '2.0.0' ? declared : DEFAULT_WFS_VERSION;
}

/**
 * Builds the WFS capabilities of a proxied layer's route, which answers only for that layer and
 * not GetCapabilities: DescribeFeatureType and GetFeature by GET, and the layer's feature types.
 * Returns null when the URL is not the route of a proxied WFS layer in the profile.
 */
export function proxiedWfsCapabilities(capabilitiesUrl: string, context: AppCfg): WfsCapabilities | null {
  const route = withoutQuery(capabilitiesUrl);
  const layer = context.layers?.find((candidate) => candidate.url && withoutQuery(candidate.url) === route);
  const service = layer && context.services?.find((candidate) => candidate.id === layer.service);
  if (!layer?.url || service?.type?.toUpperCase() !== 'WFS') {
    return null;
  }
  const operation = { DCP: { HTTP: { Get: { href: layer.url } } } };
  return {
    version: proxiedWfsVersion(service.parameters?.VERSION),
    Operations: { DescribeFeatureType: operation, GetFeature: operation },
    FeatureTypes: Object.fromEntries(
      featureTypeNames(layer.layers).map((name) => {
        const local = name.slice(name.indexOf(':') + 1);
        return [local, { Name: name, Title: layer.title ?? local }];
      })
    ),
    Filters: {}
  };
}
