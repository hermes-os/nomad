#!/bin/bash
#
# redis_password_test.sh
#
# Redis has a password. The compose template passes one value to the redis service, which reads
# it from its standard input and whose health check authenticates through REDISCLI_AUTH, and to
# the admin as REDIS_PASSWORD; left empty, as in the template, Redis has none. install_nomad.sh
# fills in a generated password and reuses the one of an existing compose.yml on a re-run, or
# leaves it empty in both services while the admin image it installs does not read
# REDIS_PASSWORD, so that image never meets a Redis that wants a password.
# update_nomad.sh adds a password to a deployed compose.yml that has none, or fills in the
# installer's empty one, once, after the images are pulled, and keeps one the file already has. When
# redis-server and redis-cli are installed here, the template's command and health check also run
# against a real Redis. The scripts are sourced with their main flows stripped and every
# host-touching command stubbed; everything happens in a temp sandbox.
#
# Usage:  bash install/tests/redis_password_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# Case 4b replaces sed with a function after the installer cases above have run the real one.
# shellcheck disable=SC2016,SC2218,SC2329
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATE="$REPO_ROOT/install/management_compose.yaml"
INSTALLER="$REPO_ROOT/install/install_nomad.sh"
UPDATER="$REPO_ROOT/install/update_nomad.sh"
SANDBOX="$(mktemp -d)"
REDIS_PID=''
cleanup() {
  [[ -n "$REDIS_PID" ]] && kill "$REDIS_PID" 2> /dev/null
  rm -rf "$SANDBOX"
}
trap cleanup EXIT
failures=0

fail() {
  printf 'not ok - %s\n' "$1"
  failures=$((failures + 1))
}

pass() {
  printf 'ok - %s\n' "$1"
}

# service_block NAME FILE: the lines of service NAME in a compose file indented like the template.
service_block() {
  sed -n "/^  $1:/,/^  [a-z-]*:/p" "$2"
}

COMMAND_LINES='    command:
      - sh
      - -c
      - |
        exec docker-entrypoint.sh redis-server - <<EOF
        requirepass "$$REDIS_PASSWORD"
        EOF'
TEST_LINE='      test: ["CMD-SHELL", "REDISCLI_AUTH=\"$$REDIS_PASSWORD\" redis-cli ping | grep -q PONG"]'

# --- Case 1: the template leaves REDIS_PASSWORD empty in both services, which means no password,
# so a compose file nobody fills in works with every admin image. It starts Redis with the
# password from its environment through standard input, and authenticates its health check.
admin_block="$(service_block admin "$TEMPLATE")"
redis_block="$(service_block redis "$TEMPLATE")"
if grep -qxF '      - REDIS_PASSWORD=' <<< "$admin_block" \
  && grep -qxF '      - REDIS_PASSWORD=' <<< "$redis_block" \
  && [[ "$(grep -c 'REDIS_PASSWORD=' "$TEMPLATE")" == 2 ]]; then
  pass "template leaves REDIS_PASSWORD empty in the admin and redis services"
else
  fail "template leaves REDIS_PASSWORD empty in the admin and redis services"
fi
if grep -qF "$COMMAND_LINES" <<< "$redis_block" \
  && ! grep -v '^[[:space:]]*#' "$TEMPLATE" | grep -q -- '--requirepass\|redis-cli -a'; then
  pass "template starts Redis with the password on standard input, never on a command line"
else
  fail "template starts Redis with the password on standard input, never on a command line"
fi
if grep -qxF "$TEST_LINE" <<< "$redis_block"; then
  pass "template health check authenticates through REDISCLI_AUTH and wants a PONG"
else
  fail "template health check authenticates through REDISCLI_AUTH and wants a PONG"
fi
if grep -qxF '    image: redis:7-alpine' <<< "$redis_block" \
  && grep -qF '      - /opt/nomad/redis:/data ' <<< "$redis_block"; then
  pass "template keeps the redis image and its data volume"
else
  fail "template keeps the redis image and its data volume"
fi

# --- Case 2: the command and health check work against a real Redis. Docker's $$ becomes $,
# a stand-in for the image's docker-entrypoint.sh runs redis-server, and the test adds a socket
# in the sandbox to the configuration so no TCP port is used.
if command -v redis-server > /dev/null && command -v redis-cli > /dev/null; then
  live_bin="$SANDBOX/live-bin"
  socket="$SANDBOX/redis.sock"
  mkdir -p "$live_bin"
  printf '#!/bin/sh\nexec "$@"\n' > "$live_bin/docker-entrypoint.sh"
  chmod +x "$live_bin/docker-entrypoint.sh"
  start_script="$(sed -n '/^      - |$/,/^        EOF$/p' <<< "$redis_block" | sed -e '1d' -e 's/^        //' -e 's/\$\$/$/g')"
  start_script="${start_script/requirepass/port 0
unixsocket $socket
save \"\"
requirepass}"
  health_script="$(sed -n 's/^      test: \["CMD-SHELL", "\(.*\)"\]$/\1/p' <<< "$redis_block" | sed -e 's/\\"/"/g' -e 's/\$\$/$/g')"
  health_script="${health_script/redis-cli/redis-cli -s $socket}"
  # The redis image runs the command with BusyBox's sh; use it when it is here.
  live_sh=(sh)
  command -v busybox > /dev/null && live_sh=(busybox sh)
  PATH="$live_bin:$PATH" REDIS_PASSWORD='live-pass-123' "${live_sh[@]}" -c "$start_script" > "$SANDBOX/redis.log" 2>&1 &
  REDIS_PID=$!
  for _ in $(seq 1 50); do [[ -S "$socket" ]] && break; sleep 0.1; done
  if [[ "$(redis-cli -s "$socket" ping 2>&1)" == *NOAUTH* ]] \
    && [[ "$(REDISCLI_AUTH='live-pass-123' redis-cli -s "$socket" ping 2> /dev/null)" == PONG ]]; then
    pass "live: Redis started by the template's command requires the password"
  else
    fail "live: Redis started by the template's command requires the password"
    cat "$SANDBOX/redis.log"
  fi
  if REDIS_PASSWORD='live-pass-123' "${live_sh[@]}" -c "$health_script" 2> /dev/null \
    && ! REDIS_PASSWORD='wrong' "${live_sh[@]}" -c "$health_script" 2> /dev/null; then
    pass "live: the health check passes with the password and fails without it"
  else
    fail "live: the health check passes with the password and fails without it"
  fi
  if ! grep -qs 'live-pass-123' "/proc/$REDIS_PID/cmdline"; then
    pass "live: the password is not on the Redis process's command line"
  else
    fail "live: the password is not on the Redis process's command line"
  fi
  kill "$REDIS_PID" 2> /dev/null
  wait "$REDIS_PID" 2> /dev/null
  REDIS_PID=''
  # The empty value the installer writes while the admin image cannot send a password:
  # requirepass "" leaves the default user without one, and the health check still gets a PONG
  # (redis-cli reports the refused AUTH on stderr and goes on).
  rm -f "$socket"
  PATH="$live_bin:$PATH" REDIS_PASSWORD='' "${live_sh[@]}" -c "$start_script" > "$SANDBOX/redis.log" 2>&1 &
  REDIS_PID=$!
  for _ in $(seq 1 50); do [[ -S "$socket" ]] && break; sleep 0.1; done
  if [[ "$(redis-cli -s "$socket" ping 2>&1)" == PONG ]] \
    && REDIS_PASSWORD='' "${live_sh[@]}" -c "$health_script" 2> /dev/null; then
    pass "live: with an empty REDIS_PASSWORD, Redis wants no password and the health check passes"
  else
    fail "live: with an empty REDIS_PASSWORD, Redis wants no password and the health check passes"
    cat "$SANDBOX/redis.log"
  fi
  kill "$REDIS_PID" 2> /dev/null
  wait "$REDIS_PID" 2> /dev/null
  REDIS_PID=''
else
  pass "live Redis checks # SKIP redis-server or redis-cli is not installed"
fi

# --- Harness for the installer and the updater. docker records each call, and whether
# WATCHED_COMPOSE named a Redis password (a non-empty REDIS_PASSWORD) at that moment.
DOCKER_CALLS="$SANDBOX/docker-calls"
WATCHED_COMPOSE=''
DOCKER_PULL_STATUS=0
# The exit status of `docker run`, which the installer and the updater use to ask the admin image
# whether it reads REDIS_PASSWORD: 0 yes, 1 no, 125 a Docker error. When DOCKER_RUN_READS_IMAGE is
# set, only that image answers yes and every other one no.
DOCKER_RUN_STATUS=0
DOCKER_RUN_READS_IMAGE=''
docker() {
  local state='without password'
  if [[ "${1:-} ${2:-}" == 'image inspect' ]]; then
    return 0
  fi
  if [[ -n "$WATCHED_COMPOSE" ]] && grep -q 'REDIS_PASSWORD=[^[:space:]]' "$WATCHED_COMPOSE" 2> /dev/null; then
    state='with password'
  fi
  printf '%s | %s\n' "$*" "$state" >> "$DOCKER_CALLS"
  if [[ "$*" == compose*' pull' ]]; then
    return "$DOCKER_PULL_STATUS"
  fi
  if [[ "${1:-}" == run ]]; then
    if [[ -n "$DOCKER_RUN_READS_IMAGE" ]]; then
      local arg
      for arg in "$@"; do
        [[ "$arg" == ghcr.io/* ]] || continue
        [[ "$arg" == "$DOCKER_RUN_READS_IMAGE" ]]
        return
      done
      return 1
    fi
    return "$DOCKER_RUN_STATUS"
  fi
  return 0
}
sudo() { "$@"; }
systemctl() { return 0; }
curl() { return 6; }
sleep() { :; }

export NOMAD_DIR="$SANDBOX/nomad"
export LEGACY_NOMAD_DIR="$SANDBOX/legacy"
mkdir -p "$NOMAD_DIR"

# shellcheck source=install/install_nomad.sh
source "$INSTALLER"
# shellcheck disable=SC2034  # read by the sourced download_management_compose_file
local_ip_address='198.51.100.20'
generateRandomPass() { printf 'new-random-value'; }

# --- Case 3: a first install fills both empty items with one generated value.
NOMAD_DIR="$SANDBOX/install-fresh"
mkdir -p "$NOMAD_DIR"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=new-random-value$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && ! grep -q '=replaceme' "$NOMAD_DIR/compose.yml"; then
  pass "installer fills REDIS_PASSWORD in both services"
else
  fail "installer fills REDIS_PASSWORD in both services"
  cat "$SANDBOX/out"
fi

# --- Case 4: a re-run reuses the password the existing compose.yml holds.
NOMAD_DIR="$SANDBOX/install-rerun"
mkdir -p "$NOMAD_DIR"
sed -e 's/REDIS_PASSWORD=$/REDIS_PASSWORD=existingRedisPassword/' \
  -e 's/=replaceme/=existing-value/' "$TEMPLATE" > "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=existingRedisPassword$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && ! grep -q 'new-random-value' <(grep REDIS_PASSWORD "$NOMAD_DIR/compose.yml"); then
  pass "installer re-run keeps the Redis password of the existing compose.yml"
else
  fail "installer re-run keeps the Redis password of the existing compose.yml"
  cat "$SANDBOX/out"
fi

# --- Case 4b: the installer hands the credentials to sed in a file, never on its command line,
# where they would show in the process list, and leaves no such file behind.
NOMAD_DIR="$SANDBOX/install-argv"
mkdir -p "$NOMAD_DIR"
sed -e 's/=replaceme/=existing-value/' "$TEMPLATE" > "$NOMAD_DIR/compose.yml"
: > "$SANDBOX/sed-argv"
sed() {
  printf '%s\n' "$*" >> "$SANDBOX/sed-argv"
  command sed "$@"
}
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - APP_KEY=existing-value$' "$NOMAD_DIR/compose.yml")" == 1 ]] \
  && grep -q -- '-f ' "$SANDBOX/sed-argv" \
  && ! grep -q 'existing-value\|new-random-value' "$SANDBOX/sed-argv" \
  && [[ -z "$(find "$NOMAD_DIR" -name 'compose.yml.*')" ]]; then
  pass "installer keeps the credentials off sed's command line"
else
  fail "installer keeps the credentials off sed's command line"
  cat "$SANDBOX/out" "$SANDBOX/sed-argv"
fi
unset -f sed

# --- Case 4c: a kept password that holds anything but letters and digits is replaced by a new
# generated one in both services: Redis reads it from a double-quoted config line, where a
# backslash or a quote is not taken as written, and sed would treat & and \ in it as its own.
NOMAD_DIR="$SANDBOX/install-rerun-odd"
mkdir -p "$NOMAD_DIR"
sed -e 's/REDIS_PASSWORD=$/REDIS_PASSWORD=a\\\&b"c/' -e 's/=replaceme/=existing-value/' "$TEMPLATE" > "$NOMAD_DIR/compose.yml"
if [[ "$(grep -c '^      - REDIS_PASSWORD=a\\&b"c$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=new-random-value$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && [[ "$(grep -c 'REDIS_PASSWORD=' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && grep -q 'holds characters other than letters and digits' "$SANDBOX/out" \
  && ! grep -qF 'a\&b' "$SANDBOX/out"; then
  pass "installer re-run replaces a kept Redis password that is not letters and digits"
else
  fail "installer re-run replaces a kept Redis password that is not letters and digits"
  cat "$SANDBOX/out"
  grep REDIS_PASSWORD "$NOMAD_DIR/compose.yml"
fi

# --- Case 5: an installer from before the Redis password, which fills only the other placeholders
# of the template it downloads from main, leaves Redis without a password in both services, which
# every admin image works with.
sed -e 's|URL=replaceme|URL=http://198.51.100.20:8080|g' -e 's|APP_KEY=replaceme|APP_KEY=k|g' \
  -e 's|DB_PASSWORD=replaceme|DB_PASSWORD=p|g' -e 's|MYSQL_ROOT_PASSWORD=replaceme|MYSQL_ROOT_PASSWORD=r|g' \
  -e 's|MYSQL_PASSWORD=replaceme|MYSQL_PASSWORD=p|g' "$TEMPLATE" > "$SANDBOX/older-installer.yml"
if [[ "$(grep -c '^      - REDIS_PASSWORD=$' "$SANDBOX/older-installer.yml")" == 2 ]] \
  && ! grep -q '=replaceme' "$SANDBOX/older-installer.yml"; then
  pass "an installer that knows nothing of REDIS_PASSWORD leaves Redis without a password"
else
  fail "an installer that knows nothing of REDIS_PASSWORD leaves Redis without a password"
  grep -n 'replaceme\|REDIS_PASSWORD=' "$SANDBOX/older-installer.yml"
fi

# --- Case 5b: an admin image that does not read REDIS_PASSWORD (the `latest` image from before
# the password, or an older installed tag kept when the release lookup fails) gets an empty
# REDIS_PASSWORD in both services, so Redis runs without a password that image cannot send. The
# installer asks the image it installs.
NOMAD_DIR="$SANDBOX/install-old-image"
mkdir -p "$NOMAD_DIR"
: > "$DOCKER_CALLS"
DOCKER_RUN_STATUS=1
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && [[ "$(grep -c 'REDIS_PASSWORD=' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && ! grep -q '=replaceme' "$NOMAD_DIR/compose.yml" \
  && grep -q 'does not read REDIS_PASSWORD, so Redis runs without a password for now' "$SANDBOX/out" \
  && grep -qF 'run --rm --network none --entrypoint grep ghcr.io/hermes-os/nomad:latest -q REDIS_PASSWORD /app/start/env.js |' "$DOCKER_CALLS"; then
  pass "installer leaves REDIS_PASSWORD empty in both services while the admin image cannot send it"
else
  fail "installer leaves REDIS_PASSWORD empty in both services while the admin image cannot send it"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi
cp "$NOMAD_DIR/compose.yml" "$SANDBOX/installed-empty.yml"

# --- Case 5c: a re-run that ends on such an image leaves no password either, not even one the
# existing compose.yml holds: the admin would answer it with NOAUTH and restart forever.
NOMAD_DIR="$SANDBOX/install-rerun-old-image"
mkdir -p "$NOMAD_DIR"
sed -e 's/REDIS_PASSWORD=$/REDIS_PASSWORD=existingRedisPassword/' \
  -e 's/=replaceme/=existing-value/' "$TEMPLATE" > "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && ! grep -q 'existingRedisPassword' "$NOMAD_DIR/compose.yml"; then
  pass "installer re-run on an admin image that cannot send it leaves no Redis password"
else
  fail "installer re-run on an admin image that cannot send it leaves no Redis password"
  cat "$SANDBOX/out"
fi
DOCKER_RUN_STATUS=0

# --- Case 5d: a re-run on an admin image that reads it fills in the empty value an earlier run
# left, with one new value in both services.
NOMAD_DIR="$SANDBOX/install-rerun-empty"
mkdir -p "$NOMAD_DIR"
cp "$SANDBOX/installed-empty.yml" "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=new-random-value$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && ! grep -q 'does not read REDIS_PASSWORD' "$SANDBOX/out"; then
  pass "installer re-run fills in an empty Redis password once the admin image reads it"
else
  fail "installer re-run fills in an empty Redis password once the admin image reads it"
  cat "$SANDBOX/out"
fi

# --- Case 5e: the installer asks the image it writes into compose.yml, not `latest`. With a release
# tag pinned, only that image decides: when it reads REDIS_PASSWORD Redis gets a password, and when
# only `latest` does, neither service gets one.
admin_image_tag='v9.9.9'
NOMAD_DIR="$SANDBOX/install-pinned-reads"
mkdir -p "$NOMAD_DIR"
: > "$DOCKER_CALLS"
DOCKER_RUN_READS_IMAGE='ghcr.io/hermes-os/nomad:v9.9.9'
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && grep -qF 'run --rm --network none --entrypoint grep ghcr.io/hermes-os/nomad:v9.9.9 -q REDIS_PASSWORD /app/start/env.js |' "$DOCKER_CALLS" \
  && grep -qxF '    image: ghcr.io/hermes-os/nomad:v9.9.9' "$NOMAD_DIR/compose.yml" \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=new-random-value$' "$NOMAD_DIR/compose.yml")" == 2 ]]; then
  pass "installer gives Redis a password when the pinned admin image it installs reads it"
else
  fail "installer gives Redis a password when the pinned admin image it installs reads it"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi
NOMAD_DIR="$SANDBOX/install-pinned-old"
mkdir -p "$NOMAD_DIR"
DOCKER_RUN_READS_IMAGE='ghcr.io/hermes-os/nomad:latest'
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && grep -qxF '    image: ghcr.io/hermes-os/nomad:v9.9.9' "$NOMAD_DIR/compose.yml" \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && grep -q 'nomad:v9.9.9 does not read REDIS_PASSWORD' "$SANDBOX/out"; then
  pass "installer gives Redis no password when only latest, not the pinned image, reads it"
else
  fail "installer gives Redis no password when only latest, not the pinned image, reads it"
  cat "$SANDBOX/out"
fi
DOCKER_RUN_READS_IMAGE=''
# shellcheck disable=SC2034  # read by the sourced download_management_compose_file
admin_image_tag='latest'

# --- Case 5f: when the check itself fails (a Docker error, say), Redis gets no password either,
# and the warning says the check failed rather than blaming the image.
NOMAD_DIR="$SANDBOX/install-probe-failed"
mkdir -p "$NOMAD_DIR"
DOCKER_RUN_STATUS=125
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=$' "$NOMAD_DIR/compose.yml")" == 2 ]] \
  && grep -q 'Could not check whether ghcr.io/hermes-os/nomad:latest reads REDIS_PASSWORD' "$SANDBOX/out" \
  && ! grep -q 'does not read REDIS_PASSWORD' "$SANDBOX/out"; then
  pass "installer gives Redis no password, and says why, when it cannot check the admin image"
else
  fail "installer gives Redis no password, and says why, when it cannot check the admin image"
  cat "$SANDBOX/out"
fi
DOCKER_RUN_STATUS=0

# --- The updater. Sourcing it replaces the installer's functions of the same name.
NOMAD_DIR="$SANDBOX/nomad"
# shellcheck disable=SC1090
source <(sed -e '/^# Pre-flight checks/,$d' "$UPDATER")
NOMAD_DIR="$SANDBOX/nomad"
for fn in add_redis_password force_recreate; do
  if ! declare -F "$fn" > /dev/null; then
    fail "$fn is defined after sourcing update_nomad.sh"
    exit 1
  fi
done
generateRandomPass() { printf 'migrated-redis-password'; }
CLI_OUT="$SANDBOX/cli-out"

# The compose.yml an install from the previous template has: no REDIS_PASSWORD in either service,
# no environment or command in the redis service, and the unauthenticated health check.
awk '
  /^  [a-z-]+:/ { service = $1 }
  service == "redis:" && /^    environment:$/ { skip = 1 }
  skip { if (/^        EOF$/) skip = 0; next }
  service == "redis:" && /^      # (REDISCLI_AUTH rather|error too, so only)/ { next }
  service == "redis:" && /^      test: \["CMD-SHELL"/ { print "      test: [\"CMD\", \"redis-cli\", \"ping\"]"; next }
  service == "admin:" && /^      (# Needs to match REDIS_PASSWORD in the redis service!|- REDIS_PASSWORD=)$/ { next }
  { print }
' "$TEMPLATE" > "$SANDBOX/previous.yml"
sed 's/REDIS_PASSWORD=$/REDIS_PASSWORD=migrated-redis-password/' "$TEMPLATE" > "$SANDBOX/migrated.expected"
if ! grep -q 'REDIS_PASSWORD\|requirepass' "$SANDBOX/previous.yml" \
  && [[ "$(wc -l < "$SANDBOX/previous.yml")" -eq "$(($(wc -l < "$TEMPLATE") - 16))" ]]; then
  pass "the previous-template fixture drops exactly the Redis password lines"
else
  fail "the previous-template fixture drops exactly the Redis password lines"
fi

# check_unchanged NAME FIXTURE MESSAGE: add_redis_password leaves FIXTURE as it is, without a temp
# file, and says MESSAGE.
check_unchanged() {
  local dir
  dir="$(mktemp -d "$SANDBOX/case.XXXXXX")"
  cp "$2" "$dir/compose.yml"
  add_redis_password "$dir/compose.yml" > "$CLI_OUT" 2>&1
  local status=$?
  if [[ "$status" == 0 ]] && cmp -s "$2" "$dir/compose.yml" \
    && [[ -z "$(find "$dir" -name 'compose.yml.*')" ]] && grep -q "$3" "$CLI_OUT"; then
    pass "$1"
  else
    fail "$1 (status ${status})"
    diff "$2" "$dir/compose.yml" || true
    cat "$CLI_OUT"
  fi
}

# --- Case 6: a compose.yml from the previous template converges on the current template, byte
# for byte, with one new value in both services; the file keeps its mode, and a second run
# changes nothing.
cp "$SANDBOX/previous.yml" "$SANDBOX/converge.yml"
chmod 640 "$SANDBOX/converge.yml"
add_redis_password "$SANDBOX/converge.yml" > "$CLI_OUT" 2>&1
status=$?
if [[ "$status" == 0 ]] && cmp -s "$SANDBOX/migrated.expected" "$SANDBOX/converge.yml" \
  && [[ "$(stat -c %a "$SANDBOX/converge.yml")" == 640 ]] \
  && grep -q 'Added a Redis password to the admin and redis services' "$CLI_OUT"; then
  pass "updater: a compose.yml from the previous template converges on the current one"
else
  fail "updater: a compose.yml from the previous template converges on the current one (status ${status})"
  diff "$SANDBOX/migrated.expected" "$SANDBOX/converge.yml" || true
  cat "$CLI_OUT"
fi
check_unchanged "updater: a second run changes nothing" "$SANDBOX/converge.yml" 'already sets a Redis password; keeping it'
if command -v python3 > /dev/null && python3 -c 'import yaml' 2> /dev/null; then
  if python3 - "$SANDBOX/converge.yml" << 'EOF'
import sys, yaml
services = yaml.safe_load(open(sys.argv[1]))["services"]
redis, admin = services["redis"], services["admin"]
assert "REDIS_PASSWORD=migrated-redis-password" in redis["environment"]
assert "REDIS_PASSWORD=migrated-redis-password" in admin["environment"]
assert redis["command"][:2] == ["sh", "-c"]
assert 'requirepass "$$REDIS_PASSWORD"' in redis["command"][2].splitlines()
assert redis["healthcheck"]["test"][0] == "CMD-SHELL"
assert redis["volumes"][0].startswith("/opt/nomad/redis:/data")
EOF
  then
    pass "updater: the migrated file parses as YAML with the password in both services"
  else
    fail "updater: the migrated file parses as YAML with the password in both services"
  fi
else
  pass "updater: the migrated file parses as YAML # SKIP python3 with PyYAML is not installed"
fi

# --- Case 7: an older file with another indentation and no logging key gets the lines with its
# own indentation, before the first volumes or healthcheck key.
cat > "$SANDBOX/indented.yml" << 'EOF_YAML'
services:
    admin:
        image: ghcr.io/hermes-os/nomad:v1.36.0
        environment:
            -   REDIS_HOST=redis
            -   REDIS_PORT=6379 # the port
            -   DISABLE_COMPRESSION=false
    redis:
        image: redis:7-alpine
        restart: unless-stopped
        healthcheck:
            test: [ "CMD", "redis-cli", "ping" ]
            interval: 30s
        volumes:
            - /opt/nomad/redis:/data
EOF_YAML
cat > "$SANDBOX/indented.expected" << 'EOF_YAML'
services:
    admin:
        image: ghcr.io/hermes-os/nomad:v1.36.0
        environment:
            -   REDIS_HOST=redis
            -   REDIS_PORT=6379 # the port
            # Needs to match REDIS_PASSWORD in the redis service!
            -   REDIS_PASSWORD=migrated-redis-password
            -   DISABLE_COMPRESSION=false
    redis:
        image: redis:7-alpine
        restart: unless-stopped
        environment:
          # Needs to match REDIS_PASSWORD in the admin service! Letters and digits only; empty means no password.
          - REDIS_PASSWORD=migrated-redis-password
        # Redis reads the password from its standard input rather than from --requirepass, so it never
        # shows in the host's process list. docker-entrypoint.sh still runs Redis as its own user.
        command:
          - sh
          - -c
          - |
            exec docker-entrypoint.sh redis-server - <<EOF
            requirepass "$$REDIS_PASSWORD"
            EOF
        healthcheck:
            # REDISCLI_AUTH rather than redis-cli -a, for the same reason. redis-cli exits 0 on a NOAUTH
            # error too, so only a PONG counts.
            test: ["CMD-SHELL", "REDISCLI_AUTH=\"$$REDIS_PASSWORD\" redis-cli ping | grep -q PONG"]
            interval: 30s
        volumes:
            - /opt/nomad/redis:/data
EOF_YAML
add_redis_password "$SANDBOX/indented.yml" > "$CLI_OUT" 2>&1
if cmp -s "$SANDBOX/indented.expected" "$SANDBOX/indented.yml"; then
  pass "updater: another indentation gets the lines with its own indentation"
else
  fail "updater: another indentation gets the lines with its own indentation"
  diff "$SANDBOX/indented.expected" "$SANDBOX/indented.yml" || true
  cat "$CLI_OUT"
fi

# --- Case 8: a password the file already has is kept, in either service, and so is a file the
# migration cannot safely change, with a warning.
sed 's/REDIS_PASSWORD=$/REDIS_PASSWORD=operator-password/' "$TEMPLATE" > "$SANDBOX/has-both.yml"
check_unchanged "updater: a file with a Redis password keeps it" "$SANDBOX/has-both.yml" 'already sets a Redis password; keeping it'
sed 's/^      - REDIS_PORT=6379$/&\n      - REDIS_PASSWORD=operator-password/' "$SANDBOX/previous.yml" > "$SANDBOX/admin-only.yml"
check_unchanged "updater: a REDIS_PASSWORD in the admin service alone is kept" "$SANDBOX/admin-only.yml" 'already sets a Redis password; keeping it'
sed 's/^    container_name: nomad_redis$/&\n    command: redis-server --requirepass operator-password/' "$SANDBOX/previous.yml" > "$SANDBOX/redis-only.yml"
check_unchanged "updater: a requirepass in the redis service alone is kept" "$SANDBOX/redis-only.yml" 'already sets a Redis password; keeping it'
sed 's/^    container_name: nomad_redis$/&\n    command: redis-server --appendonly yes/' "$SANDBOX/previous.yml" > "$SANDBOX/own-command.yml"
check_unchanged "updater: a redis service with its own command is left alone" "$SANDBOX/own-command.yml" 'has its own environment, command or entrypoint'
sed 's/^      test: \["CMD", "redis-cli", "ping"\]$/      test: ["CMD-SHELL", "redis-cli ping"]/' "$SANDBOX/previous.yml" > "$SANDBOX/own-health.yml"
check_unchanged "updater: a redis service with its own health check is left alone" "$SANDBOX/own-health.yml" 'differs from the shipped template'
sed -e 's/^      - REDIS_HOST=redis$/      REDIS_HOST: redis/' -e 's/^      - REDIS_PORT=6379$/      REDIS_PORT: 6379/' "$SANDBOX/previous.yml" > "$SANDBOX/map-env.yml"
check_unchanged "updater: an admin environment without REDIS_ list items is left alone" "$SANDBOX/map-env.yml" 'differs from the shipped template'
awk '/^  [a-z-]+:/ { skip = ($1 == "redis:") } !skip' "$SANDBOX/previous.yml" > "$SANDBOX/no-redis.yml"
check_unchanged "updater: a file without a redis service is left alone" "$SANDBOX/no-redis.yml" 'no admin or no redis service'

# --- Case 9: the real generator gives both services the same 32-character value, and it never
# reaches awk's command line, which every process on the host can read.
unset -f generateRandomPass
# shellcheck disable=SC1090
source <(sed -n '/^generateRandomPass() {$/,/^}$/p' "$UPDATER")
REAL_AWK="$(type -P awk)"
FAKE_AWK_BIN="$SANDBOX/fake-awk-bin"
mkdir -p "$FAKE_AWK_BIN"
cat > "$FAKE_AWK_BIN/awk" << EOF_AWK
#!/bin/bash
printf '%s\n' "\$@" >> "$SANDBOX/awk-args"
exec "$REAL_AWK" "\$@"
EOF_AWK
chmod +x "$FAKE_AWK_BIN/awk"
cp "$SANDBOX/previous.yml" "$SANDBOX/random.yml"
PATH="$FAKE_AWK_BIN:$PATH" add_redis_password "$SANDBOX/random.yml" > "$CLI_OUT" 2>&1
mapfile -t values < <(sed -n 's/^      - REDIS_PASSWORD=//p' "$SANDBOX/random.yml")
if [[ "${#values[@]}" == 2 && "${values[0]}" == "${values[1]}" && "${values[0]}" =~ ^[A-Za-z0-9]{32}$ ]] \
  && [[ -s "$SANDBOX/awk-args" ]] && ! grep -qF "${values[0]}" "$SANDBOX/awk-args"; then
  pass "updater: one random 32-character password in both services, never on awk's command line"
else
  fail "updater: one random 32-character password in both services, never on awk's command line"
  cat "$CLI_OUT"
fi
generateRandomPass() { printf 'migrated-redis-password'; }

# --- Case 10: force_recreate adds the password after the images are pulled and before the
# containers are recreated, so both services start with it.
cp "$SANDBOX/previous.yml" "$NOMAD_DIR/compose.yml"
: > "$DOCKER_CALLS"
WATCHED_COMPOSE="$NOMAD_DIR/compose.yml"
force_recreate > "$CLI_OUT" 2>&1
recreate_status=$?
if [[ "$recreate_status" == 0 ]] \
  && grep -q '^compose .* pull | without password$' "$DOCKER_CALLS" \
  && grep -q '^compose .* up -d --force-recreate --build | with password$' "$DOCKER_CALLS" \
  && cmp -s "$SANDBOX/migrated.expected" "$NOMAD_DIR/compose.yml"; then
  pass "updater: force_recreate recreates the containers with the password in place"
else
  fail "updater: force_recreate recreates the containers with the password in place (status ${recreate_status})"
  cat "$CLI_OUT" "$DOCKER_CALLS"
fi

# --- Case 11: a failed pull stops the update before compose.yml gets a password, so the admin
# image already on the host never meets a Redis that wants one.
cp "$SANDBOX/previous.yml" "$NOMAD_DIR/compose.yml"
: > "$DOCKER_CALLS"
DOCKER_PULL_STATUS=1
(force_recreate) > "$CLI_OUT" 2>&1
recreate_status=$?
DOCKER_PULL_STATUS=0
WATCHED_COMPOSE=''
if [[ "$recreate_status" != 0 ]] && cmp -s "$SANDBOX/previous.yml" "$NOMAD_DIR/compose.yml" \
  && ! grep -q ' up -d' "$DOCKER_CALLS"; then
  pass "updater: a failed pull leaves compose.yml without a Redis password"
else
  fail "updater: a failed pull leaves compose.yml without a Redis password (status ${recreate_status})"
  cat "$CLI_OUT" "$DOCKER_CALLS"
fi

# --- Case 12: an admin image that does not read REDIS_PASSWORD, as compose.yml can still name
# when the latest release could not be resolved, gets no Redis password, and the updater asks the
# image compose.yml names.
: > "$DOCKER_CALLS"
DOCKER_RUN_STATUS=1
check_unchanged "updater: no Redis password while the admin image cannot send one" \
  "$SANDBOX/previous.yml" 'does not read REDIS_PASSWORD'
DOCKER_RUN_STATUS=0
admin_image="$(sed -n 's/^    image: \(ghcr\.io\/hermes-os\/nomad:.*\)$/\1/p' "$SANDBOX/previous.yml")"
if [[ -n "$admin_image" ]] \
  && grep -qF "run --rm --network none --entrypoint grep ${admin_image} -q REDIS_PASSWORD /app/start/env.js |" "$DOCKER_CALLS"; then
  pass "updater: asks the admin image compose.yml names whether it reads REDIS_PASSWORD"
else
  fail "updater: asks the admin image compose.yml names whether it reads REDIS_PASSWORD"
  cat "$DOCKER_CALLS"
fi

# --- Case 12b: when the check fails, no password is added either, and the warning says so.
DOCKER_RUN_STATUS=125
check_unchanged "updater: no Redis password, and a warning that says why, when the check fails" \
  "$SANDBOX/previous.yml" 'Could not check whether the admin image named in'
DOCKER_RUN_STATUS=0

# --- Case 13: the installer's empty password is filled in, in both services and nowhere else,
# once the admin image reads it, and a second run keeps the value.
sed 's/^\(      - REDIS_PASSWORD=\)$/\1migrated-redis-password/' "$SANDBOX/installed-empty.yml" > "$SANDBOX/filled.expected"
cp "$SANDBOX/installed-empty.yml" "$SANDBOX/fill.yml"
add_redis_password "$SANDBOX/fill.yml" > "$CLI_OUT" 2>&1
status=$?
if [[ "$status" == 0 ]] && cmp -s "$SANDBOX/filled.expected" "$SANDBOX/fill.yml" \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=migrated-redis-password$' "$SANDBOX/fill.yml")" == 2 ]] \
  && grep -q 'Added a Redis password to the admin and redis services' "$CLI_OUT"; then
  pass "updater: fills in the installer's empty Redis password in both services"
else
  fail "updater: fills in the installer's empty Redis password in both services (status ${status})"
  diff "$SANDBOX/filled.expected" "$SANDBOX/fill.yml" || true
  cat "$CLI_OUT"
fi
check_unchanged "updater: a second run keeps the filled-in password" "$SANDBOX/fill.yml" 'already sets a Redis password; keeping it'

# --- Case 14: the empty password stays empty while the admin image cannot send one.
DOCKER_RUN_STATUS=1
check_unchanged "updater: the installer's empty Redis password stays empty while the admin image cannot send one" \
  "$SANDBOX/installed-empty.yml" 'does not read REDIS_PASSWORD'
DOCKER_RUN_STATUS=0

# --- Case 15: an empty REDIS_PASSWORD outside the template's form is not a password to keep, nor
# one to fill in: the file is left alone with the warning for a file that differs from the template.
sed 's/^      - REDIS_PORT=6379$/&\n      - REDIS_PASSWORD=/' "$SANDBOX/previous.yml" > "$SANDBOX/admin-empty-only.yml"
check_unchanged "updater: an empty REDIS_PASSWORD outside the template's form is left alone" \
  "$SANDBOX/admin-empty-only.yml" 'differs from the shipped template'

# --- Case 16: force_recreate fills in the empty password after the pull and before the
# containers are recreated.
cp "$SANDBOX/installed-empty.yml" "$NOMAD_DIR/compose.yml"
: > "$DOCKER_CALLS"
WATCHED_COMPOSE="$NOMAD_DIR/compose.yml"
force_recreate > "$CLI_OUT" 2>&1
recreate_status=$?
WATCHED_COMPOSE=''
if [[ "$recreate_status" == 0 ]] \
  && grep -q '^compose .* pull | without password$' "$DOCKER_CALLS" \
  && grep -q '^compose .* up -d --force-recreate --build | with password$' "$DOCKER_CALLS" \
  && [[ "$(grep -c '^      - REDIS_PASSWORD=migrated-redis-password$' "$NOMAD_DIR/compose.yml")" == 2 ]]; then
  pass "updater: force_recreate recreates the containers with the filled-in password"
else
  fail "updater: force_recreate recreates the containers with the filled-in password (status ${recreate_status})"
  cat "$CLI_OUT" "$DOCKER_CALLS"
fi

# --- Case 17: the installer's empty form with a health check of the operator's own is left alone:
# one that does not authenticate would turn Redis unhealthy and hold the admin back, and one that
# mentions REDIS_PASSWORD is no password while both items are empty.
# with_test FIXTURE NEW_TEST OUT: FIXTURE with the template's health check test line replaced.
with_test() {
  OLD_TEST="$TEST_LINE" NEW_TEST="$2" awk '$0 == ENVIRON["OLD_TEST"] { print ENVIRON["NEW_TEST"]; next } { print }' "$1" > "$3"
}
with_test "$SANDBOX/installed-empty.yml" '      test: ["CMD-SHELL", "redis-cli ping | grep -q PONG"]' "$SANDBOX/empty-own-test.yml"
with_test "$SANDBOX/installed-empty.yml" '      test: ["CMD-SHELL", "redis-cli -a \"$$REDIS_PASSWORD\" ping | grep -q PONG"]' "$SANDBOX/empty-own-auth-test.yml"
if ! cmp -s "$SANDBOX/installed-empty.yml" "$SANDBOX/empty-own-test.yml" \
  && ! cmp -s "$SANDBOX/installed-empty.yml" "$SANDBOX/empty-own-auth-test.yml"; then
  check_unchanged "updater: the empty form with a health check that does not authenticate is left alone" \
    "$SANDBOX/empty-own-test.yml" 'differs from the shipped template'
  check_unchanged "updater: the empty form with a health check that names REDIS_PASSWORD is left alone" \
    "$SANDBOX/empty-own-auth-test.yml" 'differs from the shipped template'
else
  fail "updater: the health check fixtures differ from the installer's empty form"
fi

if ((failures > 0)); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
