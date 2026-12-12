#!/bin/sh
# Runs before nginx starts (the image's /docker-entrypoint.d). Without
# API_UPSTREAM the app would start, pass its health check and answer every
# /api request with an error, so it refuses to start instead.
if [ -z "${API_UPSTREAM:-}" ]; then
  echo "API_UPSTREAM is not set: give the API's host:port, for example api:4000" >&2
  exit 1
fi
