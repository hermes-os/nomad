#!/bin/bash
#
# update_image_tag_test.sh
#
# Both update paths rewrite the admin image tag in the deployed compose.yml:
#   - install/sidecar-updater/update-watcher.sh (in-app: perform_update)
#   - install/update_nomad.sh (CLI: pin_admin_image_to_latest_release)
# Each must refuse a tag that is not "latest" or a release tag (the tag is
# spliced into a sed expression on the host's compose.yml), pull the new admin
# image BEFORE compose.yml names it, and put the previous tag back when a later
# step fails, so compose.yml never points at an image that is not on disk. The
# CLI path also moves the tag only forward, so an early-access prerelease is
# never replaced by an older release.
# docker, curl and sleep are stubs; everything happens in a temp sandbox.
#
# Usage:  bash install/tests/update_image_tag_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2329
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WATCHER="$REPO_ROOT/install/sidecar-updater/update-watcher.sh"
UPDATER="$REPO_ROOT/install/update_nomad.sh"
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

# --- Harness: docker records every call and fails the stages the case asks for.
DOCKER_CALLS="$SANDBOX/docker-calls"
FAIL_ADMIN_PULL=0
FAIL_COMPOSE_PULL=0
FAIL_UP_SERVICE=''
# How many `up` calls for FAIL_UP_SERVICE fail before the next one succeeds (0: all fail).
FAIL_UP_TIMES=0
UP_FAILURES=0
# Each `up -d --no-deps admin` also records the admin tag compose.yml names at that moment.
ADMIN_UPS="$SANDBOX/admin-ups"
docker() {
  printf '%s\n' "$*" >> "$DOCKER_CALLS"
  case "$*" in
    "pull "*) return "$FAIL_ADMIN_PULL" ;;
    *" pull") return "$FAIL_COMPOSE_PULL" ;;
  esac
  if [[ "$*" == *"up -d --no-deps admin" ]]; then
    admin_tag "$COMPOSE_FILE" >> "$ADMIN_UPS"
  fi
  if [[ -n "$FAIL_UP_SERVICE" && "$*" == *"up -d --no-deps ${FAIL_UP_SERVICE}" ]]; then
    if (( FAIL_UP_TIMES == 0 || UP_FAILURES < FAIL_UP_TIMES )); then
      UP_FAILURES=$((UP_FAILURES + 1))
      return 1
    fi
  fi
  return 0
}
sleep() { :; }
CURL_REDIRECT=''
CURL_STATUS=0
curl() {
  printf '%s' "$CURL_REDIRECT"
  return "$CURL_STATUS"
}

# The CLI updater reads NOMAD_DIR at source time; point it at the sandbox first.
export NOMAD_DIR="$SANDBOX/nomad"
export LEGACY_NOMAD_DIR="$SANDBOX/legacy"
mkdir -p "$NOMAD_DIR"

# Source only the function definitions of each script (main flows stripped).
# shellcheck disable=SC1090
source <(sed -e '/^# Main watch loop/,$d' "$WATCHER")
trap - SIGTERM SIGINT
# shellcheck disable=SC1090
source <(sed -e '/^# Pre-flight checks/,$d' "$UPDATER")

for fn in perform_update is_valid_image_tag restore_compose_file pin_admin_image_to_latest_release release_is_newer; do
  if ! declare -F "$fn" > /dev/null; then
    fail "$fn is defined after sourcing"
    exit 1
  fi
done

COMPOSE_FILE="$SANDBOX/compose.yml"
LOG_FILE="$SANDBOX/update-log"
STATUS_FILE="$SANDBOX/update-status"
BACKUP_FILE="$COMPOSE_FILE.pre-update"

# Writes a deployed compose.yml whose admin image has tag $1 (default v1.35.3).
seed_compose() {
  cat > "$COMPOSE_FILE" <<YAML
services:
  admin:
    image: ghcr.io/hermes-os/nomad:${1:-v1.35.3}
  dozzle:
    environment:
      - DOZZLE_ENABLE_SHELL=false
YAML
  rm -f "$BACKUP_FILE"
  : > "$DOCKER_CALLS"
  : > "$LOG_FILE"
  rm -f "$STATUS_FILE"
  FAIL_ADMIN_PULL=0
  FAIL_COMPOSE_PULL=0
  FAIL_UP_SERVICE=''
  FAIL_UP_TIMES=0
  UP_FAILURES=0
  : > "$ADMIN_UPS"
}

admin_tag() {
  sed -n 's|^[[:space:]]*image: ghcr\.io/hermes-os/nomad:||p' "$1"
}

status_stage() {
  sed -n 's|^[[:space:]]*"stage": "\([a-z]*\)",$|\1|p' "$STATUS_FILE"
}

# --- Tag validation shared by both sides.
for tag in latest v1.36.0 1.36.0 v1.36.0-rc.1 v1.36.0-beta.1; do
  if is_valid_image_tag "$tag"; then
    pass "accepts tag '${tag}'"
  else
    fail "accepts tag '${tag}'"
  fi
done
for tag in 'v1.36.0|x' 'v1.36.0&y' 'v1.36' '' 'latest;rm -rf /' 'v1.36.0 ' '../x' $'v1.36.0\nevil'; do
  if ! is_valid_image_tag "$tag"; then
    pass "rejects tag '${tag//$'\n'/\\n}'"
  else
    fail "rejects tag '${tag//$'\n'/\\n}'"
  fi
done

# --- Watcher case 1: an invalid tag is refused before anything is touched.
seed_compose
if ! perform_update 'v1.36.2|evil' > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]] \
  && [[ "$(status_stage)" == 'error' ]] \
  && grep -q 'Refusing target image tag' "$LOG_FILE"; then
  pass "watcher: invalid tag fails with status error and no docker call"
else
  fail "watcher: invalid tag fails with status error and no docker call"
  cat "$LOG_FILE"
fi

# --- Watcher case 2: a failed admin pull leaves compose.yml untouched and makes no backup.
seed_compose
FAIL_ADMIN_PULL=1
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -e "$BACKUP_FILE" ]] \
  && grep -qx 'pull ghcr.io/hermes-os/nomad:v1.36.2' "$DOCKER_CALLS" \
  && ! grep -q 'compose .* pull' "$DOCKER_CALLS" \
  && ! grep -q 'up -d' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: failed admin pull leaves compose.yml on the previous tag"
else
  fail "watcher: failed admin pull leaves compose.yml on the previous tag"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 3: a successful update pulls the admin image, then rewrites the tag,
# keeps a pre-update copy and recreates every service.
seed_compose
if perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.2' ]] \
  && [[ "$(admin_tag "$BACKUP_FILE")" == 'v1.35.3' ]] \
  && [[ "$(grep -n 'pull ghcr.io/hermes-os/nomad:v1.36.2' "$DOCKER_CALLS" | cut -d: -f1)" -lt "$(grep -n 'compose .* pull' "$DOCKER_CALLS" | head -n1 | cut -d: -f1)" ]] \
  && [[ "$(grep -c 'up -d --no-deps' "$DOCKER_CALLS")" -eq 4 ]] \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: successful update pulls first, pins second and keeps a pre-update copy"
else
  fail "watcher: successful update pulls first, pins second and keeps a pre-update copy"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 4: a failed compose pull of the other images restores the previous tag.
seed_compose
FAIL_COMPOSE_PULL=1
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && grep -q 'Restored compose.yml' "$LOG_FILE" \
  && ! grep -q 'up -d' "$DOCKER_CALLS"; then
  pass "watcher: failed compose pull restores the previous tag"
else
  fail "watcher: failed compose pull restores the previous tag"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 5: when the new admin never starts, the previous tag comes back and the
# previous admin is started again (its container was removed before the failed start).
seed_compose
FAIL_UP_SERVICE='admin'
FAIL_UP_TIMES=1
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ -e "$BACKUP_FILE" ]] \
  && [[ "$(status_stage)" == 'error' ]] \
  && [[ "$(tr '\n' ' ' < "$ADMIN_UPS")" == 'v1.36.2 v1.35.3 ' ]] \
  && grep -q 'Previous admin container is running again' "$LOG_FILE" \
  && ! grep -q 'up -d --no-deps mysql' "$DOCKER_CALLS"; then
  pass "watcher: failed admin recreate restores the previous tag and restarts the previous admin"
else
  fail "watcher: failed admin recreate restores the previous tag and restarts the previous admin"
  cat "$LOG_FILE" "$DOCKER_CALLS" "$ADMIN_UPS"
fi

# --- Watcher case 5b: when the previous admin cannot start either, the log says what to run.
seed_compose
FAIL_UP_SERVICE='admin'
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && grep -q 'Could not start the previous admin container; run start_nomad.sh' "$LOG_FILE"; then
  pass "watcher: an admin that cannot start at all is reported with the way out"
else
  fail "watcher: an admin that cannot start at all is reported with the way out"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 6: once the new admin runs, a later service failure keeps the new tag
# (the image is on disk) and leaves the pre-update copy for the operator.
seed_compose
FAIL_UP_SERVICE='mysql'
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.2' ]] \
  && [[ "$(admin_tag "$BACKUP_FILE")" == 'v1.35.3' ]] \
  && grep -q "previous compose.yml is at ${BACKUP_FILE}" "$LOG_FILE"; then
  pass "watcher: failure after the admin started keeps the new tag and the backup"
else
  fail "watcher: failure after the admin started keeps the new tag and the backup"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 7: the Dozzle migration still runs inside perform_update, before the sed.
seed_compose
printf '      - DOZZLE_ENABLE_SHELL=true\n' >> "$COMPOSE_FILE"
if perform_update latest > /dev/null 2>&1 \
  && grep -q 'DOZZLE_ENABLE_SHELL=false' "$COMPOSE_FILE" \
  && ! grep -q 'DOZZLE_ENABLE_SHELL=true' "$COMPOSE_FILE" \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'latest' ]]; then
  pass "watcher: 'latest' is accepted and the Dozzle migration still applies"
else
  fail "watcher: 'latest' is accepted and the Dozzle migration still applies"
  cat "$LOG_FILE"
fi

# --- CLI case 1: a resolvable release whose image pulls is written into compose.yml.
seed_compose
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.2' ]] \
  && [[ "$(grep -n 'pull ghcr.io/hermes-os/nomad:v1.36.2' "$DOCKER_CALLS" | cut -d: -f1)" -eq 1 ]]; then
  pass "cli: update_nomad.sh moves the pinned tag to the latest release after pulling it"
else
  fail "cli: update_nomad.sh moves the pinned tag to the latest release after pulling it"
  cat "$SANDBOX/out"
fi

# --- CLI case 2: a failed pull keeps the current tag.
seed_compose
FAIL_ADMIN_PULL=1
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]]; then
  pass "cli: failed pull keeps the current tag"
else
  fail "cli: failed pull keeps the current tag"
  cat "$SANDBOX/out"
fi

# --- CLI case 3: a malformed release tag never reaches sed or docker.
seed_compose
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2|evil'
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]]; then
  pass "cli: malformed release tag keeps the current tag and pulls nothing"
else
  fail "cli: malformed release tag keeps the current tag and pulls nothing"
  cat "$SANDBOX/out"
fi

# --- CLI case 4: offline (no release lookup) keeps the current tag.
seed_compose
CURL_REDIRECT=''
CURL_STATUS=6
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]]; then
  pass "cli: unreachable release lookup keeps the current tag"
else
  fail "cli: unreachable release lookup keeps the current tag"
  cat "$SANDBOX/out"
fi

# --- CLI case 5: while nothing is published, GitHub redirects /releases/latest to /releases.
# That is reported as no release rather than as a malformed tag, and nothing is pulled.
seed_compose
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases'
CURL_STATUS=0
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]] \
  && grep -q 'No published Nomad release found' "$SANDBOX/out" \
  && ! grep -q 'Unexpected release tag' "$SANDBOX/out"; then
  pass "cli: no published release keeps the current tag without a malformed-tag warning"
else
  fail "cli: no published release keeps the current tag without a malformed-tag warning"
  cat "$SANDBOX/out"
fi

# --- CLI case 6: an early-access prerelease is kept when the latest release is older:
# the older admin would run against a database the prerelease already migrated.
seed_compose v1.36.0-rc.1
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.35.3'
CURL_STATUS=0
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.0-rc.1' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]]; then
  pass "cli: a prerelease is kept when the latest release is older"
else
  fail "cli: a prerelease is kept when the latest release is older"
  cat "$SANDBOX/out"
fi

# --- CLI case 7: a prerelease moves to its own release once that is published.
seed_compose v1.36.0-rc.1
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.0'
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.0' ]] \
  && grep -qx 'pull ghcr.io/hermes-os/nomad:v1.36.0' "$DOCKER_CALLS"; then
  pass "cli: a prerelease moves to its own release"
else
  fail "cli: a prerelease moves to its own release"
  cat "$SANDBOX/out"
fi

# --- CLI case 8: which installed tags move to which release ("installed|release|moves").
for row in \
  'latest|v1.36.2|yes' \
  '|v1.36.2|yes' \
  'v1.35.3|v1.36.2|yes' \
  '1.35.3|v1.36.2|yes' \
  'v1.9.0|v1.10.0|yes' \
  'v1.36.0-rc.1|v1.36.0|yes' \
  'v1.36.0-rc.2|v1.37.0|yes' \
  'v1.36.0-rc.1|v1.35.3|no' \
  'v1.36.2|v1.36.2|no' \
  'v1.10.0|v1.9.0|no' \
  'v2.0.0|v1.36.0|no'; do
  IFS='|' read -r installed release moves <<< "$row"
  if release_is_newer "$installed" "$release"; then got=yes; else got=no; fi
  if [[ "$got" == "$moves" ]]; then
    pass "cli: '${installed}' against release ${release} moves: ${moves}"
  else
    fail "cli: '${installed}' against release ${release} moves: ${moves} (got ${got})"
  fi
done

# --- CLI case 9: force_recreate pins before it pulls and recreates.
pin_line=$(sed -n '/^force_recreate() {/,/^}/p' "$UPDATER" | grep -n '^[[:space:]]*pin_admin_image_to_latest_release ' | head -n1 | cut -d: -f1)
pull_line=$(sed -n '/^force_recreate() {/,/^}/p' "$UPDATER" | grep -n 'docker compose .* pull' | head -n1 | cut -d: -f1)
if [[ -n "$pin_line" && -n "$pull_line" && "$pin_line" -lt "$pull_line" ]]; then
  pass "cli: force_recreate pins the admin image before pulling"
else
  fail "cli: force_recreate pins the admin image before pulling"
fi

if (( failures > 0 )); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
