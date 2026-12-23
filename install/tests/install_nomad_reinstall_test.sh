#!/bin/bash
#
# install_nomad_reinstall_test.sh
#
# Re-running install_nomad.sh on a host that already has Nomad must keep the
# MySQL data directory whenever compose.yml holds credentials to reuse, move it
# aside under a timestamped name (never delete it) only when there are none,
# carry a relocated storage path over into the new compose.yml,
# and move the admin image tag only forward, to a validated release tag whose
# image was pulled, keeping the installed tag otherwise, also when its image has
# to be pulled again because it is not on disk. It must also rebuild
# the sidecar images from the files it downloaded. The installer is sourced
# with sudo, curl, docker and generateRandomPass replaced by stubs, so the
# tests need no root, Docker or network and only touch a temp sandbox.
#
# Usage:  bash install/tests/install_nomad_reinstall_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2016,SC2329
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALLER="${SCRIPT_DIR}/../install_nomad.sh"
UPDATER="${SCRIPT_DIR}/../update_nomad.sh"
TEMPLATE_FILE="${SCRIPT_DIR}/../management_compose.yaml"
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

if ! grep -Fq '[[ "${BASH_SOURCE[0]}" == "$0" ]]' "$INSTALLER"; then
  fail "installer can be sourced without running main"
  exit 1
fi

# shellcheck source=install/install_nomad.sh
source "$INSTALLER"

# --- Harness: stubs for every host-touching command the functions under test call.
sudo() { "$@"; }
generateRandomPass() { printf 'new-random-value'; }
# docker records every call except `image inspect`, which only reports whether the image
# is on disk (DOCKER_INSPECT_STATUS); a pull of the admin tag FAIL_PULL_TAG fails, and every
# other call returns DOCKER_PULL_STATUS.
DOCKER_CALLS="$SANDBOX/docker-calls"
DOCKER_PULL_STATUS=0
DOCKER_INSPECT_STATUS=0
FAIL_PULL_TAG=''
docker() {
  if [[ "${1:-} ${2:-}" == 'image inspect' ]]; then
    return "$DOCKER_INSPECT_STATUS"
  fi
  printf '%s\n' "$*" >> "$DOCKER_CALLS"
  if [[ -n "$FAIL_PULL_TAG" && "$*" == "pull ghcr.io/hermes-os/nomad:${FAIL_PULL_TAG}" ]]; then
    return 1
  fi
  return "$DOCKER_PULL_STATUS"
}
CURL_REDIRECT=''
CURL_STATUS=0
curl() {
  printf '%s' "$CURL_REDIRECT"
  return "$CURL_STATUS"
}
# shellcheck disable=SC2034  # read by the sourced download_management_compose_file
local_ip_address='198.51.100.20'

write_template() {
  cat > "$1" <<'YAML'
services:
  admin:
    image: ghcr.io/hermes-os/nomad:latest
    environment:
      - URL=replaceme
      - APP_KEY=replaceme
      - DB_PASSWORD=replaceme
  mysql:
    environment:
      - MYSQL_ROOT_PASSWORD=replaceme
      - MYSQL_PASSWORD=replaceme
YAML
}

# Writes an installed compose.yml with credentials and the admin image tag $2 (default v1.35.3).
write_existing_compose() {
  cat > "$1" <<YAML
services:
  admin:
    image: ghcr.io/hermes-os/nomad:${2:-v1.35.3}
    environment:
      - URL=http://192.0.2.10:8080
      - APP_KEY=existing-app-key
      - DB_PASSWORD=existing-db-password
  mysql:
    environment:
      - MYSQL_ROOT_PASSWORD=existing-root-password
      - MYSQL_PASSWORD=existing-db-password
YAML
}

# Creates an installation directory holding a live MySQL data directory and prints its path.
new_install_dir() {
  local dir="$SANDBOX/$1"
  mkdir -p "$dir/mysql"
  printf 'live database' > "$dir/mysql/ibdata1"
  printf '%s' "$dir"
}

orphaned_dirs() {
  compgen -G "$1/mysql.orphaned.*" || true
}

TEMPLATE="$SANDBOX/template.yaml"
write_template "$TEMPLATE"

# --- Case 1: credentials in compose.yml -> the data directory stays exactly where it is.
NOMAD_DIR="$(new_install_dir case1)"
write_existing_compose "$NOMAD_DIR/compose.yml"
admin_image_tag='latest'
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ "$(cat "$NOMAD_DIR/mysql/ibdata1")" == 'live database' ]] \
  && [[ -z "$(orphaned_dirs "$NOMAD_DIR")" ]] \
  && grep -q 'MYSQL_ROOT_PASSWORD=existing-root-password' "$NOMAD_DIR/compose.yml" \
  && grep -q 'DB_PASSWORD=existing-db-password' "$NOMAD_DIR/compose.yml"; then
  pass "re-run with credentials keeps the MySQL data directory and the credentials"
else
  fail "re-run with credentials keeps the MySQL data directory and the credentials"
  cat "$SANDBOX/out"
fi

# --- Case 2: no compose.yml (a first attempt that died before writing it) -> the data
# directory is moved aside with a timestamp, its content intact, and the move is announced.
NOMAD_DIR="$(new_install_dir case2)"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ ! -e "$NOMAD_DIR/mysql" ]] \
  && orphaned="$(orphaned_dirs "$NOMAD_DIR")" \
  && [[ "$(wc -l <<< "$orphaned")" -eq 1 ]] \
  && [[ "$orphaned" =~ /mysql\.orphaned\.[0-9]{14}$ ]] \
  && [[ "$(cat "$orphaned/ibdata1")" == 'live database' ]] \
  && grep -q "Moving it to ${orphaned}" "$SANDBOX/out"; then
  pass "re-run without credentials moves the MySQL data directory aside and says where"
else
  fail "re-run without credentials moves the MySQL data directory aside and says where"
  cat "$SANDBOX/out"
fi

# --- Case 3: compose.yml with unresolved placeholders counts as no credentials.
NOMAD_DIR="$(new_install_dir case3)"
write_template "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE") > "$SANDBOX/out" 2>&1 \
  && [[ ! -e "$NOMAD_DIR/mysql" ]] \
  && [[ -n "$(orphaned_dirs "$NOMAD_DIR")" ]]; then
  pass "placeholder credentials move the MySQL data directory aside"
else
  fail "placeholder credentials move the MySQL data directory aside"
  cat "$SANDBOX/out"
fi

# --- Case 3b: a relocated storage folder survives the re-run in all three places the shipped
# template names it (admin volume, NOMAD_STORAGE_PATH, disk-collector volume).
NOMAD_DIR="$(new_install_dir case3b)"
sed -e 's|/opt/nomad/storage|/mnt/My Data/nomad|g' \
  -e 's|=replaceme|=existing-value|' "$TEMPLATE_FILE" > "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE_FILE") > "$SANDBOX/out" 2>&1 \
  && grep -qx '      - /mnt/My Data/nomad:/app/storage' "$NOMAD_DIR/compose.yml" \
  && grep -qx '      - NOMAD_STORAGE_PATH=/mnt/My Data/nomad' "$NOMAD_DIR/compose.yml" \
  && grep -qx '      - /mnt/My Data/nomad:/storage' "$NOMAD_DIR/compose.yml" \
  && ! grep -q '/opt/nomad/storage' "$NOMAD_DIR/compose.yml" \
  && grep -q 'Kept the relocated storage path /mnt/My Data/nomad' "$SANDBOX/out"; then
  pass "re-run keeps a relocated storage path"
else
  fail "re-run keeps a relocated storage path"
  cat "$SANDBOX/out"
  grep -n 'storage' "$NOMAD_DIR/compose.yml"
fi

# --- Case 3c: a storage path that cannot go through sed safely is not carried over, and the
# installer says so instead of writing a broken compose file.
NOMAD_DIR="$(new_install_dir case3c)"
sed -e 's|/opt/nomad/storage:/app/storage|/mnt/a\&b:/app/storage|' "$TEMPLATE_FILE" > "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE_FILE") > "$SANDBOX/out" 2>&1 \
  && grep -qx '      - /opt/nomad/storage:/app/storage' "$NOMAD_DIR/compose.yml" \
  && grep -q "Could not carry over the storage path '/mnt/a&b'" "$SANDBOX/out"; then
  pass "unsafe storage path is reported, not spliced into sed"
else
  fail "unsafe storage path is reported, not spliced into sed"
  cat "$SANDBOX/out"
fi

# --- Case 3d: the default storage path is left alone without a message.
NOMAD_DIR="$(new_install_dir case3d)"
cp "$TEMPLATE_FILE" "$NOMAD_DIR/compose.yml"
if (download_management_compose_file "$TEMPLATE_FILE") > "$SANDBOX/out" 2>&1 \
  && grep -qx '      - /opt/nomad/storage:/app/storage' "$NOMAD_DIR/compose.yml" \
  && ! grep -q 'storage path' "$SANDBOX/out"; then
  pass "default storage path stays without a message"
else
  fail "default storage path stays without a message"
  cat "$SANDBOX/out"
fi

# --- Case 4: the installer never deletes a MySQL data directory.
if ! grep -Eq 'rm[[:space:]]+-rf?[[:space:]].*mysql' "$INSTALLER"; then
  pass "installer contains no rm -rf of the MySQL data directory"
else
  fail "installer contains no rm -rf of the MySQL data directory"
fi

# --- Case 5: the confirmation prompt and the port-conflict message describe a re-run truthfully.
if grep -q 'keeps the existing credentials, database and storage' "$INSTALLER" \
  && grep -q 'A relocated storage path is kept; any other manual edits' "$INSTALLER" \
  && ! grep -q 'will reset the database' "$INSTALLER"; then
  pass "installer messages say a re-run keeps the database"
else
  fail "installer messages say a re-run keeps the database"
fi

# --- Case 6: the shipped template never pulls on `docker compose up`.
if ! grep -Eq '^[[:space:]]*pull_policy:[[:space:]]*always' "$TEMPLATE_FILE"; then
  pass "compose template has no pull_policy: always"
else
  fail "compose template has no pull_policy: always"
fi

# Each tag case runs resolve_admin_image_tag in its own installation directory, because
# the installed compose.yml decides the starting tag.
# --- Case 7: a first install pins the admin image to a release whose image pulls.
NOMAD_DIR="$(new_install_dir case7)"
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.36.2' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.36.2' ]] \
  && (download_management_compose_file "$TEMPLATE") >> "$SANDBOX/out" 2>&1 \
  && grep -qx '    image: ghcr.io/hermes-os/nomad:v1.36.2' "$NOMAD_DIR/compose.yml"; then
  pass "installer pins the admin image to the pulled release tag"
else
  fail "installer pins the admin image to the pulled release tag (tag='${admin_image_tag}')"
  cat "$SANDBOX/out"
fi

# --- Case 8: a tag that is not vX.Y.Z never reaches sed or docker; a first install keeps
# :latest and refreshes that image instead.
NOMAD_DIR="$(new_install_dir case8)"
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2|evil'
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'latest' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:latest' ]]; then
  pass "malformed release tag keeps :latest and pulls only that"
else
  fail "malformed release tag keeps :latest and pulls only that (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 9: no reachable release keeps :latest on a first install and refreshes it.
NOMAD_DIR="$(new_install_dir case9)"
CURL_REDIRECT=''
CURL_STATUS=22
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'latest' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:latest' ]]; then
  pass "unreachable release lookup keeps :latest and refreshes it"
else
  fail "unreachable release lookup keeps :latest and refreshes it (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 10: a release whose image cannot be pulled keeps :latest so the first start works,
# even when refreshing :latest fails too.
NOMAD_DIR="$(new_install_dir case10)"
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
DOCKER_PULL_STATUS=1
: > "$DOCKER_CALLS"
if resolve_admin_image_tag > "$SANDBOX/out" 2>&1 \
  && [[ "$admin_image_tag" == 'latest' ]] \
  && (download_management_compose_file "$TEMPLATE") >> "$SANDBOX/out" 2>&1 \
  && grep -qx '    image: ghcr.io/hermes-os/nomad:latest' "$NOMAD_DIR/compose.yml"; then
  pass "release without a pullable image keeps :latest"
else
  fail "release without a pullable image keeps :latest (tag='${admin_image_tag}')"
  cat "$SANDBOX/out"
fi

# --- Case 11: while nothing is published, GitHub redirects /releases/latest to /releases.
# That is reported as no release rather than as a malformed tag, and :latest is kept and
# refreshed.
NOMAD_DIR="$(new_install_dir case11)"
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'latest' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:latest' ]] \
  && grep -q 'No published Nomad release found' "$SANDBOX/out" \
  && ! grep -q 'Unexpected release tag' "$SANDBOX/out"; then
  pass "no published release keeps :latest without a malformed-tag warning"
else
  fail "no published release keeps :latest without a malformed-tag warning (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 12: a re-run on a host pinned to a release keeps that release when no newer one
# can be resolved, instead of writing :latest over it.
NOMAD_DIR="$(new_install_dir case12)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.35.3
CURL_REDIRECT=''
CURL_STATUS=22
DOCKER_PULL_STATUS=0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.35.3' ]] \
  && [[ ! -s "$DOCKER_CALLS" ]] \
  && (download_management_compose_file "$TEMPLATE") >> "$SANDBOX/out" 2>&1 \
  && grep -qx '    image: ghcr.io/hermes-os/nomad:v1.35.3' "$NOMAD_DIR/compose.yml"; then
  pass "re-run keeps the pinned release when the release lookup fails"
else
  fail "re-run keeps the pinned release when the release lookup fails (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 13: ... and when the newer release's image cannot be pulled.
NOMAD_DIR="$(new_install_dir case13)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.35.3
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
DOCKER_PULL_STATUS=1
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.35.3' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.36.2' ]]; then
  pass "re-run keeps the pinned release when the newer image cannot be pulled"
else
  fail "re-run keeps the pinned release when the newer image cannot be pulled (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 14: a re-run moves a pinned release forward once the newer image is pulled.
NOMAD_DIR="$(new_install_dir case14)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.35.3
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.36.2'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.36.2' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.36.2' ]]; then
  pass "re-run moves a pinned release forward to the newer release"
else
  fail "re-run moves a pinned release forward to the newer release (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 15: an early-access prerelease is never moved back to an older release.
NOMAD_DIR="$(new_install_dir case15)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.36.0-rc.1
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.35.3'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.36.0-rc.1' ]] && [[ ! -s "$DOCKER_CALLS" ]]; then
  pass "re-run keeps a prerelease when the latest release is older"
else
  fail "re-run keeps a prerelease when the latest release is older (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 16: an installed tag that is not a release tag never reaches sed; it falls back
# to :latest like a first install.
NOMAD_DIR="$(new_install_dir case16)"
write_existing_compose "$NOMAD_DIR/compose.yml" 'v1.35.3|evil'
CURL_REDIRECT=''
CURL_STATUS=22
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'latest' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:latest' ]]; then
  pass "unrecognised installed tag falls back to :latest"
else
  fail "unrecognised installed tag falls back to :latest (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 17: a pinned tag whose image is neither on disk nor in the registry (an upstream
# tag that the legacy migration carried over onto this image name) starts from :latest like a
# first install.
NOMAD_DIR="$(new_install_dir case17)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.34.0
CURL_REDIRECT=''
CURL_STATUS=22
DOCKER_PULL_STATUS=0
DOCKER_INSPECT_STATUS=1
FAIL_PULL_TAG=v1.34.0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'latest' ]] \
  && [[ "$(paste -sd ' ' "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.34.0 pull ghcr.io/hermes-os/nomad:latest' ]] \
  && grep -q 'nomad:v1.34.0 is not on this host and could not be pulled' "$SANDBOX/out"; then
  pass "pinned tag that is neither on disk nor pullable falls back to :latest"
else
  fail "pinned tag that is neither on disk nor pullable falls back to :latest (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 17b: ... and, once a release is published, that release is pinned, even when it is
# older than the unpublished tag.
NOMAD_DIR="$(new_install_dir case17b)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.36.0
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.35.3'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
DOCKER_INSPECT_STATUS=1
FAIL_PULL_TAG=v1.36.0
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.35.3' ]] \
  && [[ "$(paste -sd ' ' "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.36.0 pull ghcr.io/hermes-os/nomad:v1.35.3' ]]; then
  pass "pinned tag that is neither on disk nor pullable gives way to the published release"
else
  fail "pinned tag that is neither on disk nor pullable gives way to the published release (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

# --- Case 17c: a pinned prerelease whose image is not on disk but can be pulled (a host
# restored onto new hardware, or whose images were pruned) is pulled and kept: the older
# release would run against a database the prerelease already migrated.
NOMAD_DIR="$(new_install_dir case17c)"
write_existing_compose "$NOMAD_DIR/compose.yml" v1.36.0-rc.1
CURL_REDIRECT='https://github.com/hermes-os/nomad/releases/tag/v1.35.3'
CURL_STATUS=0
DOCKER_PULL_STATUS=0
DOCKER_INSPECT_STATUS=1
FAIL_PULL_TAG=''
: > "$DOCKER_CALLS"
resolve_admin_image_tag > "$SANDBOX/out" 2>&1
if [[ "$admin_image_tag" == 'v1.36.0-rc.1' ]] \
  && [[ "$(cat "$DOCKER_CALLS")" == 'pull ghcr.io/hermes-os/nomad:v1.36.0-rc.1' ]]; then
  pass "pinned prerelease without a local image is pulled and kept over an older release"
else
  fail "pinned prerelease without a local image is pulled and kept over an older release (tag='${admin_image_tag}')"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi
DOCKER_INSPECT_STATUS=0

# --- Case 18: main resolves the tag after the legacy migration (which moves an old
# installation's compose.yml into NOMAD_DIR) and before it writes compose.yml.
migrate_line=$(grep -n '^[[:space:]]*migrate_legacy_installation || exit 1$' "$INSTALLER" | tail -n 1 | cut -d: -f1)
resolve_line=$(grep -n '^[[:space:]]*resolve_admin_image_tag$' "$INSTALLER" | tail -n 1 | cut -d: -f1)
download_line=$(grep -n '^[[:space:]]*download_management_compose_file "\$preflight_compose_file"$' "$INSTALLER" | tail -n 1 | cut -d: -f1)
if [[ -n "$migrate_line" && -n "$resolve_line" && -n "$download_line" ]] \
  && [[ "$migrate_line" -lt "$resolve_line" && "$resolve_line" -lt "$download_line" ]]; then
  pass "main resolves the admin image tag after the legacy migration and before writing compose.yml"
else
  fail "main resolves the admin image tag after the legacy migration and before writing compose.yml"
fi

# --- Case 19: the installer and update_nomad.sh compare tags with the same function
# (update_image_tag_test.sh checks its behaviour).
installer_compare="$(sed -n '/^release_is_newer() {$/,/^}$/p' "$INSTALLER")"
updater_compare="$(sed -n '/^release_is_newer() {$/,/^}$/p' "$UPDATER")"
if [[ -n "$installer_compare" && "$installer_compare" == "$updater_compare" ]]; then
  pass "installer and update_nomad.sh share one release_is_newer"
else
  fail "installer and update_nomad.sh share one release_is_newer"
fi

# --- Case 20: the stack starts with --build. The sidecar scripts are copied into their images,
# and `docker compose up -d` alone builds a `build:` service only when its image is missing, so
# without it a re-run would keep the old updater and disk collector.
: > "$DOCKER_CALLS"
if (start_management_containers) > "$SANDBOX/out" 2>&1 \
  && grep -Eq '^compose .* up -d --build$' "$DOCKER_CALLS"; then
  pass "installer starts the stack with --build, so a re-run rebuilds the sidecars"
else
  fail "installer starts the stack with --build, so a re-run rebuilds the sidecars"
  cat "$SANDBOX/out" "$DOCKER_CALLS"
fi

if (( failures > 0 )); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
