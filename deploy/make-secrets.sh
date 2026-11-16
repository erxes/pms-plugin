#!/bin/sh
# Creates, once: core's signing key and secrets (deploy/secrets) and the
# passwords in deploy/.env. Keep both out of git and back them up: losing the
# encryption key loses core's sealed webhook and gateway secrets.
set -eu
here="$(dirname "$0")"
dir="$here/secrets"
mkdir -p "$dir" && chmod 700 "$dir"
[ -f "$dir/core_signing_key.pem" ] || openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$dir/core_signing_key.pem"
[ -f "$dir/core_jwt_secret" ] || openssl rand -base64 48 | tr -d '\n' > "$dir/core_jwt_secret"
[ -f "$dir/core_encryption_key" ] || openssl rand -base64 32 | tr -d '\n' > "$dir/core_encryption_key"
chmod 644 "$dir"/*  # read by the containers' `node` user

env="$here/.env"
touch "$env" && chmod 600 "$env"
for name in DATA_OWNER_PASSWORD DATA_APP_PASSWORD PMS_DATA_PASSWORD PMS_PLUGIN_SECRET; do
  grep -q "^$name=" "$env" || echo "$name=$(openssl rand -hex 24)" >> "$env"
done
echo "secrets in $dir, passwords in $env"
