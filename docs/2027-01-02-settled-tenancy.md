# Closing a settled tenancy without a known date

For former housemates whose rent and final bills have already been settled, allow an owner to close the tenancy without inventing the last occupied day. Keep the dated workflow for final bills and partial periods.

The owner must confirm the tenancy has ended and all rent and bills are settled. The database checks ownership and the reviewed version, locks the property and tenant, and rejects open amounts, linked drafts, incomplete allocations and reissue flags. The saved timestamp describes the confirmation. The move-out date stays null. Rent generation and lease reminders already exclude former tenants. The rent rate history, bills, payments and late history are unchanged. No tenant notification is sent.

Exclude confirmed closures from all new utility calculations even when the bill covers an earlier period. Show the exclusion before approval. Preserve the missing-date guard on older unconfirmed records. The ordinary dated workflow continues to include eligible occupants. A legacy reactivation requires a warning because rent may catch up.

## Test on sample data

1. Open /workspace/?example=bills and select Alex. Under Record move-out, verify that the balance prevents closing without a date. Cancel.
2. Choose Sam, then Record move-out and I don’t know the move-out date. Check the zero balance. Confirm the checkbox, go back, then reopen. The checkbox must reset.
3. Confirm and select Close in test copy. Verify the date is unknown and four charges remain. Return to the portfolio and choose View former tenants to find Sam.
4. Open Supplier inbox. Load the three sample emails. Preview the electricity split and check that only Alex receives the $90 share. Refresh to reset the example.

Use Close tenancy in the live account only for a genuinely settled former tenant. Refresh to check the saved status. No historical records are closed during deployment.
