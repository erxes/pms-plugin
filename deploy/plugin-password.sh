#!/bin/sh
# Sets erxes_plugin_pms's password to deploy/.env's PMS_DATA_PASSWORD.
# The role and its grants are core's (dist/plugin-role.js); this only sets the password.
set -eu
psql -v ON_ERROR_STOP=1 -v pw="$PMS_DATA_PASSWORD" <<'SQL'
SELECT format('ALTER ROLE erxes_plugin_pms LOGIN PASSWORD %L', :'pw') \gexec
SQL
