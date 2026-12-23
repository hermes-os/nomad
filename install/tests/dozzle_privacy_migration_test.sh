#!/bin/bash
#
# dozzle_privacy_migration_test.sh
#
# The bundled Dozzle sends a usage beacon to b.dozzle.dev and checks GitHub for
# its own releases unless DOZZLE_NO_ANALYTICS=true and
# DOZZLE_RELEASE_CHECK_MODE=manual are set. The compose template ships both,
# and both update paths add them to a deployed compose.yml that lacks them:
#   - install/update_nomad.sh (CLI: add_dozzle_privacy_settings, called by
#     force_recreate)
#   - install/sidecar-updater/update-watcher.sh (in-app:
#     migrate_dozzle_privacy_settings, called by perform_update)
# Every fixture goes through both implementations, and each must produce the
# exact expected file: the template's own lines after the last DOZZLE_ item of
# the dozzle service's environment list, a value the operator set kept, nothing
# outside that list changed, nothing changed on a second run, the file mode
# kept, a copy that a failed write left short never put in place, and the
# update never aborted. The scripts are sourced with their main flows stripped,
# with docker, curl, sudo, systemctl and sleep stubbed, and a fake awk on PATH
# for the failed writes; everything happens in a temp sandbox.
#
# Usage:  bash install/tests/dozzle_privacy_migration_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2329
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATE="$REPO_ROOT/install/management_compose.yaml"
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

BEACON_LINE='DOZZLE_NO_ANALYTICS=true # No usage beacon to b.dozzle.dev; set to false to send it'
RELEASE_LINE='DOZZLE_RELEASE_CHECK_MODE=manual # No GitHub release check on every visit; set to automatic to check'

# --- Harness: every host-touching command the functions under test call is a stub. docker
# records each call together with whether WATCHED_COMPOSE carried both settings at that moment.
DOCKER_CALLS="$SANDBOX/docker-calls"
WATCHED_COMPOSE=''
has_both_settings() {
  grep -qxF "      - ${BEACON_LINE}" "$1" 2>/dev/null && grep -qxF "      - ${RELEASE_LINE}" "$1" 2>/dev/null
}
docker() {
  local state='without settings'
  # The watcher's health check of the new admin: one container, healthy.
  case "$*" in
    *" ps -a -q admin") echo admin-container; return 0 ;;
    "inspect "*) echo 'running healthy 0'; return 0 ;;
  esac
  if [[ -n "$WATCHED_COMPOSE" ]] && has_both_settings "$WATCHED_COMPOSE"; then
    state='with settings'
  fi
  printf '%s | %s\n' "$*" "$state" >> "$DOCKER_CALLS"
  return 0
}
sudo() { "$@"; }
systemctl() { return 0; }
curl() { return 6; }
wget() { return 1; }
sleep() { :; }

# The CLI updater reads NOMAD_DIR at source time; point it at the sandbox first.
export NOMAD_DIR="$SANDBOX/nomad"
export LEGACY_NOMAD_DIR="$SANDBOX/legacy"
mkdir -p "$NOMAD_DIR"

# shellcheck disable=SC1090
source <(sed -e '/^# Main watch loop/,$d' "$WATCHER")
trap - SIGTERM SIGINT
# shellcheck disable=SC1090
source <(sed -e '/^# Pre-flight checks/,$d' "$UPDATER")

for fn in add_dozzle_privacy_settings migrate_dozzle_privacy_settings force_recreate perform_update; do
  if ! declare -F "$fn" > /dev/null; then
    fail "$fn is defined after sourcing"
    exit 1
  fi
done

# The watcher hardcodes /opt/nomad and /shared; every call below points it at the sandbox.
COMPOSE_FILE="$SANDBOX/watcher-default-compose.yml"
LOG_FILE="$SANDBOX/update-log"
STATUS_FILE="$SANDBOX/update-status"
CLI_OUT="$SANDBOX/cli-out"

# check_both NAME FIXTURE EXPECTED: runs both implementations on copies of FIXTURE and requires
# each result to equal EXPECTED byte for byte, and a second run to change nothing.
check_both() {
  local name="$1" fixture="$2" expected="$3" dir
  dir="$(mktemp -d "$SANDBOX/case.XXXXXX")"
  cp "$fixture" "$dir/cli.yml"
  cp "$fixture" "$dir/watcher.yml"
  add_dozzle_privacy_settings "$dir/cli.yml" > "$CLI_OUT" 2>&1
  local cli_status=$?
  : > "$LOG_FILE"
  COMPOSE_FILE="$dir/watcher.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
  local watcher_status=$?
  if [[ "$cli_status" == 0 ]] && cmp -s "$expected" "$dir/cli.yml"; then
    pass "cli: ${name}"
  else
    fail "cli: ${name} (status ${cli_status})"
    diff "$expected" "$dir/cli.yml" || true
    cat "$CLI_OUT"
  fi
  if [[ "$watcher_status" == 0 ]] && cmp -s "$expected" "$dir/watcher.yml"; then
    pass "watcher: ${name}"
  else
    fail "watcher: ${name} (status ${watcher_status})"
    diff "$expected" "$dir/watcher.yml" || true
    cat "$LOG_FILE"
  fi
  add_dozzle_privacy_settings "$dir/cli.yml" > /dev/null 2>&1
  COMPOSE_FILE="$dir/watcher.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
  if cmp -s "$expected" "$dir/cli.yml" && cmp -s "$expected" "$dir/watcher.yml"; then
    pass "both: ${name}, and a second run changes nothing"
  else
    fail "both: ${name}, and a second run changes nothing"
  fi
  if [[ -z "$(find "$dir" -name '*.yml.*')" ]]; then
    pass "both: ${name}, without leaving a temp file"
  else
    fail "both: ${name}, without leaving a temp file"
  fi
}

# --- Case 1 (fresh install): the template sets both, once each, inside the dozzle service,
# next to the shell setting it already closed.
dozzle_block="$(sed -n '/^  dozzle:/,/^  [a-z]/p' "$TEMPLATE")"
if [[ "$(grep -cxF "      - ${BEACON_LINE}" "$TEMPLATE")" == 1 ]] \
  && [[ "$(grep -cxF "      - ${RELEASE_LINE}" "$TEMPLATE")" == 1 ]] \
  && grep -qxF "      - ${BEACON_LINE}" <<< "$dozzle_block" \
  && grep -qxF "      - ${RELEASE_LINE}" <<< "$dozzle_block" \
  && grep -q '^      - DOZZLE_ENABLE_SHELL=false ' <<< "$dozzle_block"; then
  pass "template ships DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual in the dozzle service"
else
  fail "template ships DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual in the dozzle service"
fi
check_both "the shipped template is left as it is" "$TEMPLATE" "$TEMPLATE"

# --- Case 2: a compose.yml written from the template before these settings converges on the
# current template, byte for byte: the migration adds the template's own lines, in its place.
grep -vF -e "$BEACON_LINE" -e "$RELEASE_LINE" "$TEMPLATE" > "$SANDBOX/previous-template.yml"
if [[ "$(wc -l < "$SANDBOX/previous-template.yml")" -eq "$(($(wc -l < "$TEMPLATE") - 2))" ]]; then
  check_both "a compose.yml from the previous template converges on the current one" \
    "$SANDBOX/previous-template.yml" "$TEMPLATE"
else
  fail "the previous-template fixture drops exactly the two new lines"
fi

# --- Case 3: an older upstream dozzle service (actions and shell on, a trailing comment) gets
# both lines after its last DOZZLE_ item, with that item's indentation, and nothing else.
cat > "$SANDBOX/upstream.yml" <<'EOF'
name: nomad
services:
  admin:
    image: ghcr.io/hermes-os/nomad:v1.35.3
    environment:
      - URL=http://192.0.2.10:8080
  dozzle:
    image: amir20/dozzle:v10.0
    container_name: nomad_dozzle
    ports:
      - "9999:8080"
    environment:
        - DOZZLE_ENABLE_ACTIONS=true
        - DOZZLE_ENABLE_SHELL=true  # Enables web-based shell access
  mysql:
    image: mysql:8.0
    environment:
      - MYSQL_ROOT_PASSWORD=replaceme
EOF
{
  sed -n '1,14p' "$SANDBOX/upstream.yml"
  printf '        - %s\n' "$BEACON_LINE" "$RELEASE_LINE"
  sed -n '15,$p' "$SANDBOX/upstream.yml"
} > "$SANDBOX/upstream.expected"
check_both "an older dozzle service gets both lines after its last DOZZLE_ item" \
  "$SANDBOX/upstream.yml" "$SANDBOX/upstream.expected"

# --- Case 4: a value the operator set is kept, in list or map form, and never duplicated.
cat > "$SANDBOX/chosen.yml" <<'EOF'
services:
  dozzle:
    environment:
      - DOZZLE_ENABLE_SHELL=false
      - DOZZLE_NO_ANALYTICS=false
      - DOZZLE_RELEASE_CHECK_MODE=automatic
EOF
check_both "values the operator set are kept" "$SANDBOX/chosen.yml" "$SANDBOX/chosen.yml"

cat > "$SANDBOX/chosen-map.yml" <<'EOF'
services:
  dozzle:
    environment:
      DOZZLE_ENABLE_SHELL: "false"
      DOZZLE_NO_ANALYTICS: "false"
      DOZZLE_RELEASE_CHECK_MODE: automatic
EOF
check_both "values the operator set in map form are kept" "$SANDBOX/chosen-map.yml" "$SANDBOX/chosen-map.yml"

cat > "$SANDBOX/half.yml" <<'EOF'
services:
  dozzle:
    environment:
      - DOZZLE_NO_ANALYTICS=false # I want to send it
      - DOZZLE_ENABLE_SHELL=false
  redis:
    image: redis:7-alpine
EOF
{
  sed -n '1,5p' "$SANDBOX/half.yml"
  printf '      - %s\n' "$RELEASE_LINE"
  sed -n '6,$p' "$SANDBOX/half.yml"
} > "$SANDBOX/half.expected"
check_both "only the missing setting is added, and the operator's beacon choice stays" \
  "$SANDBOX/half.yml" "$SANDBOX/half.expected"
# check_both leaves the first CLI run's output in CLI_OUT and both watcher runs in LOG_FILE.
if grep -q 'Added DOZZLE_RELEASE_CHECK_MODE=manual to the dozzle service' "$CLI_OUT" \
  && grep -q 'Added DOZZLE_RELEASE_CHECK_MODE=manual to the dozzle service' "$LOG_FILE" \
  && ! grep -qi 'beacon' "$CLI_OUT" "$LOG_FILE"; then
  pass "both: the message names only the setting added and does not call the kept beacon off"
else
  fail "both: the message names only the setting added and does not call the kept beacon off"
  cat "$CLI_OUT" "$LOG_FILE"
fi

# --- Case 5: other services are never touched, even when they carry DOZZLE_ items, and the
# block ends at the next service or top-level key.
cat > "$SANDBOX/scoped.yml" <<'EOF'
x-logging: &default-logging
  driver: json-file
services:
  custom:
    environment:
      - DOZZLE_ENABLE_SHELL=false
      - DOZZLE_HOSTNAME=custom
  dozzle:
    # A comment inside the service, and a blank line below.

    environment:
      - DOZZLE_ENABLE_SHELL=false # closed
      - TZ=UTC
  other:
    environment:
      - DOZZLE_LEVEL=debug
volumes:
  dozzle:
    driver: local
EOF
{
  sed -n '1,12p' "$SANDBOX/scoped.yml"
  printf '      - %s\n' "$BEACON_LINE" "$RELEASE_LINE"
  sed -n '13,$p' "$SANDBOX/scoped.yml"
} > "$SANDBOX/scoped.expected"
check_both "only the dozzle service changes" "$SANDBOX/scoped.yml" "$SANDBOX/scoped.expected"

# --- Case 5b: only the environment list of the dozzle service counts. A DOZZLE_ item under labels
# is no anchor, so the settings land in the environment list, where Dozzle reads them.
cat > "$SANDBOX/labels.yml" <<'EOF_YAML'
services:
  dozzle:
    image: amir20/dozzle:v10.0
    environment:
      - DOZZLE_ENABLE_SHELL=false
    labels:
      - DOZZLE_NOTE=x
EOF_YAML
{
  sed -n '1,5p' "$SANDBOX/labels.yml"
  printf '      - %s\n' "$BEACON_LINE" "$RELEASE_LINE"
  sed -n '6,$p' "$SANDBOX/labels.yml"
} > "$SANDBOX/labels.expected"
check_both "a DOZZLE_ item under labels is not an anchor" "$SANDBOX/labels.yml" "$SANDBOX/labels.expected"

# Nor does a setting named under labels or in a command block count as set. The lists here sit
# at their keys' own indent, which YAML allows; such an item still belongs to the key above it.
cat > "$SANDBOX/outside-env.yml" <<'EOF_YAML'
services:
  dozzle:
    environment:
    - DOZZLE_ENABLE_SHELL=false
    labels:
    - DOZZLE_NO_ANALYTICS=false
    command: |
      - DOZZLE_RELEASE_CHECK_MODE=automatic
EOF_YAML
{
  sed -n '1,4p' "$SANDBOX/outside-env.yml"
  printf '    - %s\n' "$BEACON_LINE" "$RELEASE_LINE"
  sed -n '5,$p' "$SANDBOX/outside-env.yml"
} > "$SANDBOX/outside-env.expected"
check_both "settings named outside the environment list do not count as set" \
  "$SANDBOX/outside-env.yml" "$SANDBOX/outside-env.expected"

# --- Case 6: no dozzle service (a volume of that name does not count) is a logged no-op.
cat > "$SANDBOX/no-dozzle.yml" <<'EOF'
services:
  admin:
    environment:
      - DOZZLE_ENABLE_SHELL=false
volumes:
  dozzle:
    driver: local
EOF
check_both "a file without a dozzle service is left alone" "$SANDBOX/no-dozzle.yml" "$SANDBOX/no-dozzle.yml"
add_dozzle_privacy_settings "$SANDBOX/no-dozzle.yml" > "$CLI_OUT" 2>&1
: > "$LOG_FILE"
COMPOSE_FILE="$SANDBOX/no-dozzle.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
if grep -q 'No dozzle service' "$CLI_OUT" && grep -q 'No dozzle service' "$LOG_FILE"; then
  pass "both: a file without a dozzle service is reported"
else
  fail "both: a file without a dozzle service is reported"
fi

# --- Case 7: a dozzle service with nothing to anchor on is left alone, with a warning that
# names the settings to add by hand.
cat > "$SANDBOX/map-only.yml" <<'EOF'
services:
  dozzle:
    environment:
      DOZZLE_ENABLE_SHELL: "false"
EOF
check_both "a dozzle service without DOZZLE_ list items is left alone" "$SANDBOX/map-only.yml" "$SANDBOX/map-only.yml"
add_dozzle_privacy_settings "$SANDBOX/map-only.yml" > "$CLI_OUT" 2>&1
: > "$LOG_FILE"
COMPOSE_FILE="$SANDBOX/map-only.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
if grep -q 'DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual' "$CLI_OUT" \
  && grep -q 'WARNING.*DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual' "$LOG_FILE"; then
  pass "both: the warning names the settings to add by hand"
else
  fail "both: the warning names the settings to add by hand"
fi

# --- Case 8: what was added is logged, and the file keeps its mode.
cp "$SANDBOX/previous-template.yml" "$SANDBOX/mode-cli.yml"
cp "$SANDBOX/previous-template.yml" "$SANDBOX/mode-watcher.yml"
chmod 640 "$SANDBOX/mode-cli.yml" "$SANDBOX/mode-watcher.yml"
add_dozzle_privacy_settings "$SANDBOX/mode-cli.yml" > "$CLI_OUT" 2>&1
: > "$LOG_FILE"
COMPOSE_FILE="$SANDBOX/mode-watcher.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
if [[ "$(stat -c %a "$SANDBOX/mode-cli.yml")" == 640 && "$(stat -c %a "$SANDBOX/mode-watcher.yml")" == 640 ]]; then
  pass "both: the rewritten file keeps its mode"
else
  fail "both: the rewritten file keeps its mode"
fi
if grep -q 'Added DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual to the dozzle service' "$CLI_OUT" \
  && grep -q 'Added DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual to the dozzle service' "$LOG_FILE"; then
  pass "both: the settings added are logged"
else
  fail "both: the settings added are logged"
  cat "$CLI_OUT" "$LOG_FILE"
fi

# --- Case 9: a missing compose file never aborts the update.
add_dozzle_privacy_settings "$SANDBOX/missing.yml" > "$CLI_OUT" 2>&1
cli_status=$?
: > "$LOG_FILE"
COMPOSE_FILE="$SANDBOX/missing.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
watcher_status=$?
if [[ "$cli_status" == 0 && "$watcher_status" == 0 ]] \
  && grep -q 'Cannot read' "$CLI_OUT" && grep -q 'WARNING.*unreadable' "$LOG_FILE" \
  && [[ ! -e "$SANDBOX/missing.yml" ]]; then
  pass "both: a missing compose file is a logged no-op success"
else
  fail "both: a missing compose file is a logged no-op success"
fi

# --- Case 9b: a copy that comes out short never replaces compose.yml. BusyBox awk, the one in the
# updater image, ignores write errors and exits 0, so a disk with room for the copy but not for
# the added lines leaves a cut-off copy. This fake awk runs the real one, then cuts 100 bytes off
# the file it wrote and exits 0.
REAL_AWK="$(type -P awk)"
FAKE_AWK_BIN="$SANDBOX/fake-awk-bin"
mkdir -p "$FAKE_AWK_BIN"
cat > "$FAKE_AWK_BIN/awk" <<EOF_AWK
#!/bin/bash
out=''
previous=''
for arg in "\$@"; do
  [[ "\$previous" == -v && "\$arg" == out=* ]] && out="\${arg#out=}"
  previous="\$arg"
done
"$REAL_AWK" "\$@"
[[ -n "\$out" ]] && truncate -s "\$((\$(wc -c < "\$out") - 100))" "\$out"
exit 0
EOF_AWK
chmod +x "$FAKE_AWK_BIN/awk"
# run_with_fake_awk NAME: runs both implementations on copies of the previous template with the
# fake awk first on PATH; CLI_OUT and LOG_FILE keep what each reported.
run_with_fake_awk() {
  cp "$SANDBOX/previous-template.yml" "$SANDBOX/$1-cli.yml"
  cp "$SANDBOX/previous-template.yml" "$SANDBOX/$1-watcher.yml"
  PATH="$FAKE_AWK_BIN:$PATH" add_dozzle_privacy_settings "$SANDBOX/$1-cli.yml" > "$CLI_OUT" 2>&1
  cli_status=$?
  : > "$LOG_FILE"
  PATH="$FAKE_AWK_BIN:$PATH" COMPOSE_FILE="$SANDBOX/$1-watcher.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
  watcher_status=$?
}
# unchanged_by_fake_awk NAME: both runs returned 0, left their file as it was and no temp file.
unchanged_by_fake_awk() {
  [[ "$cli_status" == 0 && "$watcher_status" == 0 ]] \
    && cmp -s "$SANDBOX/previous-template.yml" "$SANDBOX/$1-cli.yml" \
    && cmp -s "$SANDBOX/previous-template.yml" "$SANDBOX/$1-watcher.yml" \
    && [[ -z "$(find "$SANDBOX" -maxdepth 1 -name "$1-*.yml.*")" ]]
}
run_with_fake_awk short
if unchanged_by_fake_awk short \
  && grep -q 'Could not write all of the new .*short-cli.yml (is the disk full?)' "$CLI_OUT" \
  && grep -q 'WARNING: could not write all of the new compose.yml (is the disk full?)' "$LOG_FILE" \
  && ! grep -q 'Added' "$CLI_OUT" "$LOG_FILE"; then
  pass "both: a copy that came out short leaves compose.yml unchanged, with a warning"
else
  fail "both: a copy that came out short leaves compose.yml unchanged, with a warning"
  cat "$CLI_OUT" "$LOG_FILE"
fi

# A write error that makes awk fail with its own exit code is not taken for a file without a
# dozzle service. This fake awk writes to /dev/full: mawk and gawk exit 2 there, and BusyBox awk
# exits 0 with the copy never written.
cat > "$FAKE_AWK_BIN/awk" <<EOF_AWK
#!/bin/bash
args=()
for arg in "\$@"; do
  [[ "\$arg" == out=* ]] && arg='out=/dev/full'
  args+=("\$arg")
done
exec "$REAL_AWK" "\${args[@]}"
EOF_AWK
run_with_fake_awk full
if unchanged_by_fake_awk full \
  && grep -q 'Could not' "$CLI_OUT" && grep -q 'WARNING' "$LOG_FILE" \
  && ! grep -q 'No dozzle service' "$CLI_OUT" "$LOG_FILE"; then
  pass "both: an awk write error leaves compose.yml unchanged and is not reported as no dozzle service"
else
  fail "both: an awk write error leaves compose.yml unchanged and is not reported as no dozzle service"
  cat "$CLI_OUT" "$LOG_FILE"
fi

# --- Case 10 (watcher): perform_update adds the settings before it pulls and recreates, so
# the recreated dozzle container starts with them.
cp "$SANDBOX/previous-template.yml" "$SANDBOX/perform.yml"
: > "$DOCKER_CALLS"
WATCHED_COMPOSE="$SANDBOX/perform.yml"
COMPOSE_FILE="$SANDBOX/perform.yml" perform_update latest > /dev/null 2>&1
perform_status=$?
WATCHED_COMPOSE=''
if [[ "$perform_status" == 0 ]] \
  && grep -q '^compose .* pull | with settings$' "$DOCKER_CALLS" \
  && grep -q '^compose .* up -d --no-deps dozzle | with settings$' "$DOCKER_CALLS" \
  && ! grep -q 'without settings$' "$DOCKER_CALLS"; then
  pass "watcher: perform_update recreates dozzle with the settings in place"
else
  fail "watcher: perform_update recreates dozzle with the settings in place (status ${perform_status})"
  cat "$DOCKER_CALLS"
fi

# --- Case 11 (CLI): force_recreate adds the settings before it pulls and recreates.
cp "$SANDBOX/previous-template.yml" "$NOMAD_DIR/compose.yml"
: > "$DOCKER_CALLS"
WATCHED_COMPOSE="$NOMAD_DIR/compose.yml"
force_recreate > "$CLI_OUT" 2>&1
recreate_status=$?
WATCHED_COMPOSE=''
if [[ "$recreate_status" == 0 ]] \
  && grep -q '^compose .* pull | with settings$' "$DOCKER_CALLS" \
  && grep -q '^compose .* up -d --force-recreate --build | with settings$' "$DOCKER_CALLS" \
  && ! grep -q 'without settings$' "$DOCKER_CALLS"; then
  pass "cli: force_recreate recreates the containers with the settings in place"
else
  fail "cli: force_recreate recreates the containers with the settings in place (status ${recreate_status})"
  cat "$CLI_OUT" "$DOCKER_CALLS"
fi

# --- Case 12: both scripts carry the same awk program, so the two paths cannot drift apart.
awk_program() {
  sed -n "/^[[:space:]]*local program='\$/,/^[[:space:]]*'\$/p" "$1" | sed 's/^[[:space:]]*//'
}
if [[ -n "$(awk_program "$UPDATER")" ]] && [[ "$(awk_program "$UPDATER")" == "$(awk_program "$WATCHER")" ]]; then
  pass "update_nomad.sh and update-watcher.sh carry the same awk program"
else
  fail "update_nomad.sh and update-watcher.sh carry the same awk program"
  diff <(awk_program "$UPDATER") <(awk_program "$WATCHER") || true
fi

# --- Case 13: the sidecar runs Alpine, whose awk, sed, cp, mv, mktemp and wc are BusyBox's. When
# BusyBox is installed here, the watcher path runs once more with those applets first on PATH.
if command -v busybox > /dev/null; then
  BUSYBOX_BIN="$SANDBOX/busybox-bin"
  mkdir -p "$BUSYBOX_BIN"
  for applet in awk sed cp mv mktemp rm cat wc; do
    ln -s "$(command -v busybox)" "$BUSYBOX_BIN/$applet"
  done
  cp "$SANDBOX/previous-template.yml" "$SANDBOX/busybox.yml"
  : > "$LOG_FILE"
  PATH="$BUSYBOX_BIN:$PATH" COMPOSE_FILE="$SANDBOX/busybox.yml" migrate_dozzle_privacy_settings > /dev/null 2>&1
  if cmp -s "$TEMPLATE" "$SANDBOX/busybox.yml"; then
    pass "watcher with BusyBox applets: a compose.yml from the previous template converges"
  else
    fail "watcher with BusyBox applets: a compose.yml from the previous template converges"
    diff "$TEMPLATE" "$SANDBOX/busybox.yml" || true
    cat "$LOG_FILE"
  fi
else
  pass "watcher with BusyBox applets # SKIP busybox is not installed"
fi

if (( failures > 0 )); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
