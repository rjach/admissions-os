# clamd with our limits and alerts, for every place the scanner runs: this
# repository's Docker Compose file and the hosted scanner service.
# Build from the repository root:  docker build -f config/clamav/Dockerfile .
FROM clamav/clamav:1.5.5-debian13-slim
# Replaces the image's clamd.conf whole. Owned by root, so clamd, which runs
# as user clamav, cannot change it.
COPY config/clamav/clamd.conf /etc/clamav/clamd.conf
