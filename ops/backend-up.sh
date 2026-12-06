#!/usr/bin/env bash
# Start Postgres + PostgREST and bring the schema up to date with migrations
# (on an empty db they create it). Safe to run on every deploy. We don't use
# upstream's schema snapshot: its \restrict lines break the db image's psql.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
ops_backend_init

builder_backend_start_db
builder_backend_wait_for_db 120
builder_generate_prisma_client true
builder_backend_migrate
builder_backend_start_postgrest
builder_backend_wait_for_postgrest 120
echo "Backend is up"
