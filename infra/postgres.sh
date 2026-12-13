#!/bin/sh
set -eu

# Local volumes survive a container rebuild. Give each service only its own key.
random_key() {
    value="$(head -c 32 /dev/urandom | base64 | tr '/+' '_-' | tr -d '=\n')"
    [ "${#value}" = 43 ] || exit 1
    printf '%s' "$value"
}
for role in app migrate; do
    file="/run/alter-$role/password"
    if [ ! -s "$file" ]; then
        (umask 077; random_key >"$file")
    fi
    chown 10001:10001 "$file"
    chmod 0400 "$file"
done
# Only used on first init. Administrative access stays on the local Unix socket.
POSTGRES_PASSWORD="$(random_key)"
ALTER_APP_PASSWORD="$(cat /run/alter-app/password)"
ALTER_MIGRATE_PASSWORD="$(cat /run/alter-migrate/password)"
export POSTGRES_PASSWORD ALTER_APP_PASSWORD ALTER_MIGRATE_PASSWORD
exec docker-entrypoint.sh postgres
