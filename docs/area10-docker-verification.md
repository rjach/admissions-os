# Docker verification evidence

Attempted 11 December 2026 with `docker compose --profile full up -d --build`.

- MongoDB was healthy on host port 27018.
- Compose now accepts MONGO_HOST_PORT with a default of 27017 so another local MongoDB can coexist without changing container networking.
- Container build reached API production deployment; website image exported successfully. Dependencies downloaded slowly.
- Preview navigation to http://localhost:8080 failed with ERR_CONNECTION_REFUSED while the stack was building. A full authenticated Docker browser walk has not passed.
- Host check initially refused Node 22.24.0. Rerun uses the existing Node 24.22.3 installation. Dependency allowlist and formatting passed; remaining checks were running when this report was written.
- Prior-run totals (6276 unit/UI and 534 integration, lint/types/build/size) are reported history, not newly reproduced results.

To finish: wait for compose to complete, check container health, then walk the tools as synthetic staff and confirm browser printing, provider scores and record links. Do not treat container build success alone as browser verification.

Update: the image build completed. Initial startup failed because port 27017 was occupied. Retrying with MONGO_HOST_PORT=27018 completed successfully: MongoDB and API reported healthy; web, admin and portal started. Authenticated browser coverage remains outstanding.
