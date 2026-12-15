/**
 * A 3D Tiles 1.1 tileset whose only tile is a glTF box standing on the ellipsoid at a point.
 * `tileset.json` names the content `box.glb`, relative to itself.
 */
export interface BoxTileset {
  tileset: object;
  glb: Buffer;
}

const A = 6_378_137;
const E2 = 6.694_379_990_14e-3;

/** The column-major east-north-up frame at a point on the WGS84 ellipsoid. */
export function eastNorthUp(lonDeg: number, latDeg: number): number[] {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (latDeg * Math.PI) / 180;
  const [sl, cl, sp, cp] = [Math.sin(lon), Math.cos(lon), Math.sin(lat), Math.cos(lat)];
  const n = A / Math.sqrt(1 - E2 * sp * sp);
  return [-sl, cl, 0, 0, -sp * cl, -sp * sl, cp, 0, cp * cl, cp * sl, sp, 0, n * cp * cl, n * cp * sl, n * (1 - E2) * sp, 1];
}

/** A glTF box `size` metres wide with its base on y = 0 (glTF is y-up; 3D Tiles turns it z-up). */
function boxGlb(size: number, rgba: [number, number, number, number]): Buffer {
  const h = size / 2;
  // Each face: its normal and its four corners, counter-clockwise seen from outside.
  const faces: [number[], number[][]][] = [
    [[1, 0, 0], [[h, 0, h], [h, 0, -h], [h, size, -h], [h, size, h]]],
    [[-1, 0, 0], [[-h, 0, -h], [-h, 0, h], [-h, size, h], [-h, size, -h]]],
    [[0, 1, 0], [[-h, size, h], [h, size, h], [h, size, -h], [-h, size, -h]]],
    [[0, -1, 0], [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]]],
    [[0, 0, 1], [[-h, 0, h], [h, 0, h], [h, size, h], [-h, size, h]]],
    [[0, 0, -1], [[h, 0, -h], [-h, 0, -h], [-h, size, -h], [h, size, -h]]],
  ];
  const positions = new Float32Array(faces.flatMap(([, corners]) => corners.flat()));
  const normals = new Float32Array(faces.flatMap(([normal]) => [normal, normal, normal, normal].flat()));
  const indices = new Uint16Array(faces.flatMap((_, f) => [0, 1, 2, 0, 2, 3].map((i) => f * 4 + i)));
  const bin = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(normals.buffer), Buffer.from(indices.buffer)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: rgba, metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: binPadded.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: normals.byteLength, target: 34962 },
      { buffer: 0, byteOffset: positions.byteLength + normals.byteLength, byteLength: indices.byteLength, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min: [-h, 0, -h], max: [h, size, h] },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
  };
  const text = Buffer.from(JSON.stringify(json));
  const jsonPadded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const chunk = (type: number, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, data]);
  };
  const body = Buffer.concat([chunk(0x4e4f534a, jsonPadded), chunk(0x004e4942, binPadded)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

/** A tileset with one red box `size` metres wide standing at longitude, latitude (degrees). */
export function boxTileset(lon: number, lat: number, size = 200): BoxTileset {
  const half = size / 2;
  return {
    tileset: {
      asset: { version: '1.1' },
      geometricError: size,
      root: {
        transform: eastNorthUp(lon, lat),
        boundingVolume: { box: [0, 0, half, half, 0, 0, 0, half, 0, 0, 0, half] },
        geometricError: 0,
        refine: 'ADD',
        content: { uri: 'box.glb' },
      },
    },
    glb: boxGlb(size, [0.9, 0.1, 0.1, 1]),
  };
}
