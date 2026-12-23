#!/bin/bash
#
# uninstall_networks_test.sh
#
# The admin puts custom apps on their own Docker network, nomad_custom_apps, apart from the
# management services' nomad_default. uninstall_nomad.sh removes both, after it has removed the
# containers on them, and a network that is already gone does not stop the uninstall. The script
# is sourced with its main flow stripped, docker, sudo and sleep stubbed; the storage prompt is
# answered "no", and everything happens in a temp sandbox.
#
# Usage:  bash install/tests/uninstall_networks_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2329
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
UNINSTALLER="$REPO_ROOT/install/uninstall_nomad.sh"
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

# docker is a program on PATH rather than a function, because the uninstaller also runs it
# through xargs. It records each call; `network rm` of MISSING_NETWORK fails, as it does for a
# network that does not exist.
FAKE_BIN="$SANDBOX/bin"
mkdir -p "$FAKE_BIN"
export DOCKER_CALLS="$SANDBOX/docker-calls"
export MISSING_NETWORK=''
cat > "$FAKE_BIN/docker" << 'EOF_DOCKER'
#!/bin/bash
printf '%s\n' "$*" >> "$DOCKER_CALLS"
case "$*" in
  "ps -a "*) printf 'nomad_admin\nnomad_custom_app\n' ;;
  "network rm $MISSING_NETWORK") exit 1 ;;
esac
exit 0
EOF_DOCKER
chmod +x "$FAKE_BIN/docker"
PATH="$FAKE_BIN:$PATH"
sudo() { "$@"; }
sleep() { :; }

export NOMAD_DIR="$SANDBOX/nomad"
export LEGACY_NOMAD_DIR="$SANDBOX/legacy"
mkdir -p "$NOMAD_DIR"
: > "$NOMAD_DIR/compose.yml"

# shellcheck disable=SC1090
source <(sed -e '/^select_installation_directory$/,$d' "$UNINSTALLER")
if ! declare -F uninstall_nomad > /dev/null; then
  fail "uninstall_nomad is defined after sourcing"
  exit 1
fi

# --- Case 1: both networks are removed, after the app containers.
: > "$DOCKER_CALLS"
(uninstall_nomad) < <(printf 'n\n') > "$SANDBOX/out" 2>&1
status=$?
rm_containers=$(grep -n '^rm -f ' "$DOCKER_CALLS" | head -n1 | cut -d: -f1)
rm_custom=$(grep -nx 'network rm nomad_custom_apps' "$DOCKER_CALLS" | cut -d: -f1)
if [[ "$status" == 0 && -n "$rm_containers" && -n "$rm_custom" ]] \
  && grep -qx 'network rm nomad_default' "$DOCKER_CALLS" \
  && [[ "$rm_containers" -lt "$rm_custom" ]] \
  && grep -q 'Removing nomad_custom_apps network if it exists' "$SANDBOX/out" \
  && [[ -e "$NOMAD_DIR/compose.yml" ]]; then
  pass "uninstaller removes nomad_custom_apps and nomad_default after the containers"
else
  fail "uninstaller removes nomad_custom_apps and nomad_default after the containers (status ${status})"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 2: a custom-app network that was never created does not stop the uninstall.
: > "$DOCKER_CALLS"
export MISSING_NETWORK='nomad_custom_apps'
(uninstall_nomad) < <(printf 'n\n') > "$SANDBOX/out" 2>&1
status=$?
if [[ "$status" == 0 ]] && grep -qx 'network rm nomad_custom_apps' "$DOCKER_CALLS" \
  && grep -qx 'volume rm nomad_nomad-update-shared' "$DOCKER_CALLS" \
  && grep -q 'Nomad has been uninstalled' "$SANDBOX/out"; then
  pass "a missing nomad_custom_apps network does not stop the uninstall"
else
  fail "a missing nomad_custom_apps network does not stop the uninstall (status ${status})"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

if ((failures > 0)); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
