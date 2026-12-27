#!/bin/bash
# Runs the API and one app's nginx in one container, for the free test setup.
set -euo pipefail

case "${APP_NAME:-}" in
  web | admin | portal) ln -sfn "/srv/$APP_NAME" /tmp/app ;;
  *)
    echo "APP_NAME must be web, admin or portal" >&2
    exit 1
    ;;
esac

# PORT is the port Render sends visitors to, which is nginx's. The API gets its
# own, on the loopback address so nothing outside the container reaches it.
HOST=127.0.0.1 PORT=4000 node dist/server.js &
api_pid=$!

# Render sends visitors here once nginx listens, so wait for the API first.
# Otherwise the first page after a wake-up shows an error.
until (exec 3<>/dev/tcp/127.0.0.1/4000) 2>/dev/null; do
  kill -0 "$api_pid" 2>/dev/null || { echo "The API stopped while starting" >&2; exit 1; }
  sleep 1
done

/docker-entrypoint.sh nginx -g 'daemon off;' &

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT TERM INT
# When either one stops, the container stops and Render restarts it.
wait -n
