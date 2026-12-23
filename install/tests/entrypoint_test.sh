#!/bin/bash
#
# entrypoint_test.sh
#
# The admin image entrypoint must wait for Redis and then MySQL to accept
# connections, confirm database access with `node ace migration:status`, and
# only then run migrations, so a MySQL that starts after the admin produces no
# burst of failed migration runs. It then supervises the queue worker, starting
# it again after it exits, and passes a container stop on to the worker and the
# server. The entrypoint is run with fake node, sleep and mkdir binaries on PATH:
# node records every invocation, fails as many MySQL probes and status checks as
# the case asks for, and plays the worker and the server.
#
# Usage:  bash install/tests/entrypoint_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENTRYPOINT="$REPO_ROOT/install/entrypoint.sh"
SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
failures=0

fail() {
  printf 'not ok - %s\n' "$1"
  failures=$((failures + 1))
}

pass() {
  printf 'ok - %s\n' "$1"
}

FAKE_BIN="$SANDBOX/bin"
mkdir -p "$FAKE_BIN"
export CALLS="$SANDBOX/calls"

# The fake worker and server run with the real sleep, and never for more than
# 10 s, so a case that fails leaves no process behind.
REAL_SLEEP="$(command -v sleep)"
export REAL_SLEEP

# Fake node: logs "<probe host> <args>" per call. A probe (node -e ...) against
# the MySQL host fails MYSQL_PROBE_FAILURES times; migration:status fails
# STATUS_FAILURES times. The worker (ace queue:work) exits 1 for its first
# WORKER_CRASHES starts, then runs until SIGTERM. With SERVER_MODE=block the
# server (bin/server.js) runs until SIGTERM; otherwise it waits until the worker
# has started WAIT_WORKERS times and is ready, and exits with SERVER_EXIT. A
# worker or server logs "worker ready" or "server ready" once its TERM trap is
# set, so a case never signals it before then, and "worker TERM" or "server
# TERM" when it gets SIGTERM. With WORKER_IGNORES_TERM set, the worker logs
# "worker TERM ignored" and keeps running, like one that waits for a long job.
# Everything else succeeds.
cat > "$FAKE_BIN/node" <<'EOF'
#!/bin/bash
printf '%s %s\n' "${PROBE_HOST:-}" "$*" >> "$CALLS"
bump() {
  local file="$CALLS.$1" n=0
  [[ -f "$file" ]] && n="$(cat "$file")"
  n=$((n + 1))
  printf '%s' "$n" > "$file"
  printf '%s' "$n"
}
run_until_term() {
  if [[ "$1" == worker && -n "${WORKER_IGNORES_TERM:-}" ]]; then
    trap "echo 'worker TERM ignored' >> \"\$CALLS\"" TERM
  else
    trap "echo '$1 TERM' >> \"\$CALLS\"; exit 0" TERM
  fi
  echo "$1 ready" >> "$CALLS"
  for _ in $(seq 1 100); do "$REAL_SLEEP" 0.1; done
  exit 0
}
case "$1" in
  bin/server.js)
    [[ "${SERVER_MODE:-}" == block ]] && run_until_term server
    for _ in $(seq 1 50); do
      [[ "$(cat "$CALLS.worker" 2>/dev/null || echo 0)" -ge "${WAIT_WORKERS:-1}" ]] \
        && grep -qx 'worker ready' "$CALLS" && break
      "$REAL_SLEEP" 0.1
    done
    exit "${SERVER_EXIT:-0}"
    ;;
  -e)
    if [[ "${PROBE_HOST:-}" == "mysql" ]]; then
      n="$(bump mysql)"
      [[ "$n" -le "${MYSQL_PROBE_FAILURES:-0}" ]] && exit 1
    fi
    exit 0
    ;;
  ace)
    if [[ "$2" == "migration:status" ]]; then
      n="$(bump status)"
      [[ "$n" -le "${STATUS_FAILURES:-0}" ]] && exit 1
    fi
    if [[ "$2" == "queue:work" ]]; then
      n="$(bump worker)"
      [[ "$n" -le "${WORKER_CRASHES:-0}" ]] && exit 1
      run_until_term worker
    fi
    exit 0
    ;;
esac
exit 0
EOF
# Fake sleep: returns at once, except for the worker's stop grace, which is real.
printf '#!/bin/sh\n[ "$1" = "${WORKER_STOP_GRACE:-8}" ] && exec "$REAL_SLEEP" "$1"\nexit 0\n' > "$FAKE_BIN/sleep"
printf '#!/bin/sh\nexit 0\n' > "$FAKE_BIN/mkdir"
chmod +x "$FAKE_BIN/node" "$FAKE_BIN/sleep" "$FAKE_BIN/mkdir"

# Runs the entrypoint with $1 failed MySQL probes and $2 failed status checks;
# WORKER_CRASHES, WAIT_WORKERS, SERVER_MODE, SERVER_EXIT, WORKER_IGNORES_TERM and
# WORKER_STOP_GRACE pass through. With $3=background it runs in the background
# and ENTRYPOINT_PID is its PID.
run_entrypoint() {
  rm -f "$CALLS" "$CALLS.mysql" "$CALLS.status" "$CALLS.worker"
  (
    export PATH="$FAKE_BIN:$PATH"
    export REDIS_HOST=redis REDIS_PORT=6379 DB_HOST=mysql DB_PORT=3306
    export MYSQL_PROBE_FAILURES="$1" STATUS_FAILURES="$2"
    export WORKER_CRASHES="${WORKER_CRASHES:-0}" WAIT_WORKERS="${WAIT_WORKERS:-1}"
    export SERVER_MODE="${SERVER_MODE:-}" SERVER_EXIT="${SERVER_EXIT:-0}"
    export WORKER_IGNORES_TERM="${WORKER_IGNORES_TERM:-}" WORKER_STOP_GRACE="${WORKER_STOP_GRACE:-8}"
    exec sh "$ENTRYPOINT"
  ) > "$SANDBOX/out" 2>&1 &
  ENTRYPOINT_PID=$!
  [[ "${3:-}" == background ]] && return 0
  wait "$ENTRYPOINT_PID"
}

# Waits up to 5 s for a line matching $1 in the calls log.
wait_for_call() {
  for _ in $(seq 1 50); do
    grep -q -- "$1" "$CALLS" 2>/dev/null && return 0
    sleep 0.1
  done
  return 1
}

# Waits up to 5 s for process $1 to exit; fails if it is still running.
wait_for_exit() {
  for _ in $(seq 1 50); do
    kill -0 "$1" 2>/dev/null || return 0
    sleep 0.1
  done
  return 1
}

line_of() {
  grep -n -- "$1" "$CALLS" | head -n1 | cut -d: -f1
}

count_of() {
  grep -c -- "$1" "$CALLS"
}

# --- Case 1: MySQL answers on the fourth probe and the second status check.
run_entrypoint 3 1
status=$?
# The worker and the server start in the background, in either order, so the
# worker is ordered only after the seed.
redis_line="$(line_of '^redis -e ')"
first_mysql="$(line_of '^mysql -e ')"
status_line="$(line_of ' ace migration:status$')"
run_line="$(line_of ' ace migration:run --force$')"
seed_line="$(line_of ' ace db:seed$')"
worker_line="$(line_of ' ace queue:work --all$')"
server_line="$(line_of ' bin/server.js$')"
if [[ "$status" -eq 0 ]] \
  && [[ -n "$redis_line" && -n "$first_mysql" && -n "$status_line" && -n "$run_line" && -n "$seed_line" && -n "$worker_line" && -n "$server_line" ]] \
  && [[ "$redis_line" -lt "$first_mysql" && "$first_mysql" -lt "$status_line" && "$status_line" -lt "$run_line" && "$run_line" -lt "$seed_line" && "$seed_line" -lt "$worker_line" && "$seed_line" -lt "$server_line" ]] \
  && [[ "$(count_of '^mysql -e ')" -eq 4 ]] \
  && [[ "$(count_of ' ace migration:status$')" -eq 2 ]] \
  && [[ "$(count_of ' ace migration:run --force$')" -eq 1 ]] \
  && grep -q 'MySQL is up and running' "$SANDBOX/out" \
  && grep -q 'Database is ready' "$SANDBOX/out"; then
  pass "waits for Redis, then MySQL, confirms access, then migrates once"
else
  fail "waits for Redis, then MySQL, confirms access, then migrates once (exit ${status})"
  cat "$SANDBOX/out" "$CALLS"
fi

# --- Case 2: MySQL never accepts a connection -> bounded wait, no migration attempt.
run_entrypoint 1000 0
status=$?
if [[ "$status" -ne 0 ]] \
  && [[ "$(count_of '^mysql -e ')" -eq 60 ]] \
  && ! grep -q ' ace migration:run' "$CALLS" \
  && grep -q 'Timed out waiting for MySQL at mysql:3306' "$SANDBOX/out"; then
  pass "gives up after 60 MySQL probes without touching the database"
else
  fail "gives up after 60 MySQL probes without touching the database (exit ${status})"
  cat "$SANDBOX/out"
fi

# --- Case 3: MySQL listens but never authenticates -> migrations still run so the real
# error is the one logged.
run_entrypoint 0 1000
status=$?
if [[ "$status" -eq 0 ]] \
  && [[ "$(count_of ' ace migration:status$')" -eq 5 ]] \
  && [[ "$(count_of ' ace migration:run --force$')" -eq 1 ]] \
  && grep -q 'running migrations anyway' "$SANDBOX/out"; then
  pass "unconfirmed database access falls through to migration:run after five checks"
else
  fail "unconfirmed database access falls through to migration:run after five checks (exit ${status})"
  cat "$SANDBOX/out"
fi

# --- Case 4: a worker that crashes is started again, after a pause that grows, and is
# stopped when the server exits. The entrypoint exits with the server's status.
WORKER_CRASHES=2 WAIT_WORKERS=3 SERVER_EXIT=0 run_entrypoint 0 0
status=$?
if [[ "$status" -eq 0 ]] \
  && [[ "$(count_of ' ace queue:work --all$')" -eq 3 ]] \
  && grep -q 'Queue worker exited with status 1; restarting it in 1s' "$SANDBOX/out" \
  && grep -q 'Queue worker exited with status 1; restarting it in 2s' "$SANDBOX/out" \
  && grep -qx 'worker TERM' "$CALLS" \
  && grep -q 'Queue worker stopped' "$SANDBOX/out"; then
  pass "restarts a crashed queue worker with a growing pause, and stops it with the server"
else
  fail "restarts a crashed queue worker with a growing pause, and stops it with the server (exit ${status})"
  cat "$SANDBOX/out" "$CALLS"
fi

# --- Case 5: a container stop (SIGTERM to the entrypoint) reaches the server and the
# worker, the worker is not started again, and the entrypoint exits.
SERVER_MODE=block run_entrypoint 0 0 background
if wait_for_call '^server ready$' && wait_for_call '^worker ready$'; then
  kill -TERM "$ENTRYPOINT_PID"
fi
if wait_for_exit "$ENTRYPOINT_PID" \
  && grep -qx 'server TERM' "$CALLS" \
  && grep -qx 'worker TERM' "$CALLS" \
  && [[ "$(count_of ' ace queue:work --all$')" -eq 1 ]] \
  && grep -q 'Queue worker stopped' "$SANDBOX/out" \
  && ! grep -q 'restarting it' "$SANDBOX/out"; then
  pass "a container stop passes SIGTERM to the server and the worker"
else
  fail "a container stop passes SIGTERM to the server and the worker"
  kill -KILL "$ENTRYPOINT_PID" 2>/dev/null
  cat "$SANDBOX/out" "$CALLS"
fi
wait "$ENTRYPOINT_PID" 2>/dev/null

# --- Case 6: a server that crashes ends the container with its status, worker stopped.
SERVER_EXIT=3 run_entrypoint 0 0
status=$?
if [[ "$status" -eq 3 ]] && grep -qx 'worker TERM' "$CALLS"; then
  pass "a crashed server stops the worker and exits with the server's status"
else
  fail "a crashed server stops the worker and exits with the server's status (exit ${status})"
  cat "$SANDBOX/out" "$CALLS"
fi

# --- Case 7: a worker that does not stop on SIGTERM (it waits for a long job) is killed
# after WORKER_STOP_GRACE seconds, so a crashed server still ends the container quickly.
started=$SECONDS
WORKER_IGNORES_TERM=1 WORKER_STOP_GRACE=1 SERVER_EXIT=3 run_entrypoint 0 0
status=$?
elapsed=$((SECONDS - started))
if [[ "$status" -eq 3 && "$elapsed" -le 4 ]] && grep -qx 'worker TERM ignored' "$CALLS"; then
  pass "a worker that ignores SIGTERM is killed after its grace, and the server's status is kept"
else
  fail "a worker that ignores SIGTERM is killed after its grace, and the server's status is kept (exit ${status}, ${elapsed}s)"
  cat "$SANDBOX/out" "$CALLS"
fi

if (( failures > 0 )); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
