#!/bin/sh
# Use a fixed project name so upgrades keep the database and certificate volumes.
set -eu
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then
    echo 'Copy .env.production.example to .env and complete the settings first.' >&2
    exit 1
fi
# Do not source .env. Compose handles its quoting, interpolation and literals.
mode="$(sed -n 's/^ALTER_INGRESS=//p' .env | tr -d '\r')"
case "$mode" in
    proxy) set -- -f compose.production.yaml "$@" ;;
    direct) set -- -f compose.production.yaml -f compose.https.yaml "$@" ;;
    *) echo 'Set one unquoted ALTER_INGRESS=proxy or ALTER_INGRESS=direct line.' >&2; exit 1 ;;
esac
exec docker compose --env-file .env --project-name alter-production "$@"
