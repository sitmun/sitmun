import WKT from 'ol/format/WKT.js';

/** IGN's CartoCiudad geocoder: public, CORS `*`, no credentials. */
export const CARTOCIUDAD_GEOCODER = 'https://www.cartociudad.es/geocoder/api/geocoder';
const CANDIDATES_LIMIT = 10;
const GEOMETRY_CRS = 'EPSG:4326';

/** CartoCiudad result kinds the search box lists, keyed by the `type` CartoCiudad answers with. */
export const IGN_RESULT_KINDS = {
  Municipio: 'municipality',
  poblacion: 'town',
  callejero: 'street',
  portal: 'address',
  toponimo: 'placeName',
  Codpost: 'postcode'
} as const;

type CartoCiudadType = keyof typeof IGN_RESULT_KINDS;
export type IgnResultKind = (typeof IGN_RESULT_KINDS)[CartoCiudadType];

export interface IgnSearchLabels {
  header: string;
  kinds: Record<IgnResultKind, string>;
}

interface Candidate {
  id: string;
  type: string;
  address: string | null;
  postalCode: string | null;
}

interface Suggestion {
  id: string;
  label: string;
  dataRole: string;
}

const isKnownType = (type: string): type is CartoCiudadType => Object.hasOwn(IGN_RESULT_KINDS, type);

/** SITNA writes a label as element text, so `&`, `<` and `>` are enough; quotes stay readable when it copies a label into the box. */
const escapeHtml = (text: string) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Joins a CartoCiudad type and id into one suggestion id; ids contain dots and underscores, never `|`. */
const toSuggestionId = (type: CartoCiudadType, id: string) => `${type}|${id}`;

function fromSuggestionId(suggestionId: string): { type: string; id: string } | null {
  const at = suggestionId.indexOf('|');
  return at > 0 ? { type: suggestionId.slice(0, at), id: suggestionId.slice(at + 1) } : null;
}

/** Turns a `candidates` answer into search suggestions, dropping kinds the search box does not list. */
export function toSuggestions(candidates: Candidate[], labels: IgnSearchLabels, dataRole: string): Suggestion[] {
  return candidates.flatMap(({ id, type, address, postalCode }) => {
    const text = address ?? postalCode;
    if (!isKnownType(type) || !id || !text) {
      return [];
    }
    return [{ id: toSuggestionId(type, id), label: escapeHtml(`${text} (${labels.kinds[IGN_RESULT_KINDS[type]]})`), dataRole }];
  });
}

/** Reads a `find` answer's WKT geometry (EPSG:4326) as `{type, coordinates}`. */
export function readGeometry(wkt: string): { type: string; coordinates: any } {
  const geometry = new WKT().readGeometry(wkt) as any;
  return { type: geometry.getType(), coordinates: geometry.getCoordinates() };
}

/**
 * Builds the SITNA custom search type that searches IGN's CartoCiudad geocoder.
 * SITNA calls `searchFunction` and `queryFactory` with the Search control as `this`.
 * Typing sends only the typed text (`q`); picking a suggestion sends its CartoCiudad id and type.
 */
export function createIgnSearchType(TC: any, labels: IgnSearchLabels) {
  const searchType = {
    suggestionListHeader: () => ({ labelKey: labels.header, colorSource: '#c60b1e' }),
    async searchFunction(this: any, pattern: string): Promise<Suggestion[]> {
      const dataRole = this.allowedSearchTypes.find((type: any) => type.searchFunction === searchType.searchFunction)?.typeName;
      const url = `${CARTOCIUDAD_GEOCODER}/candidates?${new URLSearchParams({ q: pattern, limit: String(CANDIDATES_LIMIT) })}`;
      const response = await fetch(url, { signal: this.searchRequestsAbortController?.signal });
      if (!response.ok) {
        throw new Error(`CartoCiudad candidates: HTTP ${response.status}`);
      }
      return toSuggestions(await response.json(), labels, dataRole);
    },
    queryFactory(this: any, suggestionId: string) {
      const picked = fromSuggestionId(suggestionId);
      if (!picked) {
        return null;
      }
      this.map.wait(async () => {
        const response = await fetch(`${CARTOCIUDAD_GEOCODER}/find?${new URLSearchParams(picked)}`);
        const answer = response.ok ? await response.json() : null;
        if (!answer?.geom) {
          return;
        }
        const features = await drawGeometry(TC, await this.getLayer(), readGeometry(answer.geom), this.map.crs);
        this.map.trigger(TC.Consts.event.LAYERUPDATE, { layer: this.layer, newData: features });
        this.map.trigger(TC.Consts.event.FEATURESADD, { layer: this.layer, features });
        this.map.zoomToFeatures(features);
      });
      return { params: { type: TC.Consts.layerType.VECTOR }, emptyResultHTML: '' };
    }
  };
  return searchType;
}

async function drawGeometry(TC: any, layer: any, geometry: { type: string; coordinates: any }, crs: string): Promise<any[]> {
  const coordinates = TC.Util.reproject(geometry.coordinates, GEOMETRY_CRS, crs);
  switch (geometry.type) {
    case 'Point':
      return [await layer.addMarker(coordinates)];
    case 'MultiPoint':
      return Promise.all(coordinates.map((point: number[]) => layer.addMarker(point)));
    case 'LineString':
      return [await layer.addPolyline(coordinates)];
    case 'MultiLineString':
      return [await layer.addMultiPolyline(coordinates)];
    case 'Polygon':
      return [await layer.addPolygon(coordinates)];
    case 'MultiPolygon':
      return [await layer.addMultiPolygon(coordinates)];
    default:
      return [];
  }
}
