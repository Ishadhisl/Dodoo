#!/usr/bin/env bash
# Copies ONLY the sample rows (sample pets and their listings, sample care centers, sample products, articles) from the dev database
# into the throw-away QA database `dodoo_qa`, read-only on the dev side. Used because `npm run db:seed` must never be run.
# Usage: bash qa/copy-sample-data.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
SRC="docker exec -i dodoo-postgres-1 psql -U dodoo -d dodoo -q"
DST="docker exec -i dodoo-postgres-1 psql -U dodoo -d dodoo_qa -q"
copy() { # table, where
  $SRC -c "COPY (SELECT * FROM \"$1\" WHERE $2) TO STDOUT" | $DST -c "COPY \"$1\" FROM STDIN" || true
}
SHELTER=$($SRC -At -c "SELECT DISTINCT \"ownerId\" FROM \"Pet\" WHERE id LIKE 'sample-pet-%' LIMIT 1")
copy "User" "id = '$SHELTER'"
copy "Pet" "id LIKE 'sample-pet-%'"
copy "AdoptionListing" "id LIKE 'listing-sample-%'"
copy "Provider" "id LIKE 'sample-provider-%'"
copy "Product" "slug LIKE 'sample-%'"
copy "Article" "true"
echo "sample data copied to dodoo_qa:"
$DST -At -c "SELECT 'pets '||count(*) FROM \"Pet\" UNION ALL SELECT 'listings '||count(*) FROM \"AdoptionListing\" UNION ALL SELECT 'providers '||count(*) FROM \"Provider\" UNION ALL SELECT 'products '||count(*) FROM \"Product\" UNION ALL SELECT 'articles '||count(*) FROM \"Article\""
