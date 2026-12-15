import { eastNorthUp } from './box-tileset';

/**
 * A 3D Tiles tileset whose only tile is a point cloud (`cloud.pnts`) lying on the ellipsoid at a point.
 * The tileset declares `3DTILES_draco_point_compression`, the extension SITNA's Scenes control reads
 * as "point cloud"; the points themselves are not compressed, which the extension allows.
 */
export interface PointCloudTileset {
  tileset: object;
  pnts: Buffer;
}

const pad = (data: Buffer, to: number, fill = 0): Buffer => Buffer.concat([data, Buffer.alloc((to - (data.length % to)) % to, fill)]);

/** A `side` × `side` grid of points `spacing` metres apart, `z` metres up, coloured from red to green. */
function gridPnts(side: number, spacing: number, z: number): Buffer {
  const count = side * side;
  const offset = ((side - 1) * spacing) / 2;
  const positions = new Float32Array(count * 3);
  const rgb = Buffer.alloc(count * 3);
  for (let i = 0; i < count; i++) {
    const [col, row] = [i % side, Math.floor(i / side)];
    positions.set([col * spacing - offset, row * spacing - offset, z], i * 3);
    rgb.set([Math.round((255 * col) / (side - 1)), Math.round((255 * row) / (side - 1)), 64], i * 3);
  }
  const binary = pad(Buffer.concat([Buffer.from(positions.buffer), rgb]), 8);
  const featureTable = { POINTS_LENGTH: count, POSITION: { byteOffset: 0 }, RGB: { byteOffset: positions.byteLength } };
  // The 28-byte header plus the JSON must end on an 8-byte boundary.
  const json = pad(Buffer.concat([Buffer.alloc(28), Buffer.from(JSON.stringify(featureTable))]), 8, 0x20).subarray(28);
  const header = Buffer.alloc(28);
  header.write('pnts', 0, 'ascii');
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(28 + json.length + binary.length, 8);
  header.writeUInt32LE(json.length, 12);
  header.writeUInt32LE(binary.length, 16);
  return Buffer.concat([header, json, binary]);
}

/** A tileset with one grid of points `size` metres wide at longitude, latitude (degrees). */
export function pointCloudTileset(lon: number, lat: number, size = 200): PointCloudTileset {
  const half = size / 2;
  return {
    tileset: {
      asset: { version: '1.0' },
      extensionsUsed: ['3DTILES_draco_point_compression'],
      geometricError: size,
      root: {
        transform: eastNorthUp(lon, lat),
        boundingVolume: { box: [0, 0, 10, half, 0, 0, 0, half, 0, 0, 0, 10] },
        geometricError: 0,
        refine: 'ADD',
        content: { uri: 'cloud.pnts' },
      },
    },
    pnts: gridPnts(21, size / 20, 10),
  };
}
