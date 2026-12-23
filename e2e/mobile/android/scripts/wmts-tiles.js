// Checks that the WMTS stub served more tiles since the last call, and remembers the count.
// CHECK=count only remembers it. A tile the proxy refuses never reaches the stub.
const { tiles } = json(http.get(WMTS_TILES_URL).body);
if (CHECK !== 'count' && !(tiles > output.tiles)) {
  throw new Error(`no background tile reached the WMTS service (${tiles})`);
}
output.tiles = tiles;
