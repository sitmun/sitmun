// Remembers how many Transactions the WMS stub's /wfs-edit has received before an upload.
output.transactionsBefore = json(http.get(WFS_EDIT_TRANSACTIONS_URL).body).count;
