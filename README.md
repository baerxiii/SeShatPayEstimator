# SeShatPayEstimator

## Estimate sync

Sign in to the same account on each device. Estimates saved while signed in
upload automatically; use Sync Now to retry estimates saved after an error.
Local-only or older unsynced estimates remain on the device where they were
saved. Sync Now asks before assigning those estimates to the signed-in account.
Older uploads may already exist in the cloud, so check the history before
importing them. Do not clear browser data until local estimates have been synced.

The existing Supabase `pay_history` table requires the one-time migration in
`supabase/pay_history_sync.sql`. It adds account ownership and row-level
security. Existing database rows have no verified owner and remain inaccessible;
they must not be assigned to an account without verifying ownership. The
migration assumes the existing table has `id`, `pay_date`, `gross_pay`,
`net_pay`, `mileage`, and `created_at` columns. It must not be run twice.