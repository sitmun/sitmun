import { asList, child, recordOf, textOf } from './wfs-capabilities';

export interface WmtsStyleRow {
  name: string;
  title: string;
  description: string;
  defaultStyle: boolean;
  legendURL?: { format: string; onlineResource: string };
}

export interface WmtsLayerRow {
  name: string;
  description: string;
  layers: string[];
  styles: WmtsStyleRow[];
}

export interface WmtsCapabilitiesMapping {
  title: string;
  abstract: string;
  supportedSRS: string[];
  layers: WmtsLayerRow[];
}

/** Maps WMTS 1.0.0 capabilities, as the backend helper returns them, to service, layer and style rows. */
export function mapWmtsCapabilities(document: unknown): WmtsCapabilitiesMapping | null {
  const root = recordOf(child(recordOf(document), 'Capabilities'));
  if (!root) {
    return null;
  }
  const identification = recordOf(child(root, 'ServiceIdentification'));
  const contents = recordOf(child(root, 'Contents'));

  const supportedSRS: string[] = [];
  asList(child(contents, 'TileMatrixSet')).forEach((set) => {
    const crs = epsgCode(textOf(child(recordOf(set), 'SupportedCRS')));
    if (crs && !supportedSRS.includes(crs)) {
      supportedSRS.push(crs);
    }
  });

  const layers = asList(child(contents, 'Layer'))
    .map(recordOf)
    .filter((layer): layer is Record<string, unknown> => !!textOf(child(layer, 'Identifier')))
    .map((layer) => ({
      name: textOf(child(layer, 'Title')) || textOf(child(layer, 'Identifier')),
      description: textOf(child(layer, 'Abstract')),
      layers: [textOf(child(layer, 'Identifier'))],
      styles: asList(child(layer, 'Style')).map(recordOf).filter(Boolean).map(styleRow),
    }));

  return {
    title: textOf(child(identification, 'Title')),
    abstract: textOf(child(identification, 'Abstract')),
    supportedSRS,
    layers,
  };
}

function styleRow(style: Record<string, unknown>): WmtsStyleRow {
  const row: WmtsStyleRow = {
    name: textOf(child(style, 'Identifier')),
    title: textOf(child(style, 'Title')),
    description: textOf(child(style, 'Abstract')),
    defaultStyle: String(style['isDefault']) === 'true',
  };
  const legend = recordOf(asList(child(style, 'LegendURL'))[0]);
  const href = textOf(legend?.['xlink:href']);
  if (legend && href) {
    row.legendURL = { format: textOf(legend['format']), onlineResource: href };
  }
  return row;
}

/** `urn:ogc:def:crs:EPSG::3857` and `urn:ogc:def:crs:EPSG:6.18.3:3857` become `EPSG:3857`. */
function epsgCode(crs: string): string {
  const urn = /^urn:ogc:def:crs:EPSG:[^:]*:(\d+)$/i.exec(crs);
  return urn ? `EPSG:${urn[1]}` : crs;
}
