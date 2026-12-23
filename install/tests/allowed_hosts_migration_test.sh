#!/bin/bash
#
# allowed_hosts_migration_test.sh
#
# The admin answers only to its IP addresses, localhost, single-label and local names, the host
# in URL and the names NOMAD_ALLOWED_HOSTS lists. The compose template ships that setting empty,
# right after URL, with a comment saying which names are always accepted and when to list another,
# and update_nomad.sh adds the same lines to a deployed compose.yml that has none, keeping a value
# the operator set. update_nomad.sh is sourced with its main flow stripped and every
# host-touching command stubbed; everything happens in a temp sandbox.
#
# Usage:  bash install/tests/allowed_hosts_migration_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2329
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMPLATE="$REPO_ROOT/install/management_compose.yaml"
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

# --- Case 1: the template sets NOMAD_ALLOWED_HOSTS once, empty, in the admin service, after URL
# and the comment that explains it.
admin_block="$(sed -n '/^  admin:/,/^  [a-z-]*:/p' "$TEMPLATE")"
after_url="$(grep -A5 '^      - URL=replaceme$' <<< "$admin_block" | sed '1d')"
if [[ "$(grep -c 'NOMAD_ALLOWED_HOSTS=' "$TEMPLATE")" == 2 ]] \
  && [[ "$(sed -n '5p' <<< "$after_url")" == '      - NOMAD_ALLOWED_HOSTS=' ]] \
  && [[ "$(sed -n '1,4p' <<< "$after_url" | grep -c '^      # ')" == 4 ]] \
  && grep -q 'localhost' <<< "$after_url" && grep -q '\.local, \.lan or \.home\.arpa' <<< "$after_url" \
  && grep -q 'reverse proxy' <<< "$after_url" && grep -q 'Tailscale MagicDNS' <<< "$after_url" \
  && grep -q 'comma-separated' <<< "$after_url"; then
  pass "template sets an empty NOMAD_ALLOWED_HOSTS after URL, with its comment"
else
  fail "template sets an empty NOMAD_ALLOWED_HOSTS after URL, with its comment"
  printf '%s\n' "$after_url"
fi

# --- Harness: docker records each call, and whether the compose file named NOMAD_ALLOWED_HOSTS.
DOCKER_CALLS="$SANDBOX/docker-calls"
WATCHED_COMPOSE=''
docker() {
  local state='without setting'
  if [[ "${1:-} ${2:-}" == 'image inspect' ]]; then
    return 0
  fi
  if [[ -n "$WATCHED_COMPOSE" ]] && grep -q '^      - NOMAD_ALLOWED_HOSTS=' "$WATCHED_COMPOSE" 2> /dev/null; then
    state='with setting'
  fi
  printf '%s | %s\n' "$*" "$state" >> "$DOCKER_CALLS"
  return 0
}
sudo() { "$@"; }
systemctl() { return 0; }
curl() { return 6; }
sleep() { :; }

export NOMAD_DIR="$SANDBOX/nomad"
export LEGACY_NOMAD_DIR="$SANDBOX/legacy"
mkdir -p "$NOMAD_DIR"
# shellcheck disable=SC1090
source <(sed -e '/^# Pre-flight checks/,$d' "$UPDATER")
for fn in add_allowed_hosts_setting force_recreate; do
  if ! declare -F "$fn" > /dev/null; then
    fail "$fn is defined after sourcing update_nomad.sh"
    exit 1
  fi
done
CLI_OUT="$SANDBOX/cli-out"

# check_result NAME FIXTURE EXPECTED MESSAGE: add_allowed_hosts_setting turns FIXTURE into
# EXPECTED byte for byte and says MESSAGE, a second run changes nothing, and no temp file is left.
check_result() {
  local dir status
  dir="$(mktemp -d "$SANDBOX/case.XXXXXX")"
  cp "$2" "$dir/compose.yml"
  add_allowed_hosts_setting "$dir/compose.yml" > "$CLI_OUT" 2>&1
  status=$?
  if [[ "$status" == 0 ]] && cmp -s "$3" "$dir/compose.yml" && grep -q "$4" "$CLI_OUT"; then
    pass "$1"
  else
    fail "$1 (status ${status})"
    diff "$3" "$dir/compose.yml" || true
    cat "$CLI_OUT"
  fi
  add_allowed_hosts_setting "$dir/compose.yml" > /dev/null 2>&1
  if cmp -s "$3" "$dir/compose.yml" && [[ -z "$(find "$dir" -name 'compose.yml.*')" ]]; then
    pass "$1, and a second run changes nothing"
  else
    fail "$1, and a second run changes nothing"
  fi
}

# --- Case 2: a compose.yml from the previous template converges on the current one.
grep -v 'NOMAD_ALLOWED_HOSTS\|^      # Nomad answers only to\|^      # names (http://nomad:8080)\|^      # To open it under any other DNS name' \
  "$TEMPLATE" > "$SANDBOX/previous.yml"
if [[ "$(wc -l < "$SANDBOX/previous.yml")" -eq "$(($(wc -l < "$TEMPLATE") - 5))" ]]; then
  check_result "updater: a compose.yml from the previous template converges on the current one" \
    "$SANDBOX/previous.yml" "$TEMPLATE" 'Added an empty NOMAD_ALLOWED_HOSTS to the admin service'
else
  fail "the previous-template fixture drops exactly the five NOMAD_ALLOWED_HOSTS lines"
fi

# --- Case 3: names the operator listed are kept, wherever in the admin environment they are.
sed 's/^      - DB_SSL=false$/&\n      - NOMAD_ALLOWED_HOSTS=nomad.example.com/' "$SANDBOX/previous.yml" > "$SANDBOX/chosen.yml"
check_result "updater: names the operator listed are kept" "$SANDBOX/chosen.yml" "$SANDBOX/chosen.yml" \
  'NOMAD_ALLOWED_HOSTS is already in'

# --- Case 4: another indentation gets the lines with the URL item's own indentation, and a
# NOMAD_ALLOWED_HOSTS outside the admin service does not count.
cat > "$SANDBOX/indented.yml" << 'EOF'
services:
    admin:
        image: ghcr.io/hermes-os/nomad:latest
        environment:
            -   URL=http://192.0.2.10:8080 # the address
            -   DB_HOST=mysql
    dozzle:
        environment:
            - NOMAD_ALLOWED_HOSTS=elsewhere.example.com
EOF
cat > "$SANDBOX/indented.expected" << 'EOF'
services:
    admin:
        image: ghcr.io/hermes-os/nomad:latest
        environment:
            -   URL=http://192.0.2.10:8080 # the address
            # Nomad answers only to these host names: its IP addresses, localhost, single-label
            # names (http://nomad:8080), names ending in .local, .lan or .home.arpa, and the host in URL.
            # To open it under any other DNS name, such as a reverse proxy's or a Tailscale MagicDNS name,
            # list that name here, comma-separated (e.g. NOMAD_ALLOWED_HOSTS=nomad.example.com,nomad.tail1234.ts.net).
            -   NOMAD_ALLOWED_HOSTS=
            -   DB_HOST=mysql
    dozzle:
        environment:
            - NOMAD_ALLOWED_HOSTS=elsewhere.example.com
EOF
check_result "updater: another indentation gets the URL item's indentation" \
  "$SANDBOX/indented.yml" "$SANDBOX/indented.expected" 'Added an empty NOMAD_ALLOWED_HOSTS'

# --- Case 5: an admin environment in map form is left alone, with a warning that says what to
# add by hand.
cat > "$SANDBOX/map.yml" << 'EOF'
services:
  admin:
    environment:
      URL: http://192.0.2.10:8080
EOF
check_result "updater: an admin environment without a URL list item is left alone" \
  "$SANDBOX/map.yml" "$SANDBOX/map.yml" 'add NOMAD_ALLOWED_HOSTS=<name> to the admin environment yourself'
# The warning names every kind of name Nomad accepts unlisted, as the template's comment does.
cp "$SANDBOX/map.yml" "$SANDBOX/map-warning.yml"
add_allowed_hosts_setting "$SANDBOX/map-warning.yml" > "$CLI_OUT" 2>&1
if grep -qF 'still answers under its IP addresses, localhost, single-label names, names ending in .local, .lan or .home.arpa, and the host in URL;' "$CLI_OUT"; then
  pass "updater: the warning lists the names Nomad always answers to"
else
  fail "updater: the warning lists the names Nomad always answers to"
  cat "$CLI_OUT"
fi

# --- Case 6: force_recreate adds the setting before the containers are recreated.
cp "$SANDBOX/previous.yml" "$NOMAD_DIR/compose.yml"
: > "$DOCKER_CALLS"
WATCHED_COMPOSE="$NOMAD_DIR/compose.yml"
force_recreate > "$CLI_OUT" 2>&1
recreate_status=$?
WATCHED_COMPOSE=''
if [[ "$recreate_status" == 0 ]] \
  && grep -q '^compose .* up -d --force-recreate --build | with setting$' "$DOCKER_CALLS" \
  && ! grep -q 'without setting$' "$DOCKER_CALLS"; then
  pass "updater: force_recreate recreates the admin with NOMAD_ALLOWED_HOSTS in place"
else
  fail "updater: force_recreate recreates the admin with NOMAD_ALLOWED_HOSTS in place (status ${recreate_status})"
  cat "$CLI_OUT" "$DOCKER_CALLS"
fi

# --- Installer harness: install_nomad.sh is sourced in a subshell, so its functions do not
# replace the updater's above.
# install_rerun NAME FIXTURE: runs download_management_compose_file over FIXTURE as the existing
# compose.yml and leaves the result in $SANDBOX/NAME/compose.yml and its output in $CLI_OUT.
install_rerun() {
  local dir="$SANDBOX/$1"
  mkdir -p "$dir"
  [[ -n "$2" ]] && cp "$2" "$dir/compose.yml"
  (
    # shellcheck source=install/install_nomad.sh
    source "$REPO_ROOT/install/install_nomad.sh"
    NOMAD_DIR="$dir"
    # shellcheck disable=SC2034  # read by the sourced download_management_compose_file
    local_ip_address='198.51.100.20'
    generateRandomPass() { printf 'new-random-value'; }
    download_management_compose_file "$TEMPLATE"
  ) > "$CLI_OUT" 2>&1
}

# admin_hosts_line FILE: the admin's NOMAD_ALLOWED_HOSTS line, and how many such lines FILE has.
admin_hosts_line() {
  printf '%s|%s' "$(grep -c 'NOMAD_ALLOWED_HOSTS=' "$1")" "$(grep '^      - NOMAD_ALLOWED_HOSTS=' "$1")"
}

sed -e 's/=replaceme$/=existing-value/' \
  -e 's/^      - NOMAD_ALLOWED_HOSTS=$/      - NOMAD_ALLOWED_HOSTS=nomad.example.com, nomad.tail1234.ts.net:8443 # proxy and tailnet/' \
  "$TEMPLATE" > "$SANDBOX/operator.yml"

# --- Case 7: a re-run of the installer keeps the names the operator listed, without the comment.
if install_rerun install-keep "$SANDBOX/operator.yml" \
  && [[ "$(admin_hosts_line "$SANDBOX/install-keep/compose.yml")" == '2|      - NOMAD_ALLOWED_HOSTS=nomad.example.com, nomad.tail1234.ts.net:8443' ]]; then
  pass "installer: a re-run keeps the names NOMAD_ALLOWED_HOSTS lists"
else
  fail "installer: a re-run keeps the names NOMAD_ALLOWED_HOSTS lists"
  cat "$CLI_OUT"
fi

# --- Case 8: a first install leaves it empty, as the template has it.
if install_rerun install-fresh '' \
  && [[ "$(admin_hosts_line "$SANDBOX/install-fresh/compose.yml")" == '2|      - NOMAD_ALLOWED_HOSTS=' ]]; then
  pass "installer: a first install leaves NOMAD_ALLOWED_HOSTS empty"
else
  fail "installer: a first install leaves NOMAD_ALLOWED_HOSTS empty"
  cat "$CLI_OUT"
fi

# --- Case 9: a value with characters no host name has never reaches sed: the installer warns and
# leaves the setting empty, and the rest of the file is filled as usual.
sed 's/^\(      - NOMAD_ALLOWED_HOSTS=\).*/\1a.example.com|e\&x\\y/' "$SANDBOX/operator.yml" > "$SANDBOX/unsafe.yml"
if install_rerun install-unsafe "$SANDBOX/unsafe.yml" \
  && [[ "$(admin_hosts_line "$SANDBOX/install-unsafe/compose.yml")" == '2|      - NOMAD_ALLOWED_HOSTS=' ]] \
  && grep -q 'Could not carry over NOMAD_ALLOWED_HOSTS' "$CLI_OUT" \
  && grep -q '^      - APP_KEY=existing-value$' "$SANDBOX/install-unsafe/compose.yml"; then
  pass "installer: a value with characters no host name has is dropped with a warning"
else
  fail "installer: a value with characters no host name has is dropped with a warning"
  cat "$CLI_OUT"
fi

# --- Case 10: the forms the admin also reads, a URL, quotes and a wildcard it logs as ignored, are
# carried over as written.
sed 's|^\(      - NOMAD_ALLOWED_HOSTS=\).*|\1"https://nomad.example.com/",*.example.net|' "$SANDBOX/operator.yml" > "$SANDBOX/url-form.yml"
if install_rerun install-url-form "$SANDBOX/url-form.yml" \
  && [[ "$(admin_hosts_line "$SANDBOX/install-url-form/compose.yml")" == '2|      - NOMAD_ALLOWED_HOSTS="https://nomad.example.com/",*.example.net' ]] \
  && ! grep -q 'Could not carry over NOMAD_ALLOWED_HOSTS' "$CLI_OUT"; then
  pass "installer: a re-run keeps NOMAD_ALLOWED_HOSTS written as a URL, in quotes or with a wildcard"
else
  fail "installer: a re-run keeps NOMAD_ALLOWED_HOSTS written as a URL, in quotes or with a wildcard"
  cat "$CLI_OUT"
fi

if ((failures > 0)); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
