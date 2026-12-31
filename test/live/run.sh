#!/bin/sh
# Starts MongoDB in containers, one after another, and runs the live tests on each. What processes do at the same time
# can only be tested on a real database.
set -eu
for version in 7.0 8.0 9.0; do
  container="$(docker run --detach --rm --publish 127.0.0.1::27017 "mongo:$version" --replSet gimble)"
  trap 'docker stop "$container" >/dev/null' EXIT
  start='rs.initiate({ _id: "gimble", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'
  until docker exec "$container" mongosh --quiet --eval "$start" >/dev/null 2>&1; do sleep 1; done
  until docker exec "$container" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -q true; do sleep 1; done
  GIMBLE_MONGODB_URL="mongodb://$(docker port "$container" 27017)/gimble?directConnection=true" npm run test:live
  docker stop "$container" >/dev/null
  trap - EXIT
done
