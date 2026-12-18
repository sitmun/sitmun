// Checks the one Transaction the upload sent to the WMS stub's /wfs-edit (#194).
// CHECK=insert: the new point carries code and geometry, and no element for an empty optional field.
// CHECK=update: each cleared field is a Property with no Value, which WFS 1.1.0 writes as NULL.
const state = json(http.get(WFS_EDIT_TRANSACTIONS_URL).body);
if (state.count !== output.transactionsBefore + 1) {
  throw new Error(`expected 1 new Transaction, got ${state.count - output.transactionsBefore}`);
}
const body = state.bodies[state.count - 1];
console.log(body);
const fail = (message) => {
  throw new Error(`${message}\n${body}`);
};
if (/>\s*null\s*</i.test(body)) fail('a value is the text "null"');
const optional = ['place', 'population', 'surveyed', 'photo'];
if (CHECK === 'insert') {
  if (!/<wfs:Insert>/.test(body)) fail('no Insert');
  if (!/<app:code>E2E-NEW<\/app:code>/.test(body)) fail('no code E2E-NEW');
  if (!/<app:geom>\s*<gml:Point/.test(body)) fail('no geometry in app:geom');
  for (const name of optional) {
    if (new RegExp(`<app:${name}[\\s/>]`).test(body)) fail(`empty ${name} was sent`);
  }
} else if (CHECK === 'update') {
  if (!/<ogc:FeatureId fid="e2e_edit_point\.1"\/>/.test(body)) fail('no Update of e2e_edit_point.1');
  for (const name of optional) {
    const property = new RegExp(`<wfs:Property>\\s*<wfs:Name>${name}</wfs:Name>\\s*</wfs:Property>`);
    if (!property.test(body)) fail(`${name} is not a Property with no Value`);
  }
  if (/<wfs:Name>code<\/wfs:Name>/.test(body)) fail('unchanged code was sent');
} else {
  throw new Error(`unknown CHECK ${CHECK}`);
}
