#!/bin/bash

# Nomad Update Script

###################################################################################################################################################################################################

# Script                | Nomad Update Script
# Version               | 1.0.1
# Author                | Crosstalk Solutions, LLC
# Website               | https://crosstalksolutions.com

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                           Color Codes                                                                                           #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

RESET='\033[0m'
YELLOW='\033[1;33m'
WHITE_R='\033[39m' # Same as GRAY_R for terminals with white background.
GRAY_R='\033[39m'
RED='\033[1;31m' # Light Red.
GREEN='\033[1;32m' # Light Green.

NOMAD_DIR="${NOMAD_DIR:-/opt/nomad}"
LEGACY_NOMAD_DIR="${LEGACY_NOMAD_DIR:-/opt/project-nomad}"
COMPOSE_PROJECT_NAME="nomad"
LEGACY_COMPOSE_PROJECT_NAME="project-nomad"
LEGACY_MIGRATION_PERFORMED='false'
ADMIN_IMAGE_REPO="ghcr.io/hermes-os/nomad"
RELEASES_LATEST_URL="https://github.com/hermes-os/nomad/releases/latest"

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                           Functions                                                                                             #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

header_red() {
  if [[ "${script_option_debug}" != 'true' ]]; then clear; clear; fi
  echo -e "${RED}#########################################################################${RESET}\\n"
}

check_has_sudo() {
  if sudo -n true 2>/dev/null; then
    echo -e "${GREEN}#${RESET} User has sudo permissions.\\n"
  else
    echo "User does not have sudo permissions"
    header_red
    echo -e "${RED}#${RESET} This script requires sudo permissions to run. Please run the script with sudo.\\n"
    echo -e "${RED}#${RESET} For example: sudo bash $(basename "$0")"
    exit 1
  fi
}

check_is_bash() {
  if [[ -z "$BASH_VERSION" ]]; then
    header_red
    echo -e "${RED}#${RESET} This script requires bash to run. Please run the script using bash.\\n"
    echo -e "${RED}#${RESET} For example: bash $(basename "$0")"
    exit 1
  fi
    echo -e "${GREEN}#${RESET} This script is running in bash.\\n"
}

check_is_debian_based() {
  if [[ ! -f /etc/debian_version ]]; then
    header_red
    echo -e "${RED}#${RESET} This script is designed to run on Debian-based systems only.\\n"
    echo -e "${RED}#${RESET} Please run this script on a Debian-based system and try again."
    exit 1
  fi
    echo -e "${GREEN}#${RESET} This script is running on a Debian-based system.\\n"
}

get_update_confirmation(){
  read -p "This script will update Nomad and its dependencies on your machine. No data loss is expected, but you should always back up your data before proceeding. Are you sure you want to continue? (y/n): " choice
  case "$choice" in
    y|Y )
      echo -e "${GREEN}#${RESET} User chose to continue with the update."
      ;;
    n|N )
      echo -e "${RED}#${RESET} User chose not to continue with the update."
      exit 0
      ;;
    * )
      echo "Invalid Response"
      echo "User chose not to continue with the update."
      exit 0
      ;;
  esac
}

ensure_docker_installed_and_running() {
  if ! command -v docker &> /dev/null; then
    echo -e "${RED}#${RESET} Docker is not installed. This is unexpected, as Nomad requires Docker to run. Did you mean to use the install script instead of the update script?"
    exit 1
  fi

  if ! systemctl is-active --quiet docker; then
    echo -e "${RED}#${RESET} Docker is not running. Attempting to start Docker..."
    sudo systemctl start docker
    if ! systemctl is-active --quiet docker; then
      echo -e "${RED}#${RESET} Failed to start Docker. Please start Docker and try again."
      exit 1
    fi
  fi
}

check_docker_compose() {
  # Check if 'docker compose' (v2 plugin) is available
  if ! docker compose version &>/dev/null; then
    echo -e "${RED}#${RESET} Docker Compose v2 is not installed or not available as a Docker plugin."
    echo -e "${YELLOW}#${RESET} This script requires 'docker compose' (v2), not 'docker-compose' (v1)."
    echo -e "${YELLOW}#${RESET} Please read the Docker documentation at https://docs.docker.com/compose/install/ for instructions on how to install Docker Compose v2."
    exit 1
  fi
}

ensure_docker_compose_file_exists() {
  if [ ! -f "${NOMAD_DIR}/compose.yml" ]; then
    echo -e "${RED}#${RESET} compose.yml file not found. Please ensure it exists at ${NOMAD_DIR}/compose.yml."
    exit 1
  fi
}

migrate_legacy_compose_file() {
  local compose_file="$1"

  sed -i \
    -e 's|^name: project-nomad$|name: nomad|' \
    -e 's|^COMPOSE_PROJECT_NAME="project-nomad"$|COMPOSE_PROJECT_NAME="nomad"|' \
    -e 's|ghcr.io/crosstalk-solutions/project-nomad|ghcr.io/hermes-os/nomad|g' \
    -e 's|/opt/project-nomad|/opt/nomad|g' \
    -e 's|^\([[:space:]]*-[[:space:]]*DOZZLE_ENABLE_SHELL\)[[:space:]]*=[[:space:]]*true$|\1=false|' \
    -e 's|^\([[:space:]]*-[[:space:]]*DOZZLE_ENABLE_SHELL\)[[:space:]]*=[[:space:]]*true\([[:space:]].*\)$|\1=false\2|' \
    "$compose_file"
}

# Turns off the bundled Dozzle's usage beacon (b.dozzle.dev) and its automatic GitHub release check
# in a compose.yml written before install/management_compose.yaml set them: adds
# DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual, exactly as the template has them,
# after the last DOZZLE_ item of the dozzle service's environment list. Only that list counts:
# the program tracks the service's own keys, so a DOZZLE_ item under labels or in a command
# block is neither an anchor nor a setting. A key the environment already sets, to any value, is
# kept, so an operator who turned either back on keeps that choice. Only the dozzle service
# changes, a second run changes nothing, and a failure only warns: these are privacy defaults, not
# a reason to stop an update. The awk program is the same as in migrate_dozzle_privacy_settings in
# sidecar-updater/update-watcher.sh.
add_dozzle_privacy_settings() {
  local compose_file="$1"
  local temp_file output added written status
  # Writes the new file to `out` and prints each setting it adds, then the number of bytes it
  # wrote. Exits 10 when there is no dozzle service and 11 when its environment list has no
  # DOZZLE_ item to add the settings after; awk itself exits 1 or 2 on an error.
  local program='
    { line[NR] = $0 }
    END {
      found = 0; in_services = 0; service_indent = -1; key_indent = -1; in_env = 0
      anchor = 0; has_beacon = 0; has_release = 0
      for (i = 1; i <= NR; i++) {
        text = line[i]
        if (text ~ /^[[:space:]]*(#.*)?$/) continue
        match(text, /^ */)
        if (RLENGTH == 0) {
          if (found == 1) found = 2
          in_services = (text ~ /^services:[[:space:]]*(#.*)?$/)
          continue
        }
        if (!in_services) continue
        if (service_indent < 0) service_indent = RLENGTH
        if (RLENGTH <= service_indent) {
          if (found == 1) found = 2
          if (found == 0 && text ~ /^ *dozzle:[[:space:]]*(#.*)?$/) found = 1
          continue
        }
        if (found != 1) continue
        if (key_indent < 0) key_indent = RLENGTH
        if (RLENGTH == key_indent && text !~ /^ *-/) in_env = (text ~ /^ *environment:[[:space:]]*(#.*)?$/)
        if (!in_env) continue
        sub(/[[:space:]]#.*$/, "", text)
        if (text ~ /^[[:space:]]*-[[:space:]]*DOZZLE_[A-Z0-9_]*[[:space:]]*=/) anchor = i
        if (text ~ /(^|[^A-Za-z0-9_])DOZZLE_NO_ANALYTICS([^A-Za-z0-9_]|$)/) has_beacon = 1
        if (text ~ /(^|[^A-Za-z0-9_])DOZZLE_RELEASE_CHECK_MODE([^A-Za-z0-9_]|$)/) has_release = 1
      }
      if (found == 0) exit 10
      if (has_beacon && has_release) exit 0
      if (anchor == 0) exit 11
      match(line[anchor], /^[[:space:]]*-[[:space:]]*/)
      prefix = substr(line[anchor], 1, RLENGTH)
      bytes = 0
      for (i = 1; i <= NR; i++) {
        print line[i] > out
        bytes += length(line[i]) + 1
        if (i != anchor) continue
        if (!has_beacon) {
          text = prefix "DOZZLE_NO_ANALYTICS=true # No usage beacon to b.dozzle.dev; set to false to send it"
          print text > out
          bytes += length(text) + 1
          print "DOZZLE_NO_ANALYTICS=true"
        }
        if (!has_release) {
          text = prefix "DOZZLE_RELEASE_CHECK_MODE=manual # No GitHub release check on every visit; set to automatic to check"
          print text > out
          bytes += length(text) + 1
          print "DOZZLE_RELEASE_CHECK_MODE=manual"
        }
      }
      close(out)
      print bytes
    }
  '

  if [[ ! -r "$compose_file" ]]; then
    echo -e "${YELLOW}#${RESET} Cannot read ${compose_file}; skipping Dozzle's privacy settings."
    return 0
  fi
  # A copy next to compose.yml keeps its mode and owner, and mv replaces the file in one step.
  if ! temp_file=$(mktemp "${compose_file}.XXXXXX") || ! cp -p "$compose_file" "$temp_file"; then
    [[ -n "${temp_file:-}" ]] && rm -f "$temp_file"
    echo -e "${YELLOW}#${RESET} Cannot write next to ${compose_file}; skipping Dozzle's privacy settings."
    return 0
  fi
  # LC_ALL=C makes length() count bytes, as wc -c does.
  output=$(LC_ALL=C awk -v out="$temp_file" "$program" "$compose_file")
  status=$?
  added="${output%$'\n'*}"
  written="${output##*$'\n'}"
  # Some awks, BusyBox's among them, ignore write errors and still exit 0, so on a full disk the
  # copy can come out short. Status 12 marks that case: the copy never replaces compose.yml.
  if [[ "$status" -eq 0 && -n "$output" ]] \
    && ! { [[ "$written" =~ ^[0-9]+$ ]] && [[ "$(wc -c < "$temp_file")" -eq "$written" ]]; }; then
    status=12
  fi
  if [[ "$status" -eq 0 && -n "$output" ]] && mv -f "$temp_file" "$compose_file"; then
    echo -e "${GREEN}#${RESET} Added ${added//$'\n'/ and } to the dozzle service in ${compose_file}."
    return 0
  fi
  rm -f "$temp_file"
  case "$status" in
    0)
      if [[ -n "$output" ]]; then
        echo -e "${YELLOW}#${RESET} Could not replace ${compose_file}; Dozzle's usage beacon and release check stay as they were."
      else
        echo -e "${GREEN}#${RESET} Dozzle's DOZZLE_NO_ANALYTICS and DOZZLE_RELEASE_CHECK_MODE are already set in ${compose_file}; keeping them."
      fi
      ;;
    10) echo -e "${GREEN}#${RESET} No dozzle service in ${compose_file}; no Dozzle privacy settings to add." ;;
    11) echo -e "${YELLOW}#${RESET} The dozzle service in ${compose_file} has no DOZZLE_ environment list item to add DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual after. Add them to its environment yourself to turn off Dozzle's usage beacon and release check." ;;
    12) echo -e "${YELLOW}#${RESET} Could not write all of the new ${compose_file} (is the disk full?); it is unchanged, and Dozzle's usage beacon and release check stay as they were." ;;
    *) echo -e "${YELLOW}#${RESET} Could not add Dozzle's privacy settings to ${compose_file}; continuing the update without them." ;;
  esac
  return 0
}

migrate_legacy_installation() {
  if [[ -L "$LEGACY_NOMAD_DIR" ]] && [[ -e "$NOMAD_DIR" ]] &&
    [[ "$(readlink -f "$LEGACY_NOMAD_DIR")" == "$(readlink -f "$NOMAD_DIR")" ]]; then
    LEGACY_MIGRATION_PERFORMED='true'
    migrate_legacy_runtime_files
    return 0
  fi

  if [[ ! -e "$LEGACY_NOMAD_DIR" ]]; then
    return 0
  fi

  if [[ -e "$NOMAD_DIR" ]]; then
    echo -e "${RED}#${RESET} Both ${NOMAD_DIR} and the legacy installation directory exist. Move or remove one before continuing."
    exit 1
  fi

  if [[ -f "${LEGACY_NOMAD_DIR}/compose.yml" ]]; then
    docker compose -p "$LEGACY_COMPOSE_PROJECT_NAME" -f "${LEGACY_NOMAD_DIR}/compose.yml" down || true
  fi
  mv "$LEGACY_NOMAD_DIR" "$NOMAD_DIR"
  # Existing app containers retain their original bind configuration until they are recreated.
  ln -s "$NOMAD_DIR" "$LEGACY_NOMAD_DIR"
  migrate_legacy_runtime_files
  LEGACY_MIGRATION_PERFORMED='true'
}

migrate_legacy_runtime_files() {
  local file
  for file in "${NOMAD_DIR}/compose.yml" "${NOMAD_DIR}/sidecar-updater/update-watcher.sh"; do
    if [[ ! -f "$file" ]]; then
      continue
    fi
    migrate_legacy_compose_file "$file"
  done
}

migrate_legacy_container_networks() {
  if [[ "$LEGACY_MIGRATION_PERFORMED" != 'true' ]]; then
    return 0
  fi

  local container
  local container_networks
  local migration_failed='false'
  while read -r container; do
    case "$container" in
      nomad_admin|nomad_dozzle|nomad_mysql|nomad_redis|nomad_updater) continue ;;
    esac
    docker network connect nomad_default "$container" 2>/dev/null || true
    if ! container_networks=$(docker inspect --format '{{range $network, $_ := .NetworkSettings.Networks}}{{println $network}}{{end}}' "$container") ||
      ! grep -Fxq nomad_default <<< "$container_networks"; then
      echo "Failed to connect ${container} to nomad_default. It remains on the legacy network; resolve the Docker network error and rerun the updater." >&2
      migration_failed='true'
      continue
    fi
    if grep -Fxq project-nomad_default <<< "$container_networks" &&
      ! docker network disconnect project-nomad_default "$container" 2>/dev/null; then
      echo "Failed to disconnect ${container} from the legacy network. Resolve the Docker network error and rerun the updater." >&2
      migration_failed='true'
    fi
  done < <(docker ps -a --filter "name=^nomad_" --format "{{.Names}}")

  if [[ "$migration_failed" == 'true' ]]; then
    return 1
  fi

  if docker network inspect project-nomad_default &>/dev/null &&
    ! docker network rm project-nomad_default 2>/dev/null; then
    echo "Failed to remove the legacy network. Resolve its remaining Docker endpoints and rerun the updater." >&2
    return 1
  fi
}

# Succeeds when release tag $2 (vX.Y.Z) is newer than the admin image tag $1 that compose.yml
# names now. A tag without a version (latest, or none) always counts as older. A prerelease
# (vX.Y.Z-rc.N, installed through early access) counts as older than its own vX.Y.Z but newer
# than every earlier release, so an early-access host is never moved back to an older admin
# that would run against a database the prerelease has already migrated.
release_is_newer() {
  local installed="$1" release="${2#v}" installed_version
  [[ "$installed" =~ ^v?([0-9]+\.[0-9]+\.[0-9]+)(-.+)?$ ]] || return 0
  installed_version="${BASH_REMATCH[1]}"
  if [[ "$installed_version" == "$release" ]]; then
    [[ -n "${BASH_REMATCH[2]}" ]]
    return
  fi
  [[ "$(printf '%s\n%s\n' "$installed_version" "$release" | sort -V | tail -n1)" == "$release" ]]
}

# Moves compose.yml's admin image forward to the newest published release. The installer and
# the in-app updater pin that tag, so a plain `docker compose pull` would only refresh the
# version already installed. GitHub redirects /releases/latest to /releases/tag/vX.Y.Z, or to
# /releases while nothing is published; the tag must look like a release tag before it reaches
# sed, it must be newer than the tag compose.yml names (release_is_newer), and its image is
# pulled before compose.yml names it, so a failed pull leaves the file pointing at an image that
# is on disk. A tag that is not older than the release stays when its image is on this host or
# can be pulled, so an early-access host restored onto new hardware, or whose images were pruned,
# keeps its prerelease. Only a tag that cannot be pulled gives way to the release, as in the
# installer's resolve_admin_image_tag: the legacy migration keeps upstream's tag on this image
# name, and this repository may never have published it. Without a reachable release the current
# tag stays; the `docker compose pull` in force_recreate still needs the registry.
pin_admin_image_to_latest_release() {
  local compose_file="$1"
  local release_url tag installed

  if ! release_url=$(curl -fsSLI --connect-timeout 10 --max-time 30 -o /dev/null -w '%{url_effective}' "$RELEASES_LATEST_URL" 2>/dev/null); then
    echo -e "${YELLOW}#${RESET} Could not resolve the latest Nomad release; keeping the admin image tag in ${compose_file}."
    return 0
  fi
  if [[ "$release_url" != */releases/tag/* ]]; then
    echo -e "${YELLOW}#${RESET} No published Nomad release found; keeping the admin image tag in ${compose_file}."
    return 0
  fi
  tag="${release_url##*/}"
  if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo -e "${YELLOW}#${RESET} Unexpected release tag '${tag}'; keeping the admin image tag in ${compose_file}."
    return 0
  fi
  installed=$(sed -n 's|^[[:space:]]*image: ghcr\.io/hermes-os/nomad:||p' "$compose_file" | head -n1)
  if ! release_is_newer "$installed" "$tag"; then
    if docker image inspect "${ADMIN_IMAGE_REPO}:${installed}" > /dev/null 2>&1; then
      echo -e "${GREEN}#${RESET} The admin image is already at ${installed}, not older than release ${tag}; keeping it."
      return 0
    fi
    echo -e "${YELLOW}#${RESET} ${ADMIN_IMAGE_REPO}:${installed} is not on this host; pulling it..."
    if docker pull "${ADMIN_IMAGE_REPO}:${installed}"; then
      echo -e "${GREEN}#${RESET} Pulled ${ADMIN_IMAGE_REPO}:${installed}, which is not older than release ${tag}; keeping it."
      return 0
    fi
    echo -e "${YELLOW}#${RESET} ${ADMIN_IMAGE_REPO}:${installed} is not on this host and could not be pulled (for example, a tag kept from an upstream installation); moving to release ${tag}."
  fi
  echo -e "${YELLOW}#${RESET} Pulling ${ADMIN_IMAGE_REPO}:${tag}..."
  if ! docker pull "${ADMIN_IMAGE_REPO}:${tag}"; then
    echo -e "${YELLOW}#${RESET} Could not pull ${ADMIN_IMAGE_REPO}:${tag}; keeping the admin image tag in ${compose_file}."
    return 0
  fi
  if ! sed -i "s|^\([[:space:]]*image: ghcr\.io/hermes-os/nomad\):.*|\1:${tag}|" "$compose_file"; then
    echo -e "${RED}#${RESET} Failed to set the admin image tag in ${compose_file}."
    exit 1
  fi
  echo -e "${GREEN}#${RESET} Admin image set to release ${tag} in ${compose_file}."
}

# Upstream pulls the updater and disk-collector sidecars as prebuilt images; Nomad
# builds them on the host from ./sidecar-updater and ./sidecar-disk-collector, and publishes no
# sidecar images. A compose file carried over from an upstream install names those images (the
# legacy migration rewrites them to ghcr.io/hermes-os/nomad-*, which does not exist), so the pull
# below would fail. This script cannot download the sidecar build files; the installer can.
ensure_sidecars_build_on_host() {
  local compose_file="$1"

  if grep -Eq '^[[:space:]]*image:[[:space:]]*ghcr\.io/(hermes-os/nomad|crosstalk-solutions/project-nomad)-(sidecar-updater|disk-collector)([:@[:space:]]|$)' "$compose_file"; then
    echo -e "${RED}#${RESET} ${compose_file} pulls the updater or disk-collector sidecar as a prebuilt image, which Nomad does not publish."
    echo -e "${YELLOW}#${RESET} Stop Nomad with ${NOMAD_DIR}/stop_nomad.sh, then rerun the Nomad installer: it downloads the sidecar build files and refreshes the compose file, keeping the database and generated credentials."
    return 1
  fi
}

force_recreate() {
  migrate_legacy_compose_file "${NOMAD_DIR}/compose.yml"
  add_dozzle_privacy_settings "${NOMAD_DIR}/compose.yml"
  ensure_sidecars_build_on_host "${NOMAD_DIR}/compose.yml" || exit 1
  pin_admin_image_to_latest_release "${NOMAD_DIR}/compose.yml"

  echo -e "${YELLOW}#${RESET} Pulling the latest Docker images..."
  if ! docker compose -p "$COMPOSE_PROJECT_NAME" -f "${NOMAD_DIR}/compose.yml" pull; then
    echo -e "${RED}#${RESET} Failed to pull the latest Docker images. Please check your network connection and the Docker registry status, then try again."
    exit 1
  fi
  
  echo -e "${YELLOW}#${RESET} Forcing recreation of containers..."
  if ! docker compose -p "$COMPOSE_PROJECT_NAME" -f "${NOMAD_DIR}/compose.yml" up -d --force-recreate --build; then
    echo -e "${RED}#${RESET} Failed to recreate containers. Please check the Docker logs for more details."
    exit 1
  fi

  migrate_legacy_container_networks || return 1
}

get_local_ip() {
  local_ip_address=$(hostname -I | awk '{print $1}')
  if [[ -z "$local_ip_address" ]]; then
    echo -e "${RED}#${RESET} Unable to determine local IP address. Please check your network configuration."
    # Don't exit if we can't determine the local IP address, it's not critical for the installation
  fi
}

success_message() {
  echo -e "${GREEN}#${RESET} Nomad update completed successfully!\\n"
  echo -e "${GREEN}#${RESET} Installation files are located at ${NOMAD_DIR}\\n\n"
  echo -e "${GREEN}#${RESET} Nomad should automatically start whenever your device reboots. However, if you need to start it manually, you can always do so by running: ${WHITE_R}${NOMAD_DIR}/start_nomad.sh${RESET}\\n"
  echo -e "${GREEN}#${RESET} You can now access the management interface at http://localhost:8080 or http://${local_ip_address}:8080\\n"
  echo -e "${GREEN}#${RESET} Thank you for supporting Nomad!\\n"
}

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                           Main Script                                                                                           #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

# Pre-flight checks
check_is_debian_based
check_is_bash
check_has_sudo

# Main update
get_update_confirmation
ensure_docker_installed_and_running
check_docker_compose
migrate_legacy_installation
ensure_docker_compose_file_exists
force_recreate || exit 1
get_local_ip
success_message
