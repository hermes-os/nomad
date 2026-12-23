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

# From here this shell supervises the queue worker and the server, so a failed
# command must not end it.
set +e

# Runs the queue worker for all queues and starts it again whenever it exits,
# after a pause that doubles from 1 s up to 30 s and drops back to 1 s once a
# worker has run for a minute. Downloads, embeddings and updates wait for this
# worker, so one crash must not stop them until the container restarts. SIGTERM
# passes on to the worker, which closes its queues, and ends the loop.
#
# Closing the queues waits for the jobs that are running, and a download or an
# embedding can run for an hour. So a worker still running WORKER_STOP_GRACE
# seconds (default 8, inside Docker's 10 s stop timeout) after SIGTERM is killed:
# when the server crashes, the container must exit at once so Docker restarts it.
# BullMQ finds a job that was cut off once its lock expires and treats it as
# stalled: it moves it back to its queue, or fails it after too many stalls.
stop_worker() {
  if [ -z "$worker_pid" ]; then return 0; fi
  kill -TERM "$worker_pid" 2>/dev/null
  if [ -z "$killer_pid" ]; then
    (sleep "${WORKER_STOP_GRACE:-8}"; kill -KILL "$worker_pid" 2>/dev/null) &
    killer_pid=$!
  fi
}
supervise_queue_worker() {
  worker_pid=
  killer_pid=
  stopping=0
  trap 'stopping=1; stop_worker' TERM
  delay=1
  while [ "$stopping" -eq 0 ]; do
    started=$(date +%s)
    node ace queue:work --all &
    worker_pid=$!
    # A SIGTERM that came before worker_pid was set reached no worker.
    if [ "$stopping" -eq 1 ]; then stop_worker; fi
    # wait returns early when a trapped signal arrives; wait again until the
    # worker has exited.
    while :; do
      wait "$worker_pid"
      worker_status=$?
      kill -0 "$worker_pid" 2>/dev/null || break
    done
    # The worker is gone, so its kill timer must not fire at a reused PID.
    if [ -n "$killer_pid" ]; then kill "$killer_pid" 2>/dev/null; fi
    worker_pid=
    if [ "$stopping" -eq 1 ]; then break; fi
    if [ $(($(date +%s) - started)) -ge 60 ]; then delay=1; fi
    echo "Queue worker exited with status ${worker_status}; restarting it in ${delay}s" >&2
    # In the background, so a SIGTERM during the pause is handled at once.
    sleep "$delay" &
    wait $!
    delay=$((delay * 2))
    if [ "$delay" -gt 30 ]; then delay=30; fi
  done
  echo "Queue worker stopped."
}

# Docker sends SIGTERM to this shell, PID 1, on `docker stop`. Pass it on to the
# server and the worker supervisor so both shut down cleanly; when this shell
# exits first, the kernel kills every other process in the container outright.
stop_all() {
  if [ -n "$server_pid" ]; then kill -TERM "$server_pid" 2>/dev/null; fi
  if [ -n "$supervisor_pid" ]; then kill -TERM "$supervisor_pid" 2>/dev/null; fi
}
server_pid=
supervisor_pid=
trap stop_all TERM INT

echo "Starting background workers for all queues..."
supervise_queue_worker &
supervisor_pid=$!

# Start the AdonisJS application
echo "Starting AdonisJS application..."
node bin/server.js &
server_pid=$!

while :; do
  wait "$server_pid"
  server_status=$?
  kill -0 "$server_pid" 2>/dev/null || break
done

# The server has stopped, on a SIGTERM or on its own. Stop the worker too and
# exit with the server's status, so a crashed server restarts the container.
kill -TERM "$supervisor_pid" 2>/dev/null
wait "$supervisor_pid"
exit "$server_status"
