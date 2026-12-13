#!/bin/sh
set -eu
export PGPASSWORD="$(cat /run/alter-migrate/password)"
export DATABASE_URL="postgres://alter_migrate:$PGPASSWORD@postgres:5432/alter?sslmode=disable"
migrate
research
exec psql -X -v ON_ERROR_STOP=1 -h postgres -U alter_migrate -d alter -f grant.sql
