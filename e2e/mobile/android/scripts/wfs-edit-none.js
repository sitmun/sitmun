// Checks that the WMS stub's /wfs-edit received no Transaction since wfs-edit-count.js ran.
const count = json(http.get(WFS_EDIT_TRANSACTIONS_URL).body).count;
if (count !== output.transactionsBefore) {
  throw new Error(`expected no Transaction, got ${count - output.transactionsBefore}`);
}
