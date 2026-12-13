#!/bin/sh
set -eu
export DATABASE_URL="postgres://alter_app:$(cat /run/alter-app/password)@postgres:5432/alter?sslmode=disable"
exec "$@"
