#!/bin/sh

set -e

echo "Starting entrypoint script..."

# Ensure required storage directories exist (volume may be freshly mounted)
mkdir -p /app/storage/logs /app/storage/kb_uploads

# Wait up to 60 s for a TCP accept at $2:$3, naming the service $1 in messages.
# `depends_on: condition: service_healthy` only gates a clean `up --recreate`; it
# is NOT re-checked on `docker compose restart`, on a `restart: unless-stopped`
# bounce, or when the updater recreates admin before mysql, so without this the
# app can race Docker's DNS (EAI_AGAIN) or dial a restarted container's stale IP
# (ECONNREFUSED). This isn't load-bearing since legacy installs used a mounted
# entrypoint script that may override this script, but it's a cost-nothing check
# for newer installs. The real check is done by the application itself, but this
# provides a safety net.
wait_for_tcp() {
  echo "Waiting for $1 at $2:$3..."
  for _ in $(seq 1 60); do
    if PROBE_HOST="$2" PROBE_PORT="$3" node -e "const net=require('net');const s=net.connect(Number(process.env.PROBE_PORT),process.env.PROBE_HOST);let done=false;const finish=(code)=>{if(done)return;done=true;s.destroy();process.exit(code)};s.setTimeout(1000,()=>finish(1));s.on('connect',()=>finish(0));s.on('error',()=>finish(1));" 2>/dev/null; then
      echo "$1 is up and running!"
      return 0
    fi
    sleep 1
  done
  echo "Timed out waiting for $1 at $2:$3" >&2
  exit 1
}

# Redis first: anything that opens a BullMQ connection needs it.
wait_for_tcp Redis "${REDIS_HOST:-redis}" "${REDIS_PORT:-6379}"
# MySQL next: migration:run below is the first thing to touch the database, and
# each attempt against a MySQL that is still starting costs a 10 s pool timeout
# and a restart that logs a failed migration run.
wait_for_tcp MySQL "${DB_HOST:-mysql}" "${DB_PORT:-3306}"

# A TCP accept is not readiness: MySQL listens while it still recovers or runs
# its first-start initialization. migration:status makes a real authenticated
# query (it exits 0 with pending migrations). When it still fails after these
# attempts, migration:run goes ahead so the error in the log is the real one
# (bad password, missing database) rather than this probe's.
echo "Checking database access..."
attempt=1
while [ "$attempt" -le 5 ]; do
  if node ace migration:status > /dev/null 2>&1; then
    echo "Database is ready."
    break
  fi
  if [ "$attempt" -eq 5 ]; then
    echo "Database access not confirmed after $attempt attempts; running migrations anyway so the real error is reported" >&2
  else
    sleep 2
  fi
  attempt=$((attempt + 1))
done

# Run AdonisJS migrations
echo "Running AdonisJS migrations..."
node ace migration:run --force

# Seed the database if needed
echo "Seeding the database..."
node ace db:seed

# Start background workers for all queues
echo "Starting background workers for all queues..."
node ace queue:work --all &

# Start the AdonisJS application
echo "Starting AdonisJS application..."
exec node bin/server.js
