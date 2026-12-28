set -eu
test -f accounts.sql || node init.js
for file in schema.sql accounts.sql; do
 npx wrangler d1 execute DB --local --file="$file" || exit 1
done
