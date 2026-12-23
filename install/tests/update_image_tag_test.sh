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
# step fails, so compose.yml never points at an image that is not on disk. When
# the new admin does not start, or does not pass its healthcheck in time, the
# watcher also starts the previous one again; it removes old images only after
# a healthy admin, and keeps the previous admin image. A failed update keeps its
# "error" status until the next request.
# The CLI path also moves the tag only forward, so an early-access prerelease is
# never replaced by an older release, unless the image of the installed tag is
# neither on the host nor pullable (a tag kept from an upstream installation).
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

# --- Harness: docker records every call and fails the stages the case asks for. `image
# inspect` only reports whether an image is on disk (DOCKER_INSPECT_STATUS) and is not recorded.
# FAIL_PULL_TAG makes `docker pull` of that admin tag fail, whatever FAIL_ADMIN_PULL says.
# Each admin start also records the admin tag compose.yml names at that moment (ADMIN_STARTS);
# FAIL_ADMIN_TAG makes the admin fail to start while compose.yml names that tag, and
# LOSE_BACKUP=1 then also deletes the pre-update copy, so it cannot be restored.
# `compose ps` and `inspect` (the watcher's health check) are not recorded either: `inspect`
# prints the next line of HEALTH_STATES ("<state> <health> <restarts>"; the last line repeats,
# and the default is a healthy admin). `config --images` prints the images compose.yml names.
# IMAGE_IDS holds "<ref> <id>" lines: `image inspect --format` prints a ref's id, `tag`
# moves a ref, and a pull of a ref in PULL_MOVES ("<ref> <new id>") moves it there.
# DOCKER_IMAGES holds "<id> <repo>:<tag>" lines that `images` lists. `images --filter
# dangling=true` lists the ids in DANGLING_IDS that no ref in IMAGE_IDS names.
DOCKER_CALLS="$SANDBOX/docker-calls"
ADMIN_STARTS="$SANDBOX/admin-starts"
HEALTH_STATES="$SANDBOX/health-states"
HEALTH_POLLS="$SANDBOX/health-polls"
IMAGE_IDS="$SANDBOX/image-ids"
PULL_MOVES=''
DOCKER_IMAGES=''
DANGLING_IDS=''
FAIL_ADMIN_PULL=0
FAIL_PULL_TAG=''
FAIL_COMPOSE_PULL=0
FAIL_UP_SERVICE=''
FAIL_ADMIN_TAG=''
LOSE_BACKUP=0
DOCKER_INSPECT_STATUS=0
docker() {
  local n state
  if [[ "${1:-} ${2:-}" == 'image inspect' ]]; then
    if [[ "${3:-}" == --format ]]; then
      awk -v ref="$5" '$1 == ref { print $2 }' "$IMAGE_IDS"
    fi
    return "$DOCKER_INSPECT_STATUS"
  fi
  case "$*" in
    "compose "*" ps -a -q admin") echo admin-container; return 0 ;;
    "compose "*" config --images") sed -n 's|^[[:space:]]*image:[[:space:]]*||p' "$COMPOSE_FILE"; return 0 ;;
    "inspect "*)
      n=$(( $(cat "$HEALTH_POLLS") + 1 ))
      echo "$n" > "$HEALTH_POLLS"
      state=$(sed -n "${n}p" "$HEALTH_STATES")
      [[ -n "$state" ]] || state=$(tail -n1 "$HEALTH_STATES")
      echo "${state:-running healthy 0}"
      return 0
      ;;
    "images "*"--filter"*)
      [[ -n "$DANGLING_IDS" ]] && awk 'NR == FNR { named[$2] = 1; next } !($1 in named)' "$IMAGE_IDS" - <<< "$DANGLING_IDS"
      return 0
      ;;
    "images "*"{{.Repository}} {{.ID}}"*) [[ -n "$DOCKER_IMAGES" ]] && awk '{ sub(/:.*/, "", $2); print $2, $1 }' <<< "$DOCKER_IMAGES"; return 0 ;;
    "images "*) [[ -n "$DOCKER_IMAGES" ]] && printf '%s\n' "$DOCKER_IMAGES"; return 0 ;;
  esac
  printf '%s\n' "$*" >> "$DOCKER_CALLS"
  if [[ -n "$FAIL_PULL_TAG" && "$*" == "pull ghcr.io/hermes-os/nomad:${FAIL_PULL_TAG}" ]]; then
    return 1
  fi
  case "$*" in
    "tag "*)
      awk -v ref="$3" '$1 != ref' "$IMAGE_IDS" > "$IMAGE_IDS.new"
      printf '%s %s\n' "$3" "$2" >> "$IMAGE_IDS.new"
      mv "$IMAGE_IDS.new" "$IMAGE_IDS"
      return 0
      ;;
    "pull "*)
      if [[ -n "$PULL_MOVES" && "$FAIL_ADMIN_PULL" == 0 ]]; then
        read -r ref new_id <<< "$PULL_MOVES"
        if [[ "$2" == "$ref" ]]; then
          awk -v ref="$ref" '$1 != ref' "$IMAGE_IDS" > "$IMAGE_IDS.new"
          printf '%s %s\n' "$ref" "$new_id" >> "$IMAGE_IDS.new"
          mv "$IMAGE_IDS.new" "$IMAGE_IDS"
        fi
      fi
      return "$FAIL_ADMIN_PULL"
      ;;
    *" pull") return "$FAIL_COMPOSE_PULL" ;;
    *"up -d --no-deps admin")
      admin_tag "$COMPOSE_FILE" >> "$ADMIN_STARTS"
      if [[ -n "$FAIL_ADMIN_TAG" && "$(admin_tag "$COMPOSE_FILE")" == "$FAIL_ADMIN_TAG" ]]; then
        [[ "$LOSE_BACKUP" == 1 ]] && rm -f "$BACKUP_FILE"
        return 1
      fi
      ;;
  esac
  if [[ -n "$FAIL_UP_SERVICE" && "$*" == *"up -d --no-deps ${FAIL_UP_SERVICE}" ]]; then
    return 1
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
  : > "$ADMIN_STARTS"
  : > "$LOG_FILE"
  rm -f "$STATUS_FILE"
  FAIL_ADMIN_PULL=0
  FAIL_PULL_TAG=''
  FAIL_COMPOSE_PULL=0
  FAIL_UP_SERVICE=''
  FAIL_ADMIN_TAG=''
  LOSE_BACKUP=0
  DOCKER_INSPECT_STATUS=0
  : > "$HEALTH_STATES"
  echo 0 > "$HEALTH_POLLS"
  : > "$IMAGE_IDS"
  PULL_MOVES=''
  DOCKER_IMAGES=''
  DANGLING_IDS=''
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

# --- Watcher case 2: a failed admin pull keeps the admin tag in compose.yml and makes no backup.
seed_compose
FAIL_ADMIN_PULL=1
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ ! -e "$BACKUP_FILE" ]] \
  && grep -qx 'pull ghcr.io/hermes-os/nomad:v1.36.2' "$DOCKER_CALLS" \
  && ! grep -q 'compose .* pull' "$DOCKER_CALLS" \
  && ! grep -q 'up -d' "$DOCKER_CALLS" \
  && grep -q 'v1.36.2; the admin image tag in compose.yml was left unchanged' "$LOG_FILE" \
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

# --- Watcher case 5: when the new admin never starts, the previous tag comes back, and the
# previous admin is started again from it: its container was already removed. Here no admin
# starts at all, so the log says how to start it by hand.
seed_compose
FAIL_UP_SERVICE='admin'
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ -e "$BACKUP_FILE" ]] \
  && [[ "$(status_stage)" == 'error' ]] \
  && [[ "$(grep -c 'up -d --no-deps admin$' "$DOCKER_CALLS")" -eq 2 ]] \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2 v1.35.3' ]] \
  && grep -q "WARNING: Could not restart the previous admin; run 'docker compose up -d' in /opt/nomad" "$LOG_FILE"; then
  pass "watcher: failed admin recreate restores the previous tag and tries to start that admin again"
else
  fail "watcher: failed admin recreate restores the previous tag and tries to start that admin again"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 5b: when only the new admin fails to start, the previous one runs again.
seed_compose
FAIL_ADMIN_TAG='v1.36.2'
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2 v1.35.3' ]] \
  && grep -q 'Restarted the previous admin' "$LOG_FILE" \
  && ! grep -q 'up -d --no-deps mysql' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: the previous admin runs again after the new one fails to start"
else
  fail "watcher: the previous admin runs again after the new one fails to start"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 5c: without the pre-update copy, compose.yml still names the new tag, so
# starting the admin again would only retry it. The log names the previous tag to put back
# instead, since the copy it would point at is gone.
seed_compose
FAIL_ADMIN_TAG='v1.36.2'
LOSE_BACKUP=1
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2' ]] \
  && grep -q 'WARNING: Could not restore compose.yml' "$LOG_FILE" \
  && grep -q "WARNING: The previous admin was not restarted; set the admin image tag in .*compose.yml back to v1.35.3 (.*compose.yml.pre-update has it, if it is still there), then run 'docker compose up -d' in /opt/nomad" "$LOG_FILE" \
  && ! grep -q 'Could not restart the previous admin' "$LOG_FILE" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: without the pre-update copy the new tag is not started again, and the log names the tag to put back"
else
  fail "watcher: without the pre-update copy the new tag is not started again, and the log names the tag to put back"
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

# --- Watcher case 8: a new admin that keeps restarting (a migration that crashes the
# entrypoint) fails the update at once and the previous admin runs again. No other service
# is recreated, no image is removed, and the status says what happened.
seed_compose
printf '%s\n' 'running starting 0' 'restarting starting 1' 'running starting 2' 'restarting starting 3' > "$HEALTH_STATES"
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2 v1.35.3' ]] \
  && [[ "$(cat "$HEALTH_POLLS")" -eq 4 ]] \
  && grep -q 'ERROR: The new admin container restarted 3 times' "$LOG_FILE" \
  && grep -q 'Restarted the previous admin' "$LOG_FILE" \
  && ! grep -q 'up -d --no-deps mysql' "$DOCKER_CALLS" \
  && ! grep -q '^rmi ' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'error' ]] \
  && grep -q '"message": "The new admin did not become healthy, so the previous version v1.35.3 was started again - check logs"' "$STATUS_FILE"; then
  pass "watcher: a crash-looping new admin rolls back to the previous one without waiting out the time limit"
else
  fail "watcher: a crash-looping new admin rolls back to the previous one without waiting out the time limit"
  cat "$LOG_FILE" "$DOCKER_CALLS" "$STATUS_FILE"
fi

# --- Watcher case 8b: a new admin container that stopped fails at once too.
seed_compose
printf '%s\n' 'exited none 0' > "$HEALTH_STATES"
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ "$(cat "$HEALTH_POLLS")" -eq 1 ]] \
  && grep -q 'ERROR: The new admin container stopped (state: exited)' "$LOG_FILE" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: a new admin container that stopped rolls back at once"
else
  fail "watcher: a new admin container that stopped rolls back at once"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 8c: a new admin that runs but never passes its healthcheck rolls back
# once the time limit is up (300 s, polled every 5 s).
seed_compose
printf '%s\n' 'running starting 0' 'running unhealthy 0' > "$HEALTH_STATES"
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.35.3' ]] \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2 v1.35.3' ]] \
  && [[ "$(cat "$HEALTH_POLLS")" -eq 60 ]] \
  && grep -q 'ERROR: The new admin was not healthy after 300s (last state: running unhealthy 0)' "$LOG_FILE" \
  && ! grep -q 'up -d --no-deps mysql' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: a new admin that never becomes healthy rolls back after the time limit"
else
  fail "watcher: a new admin that never becomes healthy rolls back after the time limit"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 8d: a new admin that is slow to pass its healthcheck is waited for, and
# the update goes on once it does.
seed_compose
printf '%s\n' 'running starting 0' 'running starting 0' 'running unhealthy 0' 'running healthy 1' > "$HEALTH_STATES"
if perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.2' ]] \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2' ]] \
  && [[ "$(grep -c 'up -d --no-deps' "$DOCKER_CALLS")" -eq 4 ]] \
  && grep -q 'The new admin is healthy' "$LOG_FILE" \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: the update goes on once the new admin passes its healthcheck"
else
  fail "watcher: the update goes on once the new admin passes its healthcheck"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 8e: an admin without a healthcheck counts once it has run for 30 s.
seed_compose
printf '%s\n' 'running none 0' > "$HEALTH_STATES"
if perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(cat "$HEALTH_POLLS")" -eq 7 ]] \
  && grep -q 'has no healthcheck and has run for 30s without a restart' "$LOG_FILE" \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: an admin without a healthcheck counts once it has run for 30 s"
else
  fail "watcher: an admin without a healthcheck counts once it has run for 30 s"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 8f: from 'latest' to 'latest', the pull moves the tag the pre-update copy
# names, so the rollback points it at the previous image again before starting it.
seed_compose latest
printf '%s\n' 'ghcr.io/hermes-os/nomad:latest sha256:old' > "$IMAGE_IDS"
PULL_MOVES='ghcr.io/hermes-os/nomad:latest sha256:new'
printf '%s\n' 'exited none 0' > "$HEALTH_STATES"
if ! perform_update latest > /dev/null 2>&1 \
  && grep -qx 'tag sha256:old ghcr.io/hermes-os/nomad:latest' "$DOCKER_CALLS" \
  && [[ "$(grep -n '^tag ' "$DOCKER_CALLS" | cut -d: -f1)" -lt "$(grep -n 'up -d --no-deps admin$' "$DOCKER_CALLS" | tail -n1 | cut -d: -f1)" ]] \
  && grep -qx 'ghcr.io/hermes-os/nomad:latest sha256:old' "$IMAGE_IDS" \
  && [[ "$(status_stage)" == 'error' ]]; then
  pass "watcher: a rollback from latest to latest points the tag at the previous image again"
else
  fail "watcher: a rollback from latest to latest points the tag at the previous image again"
  cat "$LOG_FILE" "$DOCKER_CALLS" "$IMAGE_IDS"
fi

# --- Watcher case 8g: when the new admin fails its health check and the previous one does
# not start either, the status says so and the log says how to start it by hand.
seed_compose
printf '%s\n' 'exited none 0' > "$HEALTH_STATES"
FAIL_ADMIN_TAG='v1.35.3'
if ! perform_update v1.36.2 > /dev/null 2>&1 \
  && [[ "$(paste -sd ' ' "$ADMIN_STARTS")" == 'v1.36.2 v1.35.3' ]] \
  && [[ "$(status_stage)" == 'error' ]] \
  && grep -q '"message": "The new admin did not become healthy and the previous version could not be started - check logs"' "$STATUS_FILE" \
  && grep -q 'Could not restart the previous admin' "$LOG_FILE"; then
  pass "watcher: a failed rollback after a failed health check is reported"
else
  fail "watcher: a failed rollback after a failed health check is reported"
  cat "$LOG_FILE" "$DOCKER_CALLS" "$STATUS_FILE"
fi

# --- Watcher case 9: after a healthy update, superseded admin images go, but the previous
# admin image (the tag compose.yml.pre-update names) stays for a manual rollback.
seed_compose
DOCKER_IMAGES=$'sha256:a ghcr.io/hermes-os/nomad:v1.34.0\nsha256:b ghcr.io/hermes-os/nomad:v1.35.3\nsha256:c ghcr.io/hermes-os/nomad:v1.36.2'
if perform_update v1.36.2 > /dev/null 2>&1 \
  && grep -qx 'rmi ghcr.io/hermes-os/nomad:v1.34.0' "$DOCKER_CALLS" \
  && ! grep -q '^rmi ghcr.io/hermes-os/nomad:v1.35.3' "$DOCKER_CALLS" \
  && ! grep -q '^rmi ghcr.io/hermes-os/nomad:v1.36.2' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: pruning keeps the previous admin image and removes older ones"
else
  fail "watcher: pruning keeps the previous admin image and removes older ones"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 9b: from 'latest' to 'latest', the pull leaves the previous admin image
# untagged. It is tagged ':previous' and kept, the image an older ':previous' named goes, and
# the ':previous' tag itself is not removed as superseded.
seed_compose latest
printf '%s\n' 'ghcr.io/hermes-os/nomad:latest sha256:old' 'ghcr.io/hermes-os/nomad:previous sha256:older' > "$IMAGE_IDS"
PULL_MOVES='ghcr.io/hermes-os/nomad:latest sha256:new'
DOCKER_IMAGES=$'sha256:old ghcr.io/hermes-os/nomad:latest\nsha256:older ghcr.io/hermes-os/nomad:previous'
DANGLING_IDS=$'sha256:old\nsha256:older'
if perform_update latest > /dev/null 2>&1 \
  && grep -qx 'tag sha256:old ghcr.io/hermes-os/nomad:previous' "$DOCKER_CALLS" \
  && ! grep -qx 'rmi sha256:old' "$DOCKER_CALLS" \
  && grep -qx 'rmi sha256:older' "$DOCKER_CALLS" \
  && ! grep -q '^rmi ghcr.io/hermes-os/nomad:previous' "$DOCKER_CALLS" \
  && grep -qx 'ghcr.io/hermes-os/nomad:previous sha256:old' "$IMAGE_IDS" \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: an update from latest to latest keeps the previous admin image as ':previous'"
else
  fail "watcher: an update from latest to latest keeps the previous admin image as ':previous'"
  cat "$LOG_FILE" "$DOCKER_CALLS" "$IMAGE_IDS"
fi

# --- Watcher case 9c: an update that leaves the previous admin image tagged removes an
# older ':previous' tag like any superseded one.
seed_compose
DOCKER_IMAGES=$'sha256:older ghcr.io/hermes-os/nomad:previous\nsha256:b ghcr.io/hermes-os/nomad:v1.35.3\nsha256:c ghcr.io/hermes-os/nomad:v1.36.2'
if perform_update v1.36.2 > /dev/null 2>&1 \
  && grep -qx 'rmi ghcr.io/hermes-os/nomad:previous' "$DOCKER_CALLS" \
  && ! grep -q '^rmi ghcr.io/hermes-os/nomad:v1.35.3' "$DOCKER_CALLS" \
  && ! grep -q '^tag ' "$DOCKER_CALLS" \
  && [[ "$(status_stage)" == 'complete' ]]; then
  pass "watcher: a later update removes an old ':previous' tag"
else
  fail "watcher: a later update removes an old ':previous' tag"
  cat "$LOG_FILE" "$DOCKER_CALLS"
fi

# --- Watcher case 10: the watch loop keeps a failed update's "error" status until the next
# request, so the admin page, which may reconnect only after the previous admin is running
# again, reports the failure instead of reading "idle" as a finished update. After a
# successful update it returns to "idle". perform_update is stubbed and the loop bounded.
REQUEST_FILE="$SANDBOX/update-request"
watch_loop=$(sed -n '/^# Main watch loop/,$p' "$WATCHER" | sed 's/^while true; do$/for _ in 1 2 3; do/')
for outcome in 1 0; do
  rm -f "$STATUS_FILE"
  : > "$LOG_FILE"
  printf '{"target_tag":"v1.36.2"}' > "$REQUEST_FILE"
  (
    perform_update() {
      if [[ "$outcome" == 1 ]]; then write_status error 65 'failed'; return 1; fi
      write_status complete 100 'done'
    }
    eval "$watch_loop"
  ) > /dev/null 2>&1
  if [[ "$outcome" == 1 ]]; then want=error; else want=idle; fi
  if [[ ! -e "$REQUEST_FILE" && "$(status_stage)" == "$want" ]]; then
    pass "watcher: the watch loop leaves status '${want}' after an update that returns ${outcome}"
  else
    fail "watcher: the watch loop leaves status '${want}' after an update that returns ${outcome} (got '$(status_stage)')"
  fi
done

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

# --- CLI case 7b: a newer installed tag whose image is neither on this host nor in the
# registry does not hold the release back. The legacy migration keeps upstream's tag on this
# image name, and this repository may never have published it, so `docker compose pull`
# could not fetch it.
seed_compose v9.9.9
DOCKER_INSPECT_STATUS=1
FAIL_PULL_TAG=v9.9.9
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.36.2' ]] \
  && [[ "$(paste -sd ' ' "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v9.9.9 pull ghcr.io/hermes-os/nomad:v1.36.2' ]] \
  && grep -q 'ghcr.io/hermes-os/nomad:v9.9.9 is not on this host and could not be pulled' "$SANDBOX/out"; then
  pass "cli: an installed tag that is neither on this host nor pullable moves to the latest release"
else
  fail "cli: an installed tag that is neither on this host nor pullable moves to the latest release"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# The same newer tag is kept while its image is on this host.
seed_compose v9.9.9
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v9.9.9' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]]; then
  pass "cli: a newer installed tag whose image is on this host is kept"
else
  fail "cli: a newer installed tag whose image is on this host is kept"
  cat "$SANDBOX/out"
fi

# --- CLI case 7c: a newer installed tag whose image is not on this host but can be pulled is
# pulled and kept, so an early-access host restored onto new hardware, or whose images were
# pruned, is not moved back to an older admin. The release is not pulled.
seed_compose v1.37.0-rc.1
DOCKER_INSPECT_STATUS=1
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
if pin_admin_image_to_latest_release "$COMPOSE_FILE" > "$SANDBOX/out" 2>&1 \
  && [[ "$(admin_tag "$COMPOSE_FILE")" == 'v1.37.0-rc.1' ]] \
  && [[ "$(paste -sd ' ' "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.37.0-rc.1' ]]; then
  pass "cli: a newer installed tag that is not on this host is pulled and kept"
else
  fail "cli: a newer installed tag that is not on this host is pulled and kept"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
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
