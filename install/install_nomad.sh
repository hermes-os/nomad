#!/bin/bash

# Nomad Installation Script

###################################################################################################################################################################################################

# Script                | Nomad Installation Script
# Version               | 1.0.0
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

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                  Constants & Variables                                                                                          #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

WHIPTAIL_TITLE="Nomad Installation"
NOMAD_DIR="${NOMAD_DIR:-/opt/nomad}"
LEGACY_NOMAD_DIR="${LEGACY_NOMAD_DIR:-/opt/project-nomad}"
COMPOSE_PROJECT_NAME="nomad"
LEGACY_COMPOSE_PROJECT_NAME="project-nomad"
MANAGEMENT_COMPOSE_FILE_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/management_compose.yaml"
SIDECAR_UPDATER_DOCKERFILE_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/sidecar-updater/Dockerfile"
SIDECAR_UPDATER_SCRIPT_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/sidecar-updater/update-watcher.sh"
SIDECAR_DISK_COLLECTOR_DOCKERFILE_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/sidecar-disk-collector/Dockerfile"
SIDECAR_DISK_COLLECTOR_SCRIPT_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/sidecar-disk-collector/collect-disk-info.sh"
START_SCRIPT_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/start_nomad.sh"
STOP_SCRIPT_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/stop_nomad.sh"
UPDATE_SCRIPT_URL="https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/update_nomad.sh"
ADMIN_IMAGE_REPO="ghcr.io/hermes-os/nomad"
RELEASES_LATEST_URL="https://github.com/hermes-os/nomad/releases/latest"
script_option_debug='true'
accepted_terms='false'
local_ip_address=''
admin_image_tag='latest'
LEGACY_MIGRATION_PERFORMED='false'
preflight_compose_file=''

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                           Functions                                                                                             #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

header() {
  if [[ "${script_option_debug}" != 'true' ]]; then clear; clear; fi
  echo -e "${GREEN}#########################################################################${RESET}\\n"
}

header_red() {
  if [[ "${script_option_debug}" != 'true' ]]; then clear; clear; fi
  echo -e "${RED}#########################################################################${RESET}\\n"
}

banner() {
  echo ""
  echo -e "${GREEN}"
  cat <<'NOMAD_ART'
                    _   _  ___  __  __    _    ____
                   | \ | |/ _ \|  \/  |  / \  |  _ \
                   |  \| | | | | |\/| | / _ \ | | | |
                   | |\  | |_| | |  | |/ ___ \| |_| |
                   |_| \_|\___/|_|  |_/_/   \_\____/
NOMAD_ART
  echo -e "${RESET}"
  echo -e "${WHITE_R}                 Offline knowledge and education server${RESET}\n"
  echo -e "${GREEN}#########################################################################${RESET}\n"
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

check_is_x86_64() {
  local arch
  arch="$(uname -m)"
  if [[ "${arch}" != "x86_64" && "${arch}" != "amd64" ]]; then
    echo -e "${YELLOW}#${RESET} WARNING: Detected architecture '${arch}'. Nomad officially supports x86_64 only.\\n"
    echo -e "${YELLOW}#${RESET} ARM64/aarch64 support is tracked in PR #419 and is not yet ready.\\n"
    echo -e "${YELLOW}#${RESET} Continuing on an unsupported architecture will likely fail and may leave\\n"
    echo -e "${YELLOW}#${RESET} partial Docker images and files behind that you'll need to clean up manually.\\n"
    echo -e "${YELLOW}#${RESET} Continuing in 10 seconds... press Ctrl+C now to abort.\\n"
    sleep 10
    return
  fi
  echo -e "${GREEN}#${RESET} Architecture check passed (${arch}).\\n"
}

ensure_dependencies_installed() {
  local missing_deps=()

  # Check for curl
  if ! command -v curl &> /dev/null; then
    missing_deps+=("curl")
  fi

  # Check for gpg (required for NVIDIA container toolkit keyring)
  if ! command -v gpg &> /dev/null; then
    missing_deps+=("gpg")
  fi

  # Check for whiptail (used for dialogs, though not currently active)
  # if ! command -v whiptail &> /dev/null; then
  #   missing_deps+=("whiptail")
  # fi

  if [[ ${#missing_deps[@]} -gt 0 ]]; then
    echo -e "${YELLOW}#${RESET} Installing required dependencies: ${missing_deps[*]}...\\n"
    sudo apt-get update
    sudo apt-get install -y "${missing_deps[@]}"

    # Verify installation
    for dep in "${missing_deps[@]}"; do
      if ! command -v "$dep" &> /dev/null; then
        echo -e "${RED}#${RESET} Failed to install $dep. Please install it manually and try again."
        exit 1
      fi
    done
    echo -e "${GREEN}#${RESET} Dependencies installed successfully.\\n"
  else
    echo -e "${GREEN}#${RESET} All required dependencies are already installed.\\n"
  fi
}

check_is_debug_mode(){
  # Check if the script is being run in debug mode
  if [[ "${script_option_debug}" == 'true' ]]; then
    echo -e "${YELLOW}#${RESET} Debug mode is enabled, the script will not clear the screen...\\n"
  else
    clear; clear
  fi
}

generateRandomPass() {
  local length="${1:-32}"  # Default to 32
  local password
  
  # Generate random password using /dev/urandom
  password=$(tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "$length")
  
  echo "$password"
}

ensure_docker_installed() {
  if ! command -v docker &> /dev/null; then
    echo -e "${YELLOW}#${RESET} Docker not found. Installing Docker...\\n"
    
    # Update package database
    sudo apt-get update
    
    # Install prerequisites
    sudo apt-get install -y ca-certificates curl
    
    # Create directory for keyrings
    # sudo install -m 0755 -d /etc/apt/keyrings
    
    # # Download Docker's official GPG key
    # sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
    # sudo chmod a+r /etc/apt/keyrings/docker.asc

    # # Add the repository to Apt sources
    # echo \
    #   "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian \
    #   $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
    #   sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

    # # Update the package database with the Docker packages from the newly added repo
    # sudo apt-get update

    # # Install Docker packages
    # sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

    # Download the Docker convenience script
    curl -fsSL https://get.docker.com -o get-docker.sh

    # Run the Docker installation script
    sudo sh get-docker.sh

    # Check if Docker was installed successfully
    if ! command -v docker &> /dev/null; then
      echo -e "${RED}#${RESET} Docker installation failed. Please check the logs and try again."
      exit 1
    fi
    
    echo -e "${GREEN}#${RESET} Docker installation completed.\\n"
  else
    echo -e "${GREEN}#${RESET} Docker is already installed.\\n"
    
    # Check if Docker service is running
    if ! systemctl is-active --quiet docker; then
      echo -e "${YELLOW}#${RESET} Docker is installed but not running. Attempting to start Docker...\\n"
      sudo systemctl start docker
      if ! systemctl is-active --quiet docker; then
        echo -e "${RED}#${RESET} Failed to start Docker. Please check the Docker service status and try again."
        exit 1
      else
        echo -e "${GREEN}#${RESET} Docker service started successfully.\\n"
      fi
    else
      echo -e "${GREEN}#${RESET} Docker service is already running.\\n"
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

setup_nvidia_container_toolkit() {
  # This function attempts to set up NVIDIA GPU support but is non-blocking
  # Any failures will result in warnings but will NOT stop the installation process
  
  echo -e "${YELLOW}#${RESET} Checking for NVIDIA GPU...\\n"
  
  # Safely detect NVIDIA GPU
  local has_nvidia_gpu=false
  if command -v lspci &> /dev/null; then
    if lspci 2>/dev/null | grep -i nvidia &> /dev/null; then
      has_nvidia_gpu=true
      echo -e "${GREEN}#${RESET} NVIDIA GPU detected.\\n"
    fi
  fi
  
  # Also check for nvidia-smi
  if ! $has_nvidia_gpu && command -v nvidia-smi &> /dev/null; then
    if nvidia-smi &> /dev/null; then
      has_nvidia_gpu=true
      echo -e "${GREEN}#${RESET} NVIDIA GPU detected via nvidia-smi.\\n"
    fi
  fi
  
  if ! $has_nvidia_gpu; then
    echo -e "${YELLOW}#${RESET} No NVIDIA GPU detected. Skipping NVIDIA container toolkit installation.\\n"
    return 0
  fi
  
  # Check if nvidia-container-toolkit is already installed
  if command -v nvidia-ctk &> /dev/null; then
    echo -e "${GREEN}#${RESET} NVIDIA container toolkit is already installed.\\n"
    return 0
  fi
  
  echo -e "${YELLOW}#${RESET} Installing NVIDIA container toolkit...\\n"
  
  # Install dependencies per https://docs.ollama.com/docker - wrapped in error handling
  if ! curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey 2>/dev/null | sudo gpg --batch --yes --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg 2>/dev/null; then
    echo -e "${YELLOW}#${RESET} Warning: Failed to add NVIDIA container toolkit GPG key. Continuing anyway...\\n"
    return 0
  fi
  
  if ! curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list 2>/dev/null \
      | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
      | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list > /dev/null 2>&1; then
    echo -e "${YELLOW}#${RESET} Warning: Failed to add NVIDIA container toolkit repository. Continuing anyway...\\n"
    return 0
  fi
  
  if ! sudo apt-get update 2>/dev/null; then
    echo -e "${YELLOW}#${RESET} Warning: Failed to update package list. Continuing anyway...\\n"
    return 0
  fi
  
  if ! sudo apt-get install -y nvidia-container-toolkit 2>/dev/null; then
    echo -e "${YELLOW}#${RESET} Warning: Failed to install NVIDIA container toolkit. Continuing anyway...\\n"
    return 0
  fi
  
  echo -e "${GREEN}#${RESET} NVIDIA container toolkit installed successfully.\\n"
  
  # Configure Docker to use NVIDIA runtime
  echo -e "${YELLOW}#${RESET} Configuring Docker to use NVIDIA runtime...\\n"
  
  if ! sudo nvidia-ctk runtime configure --runtime=docker 2>/dev/null; then
    echo -e "${YELLOW}#${RESET} nvidia-ctk configure failed, attempting manual configuration...\\n"
    
    # Fallback: Manually configure daemon.json
    local daemon_json="/etc/docker/daemon.json"
    local config_success=false
    
    if [[ -f "$daemon_json" ]]; then
      # Backup existing config (best effort)
      sudo cp "$daemon_json" "${daemon_json}.backup" 2>/dev/null || true
      
      # Check if nvidia runtime already exists
      if ! grep -q '"nvidia"' "$daemon_json" 2>/dev/null; then
        # Add nvidia runtime to existing config using jq if available
        if command -v jq &> /dev/null; then
          if sudo jq '. + {"runtimes": {"nvidia": {"path": "nvidia-container-runtime", "runtimeArgs": []}}}' "$daemon_json" > /tmp/daemon.json.tmp 2>/dev/null; then
            if sudo mv /tmp/daemon.json.tmp "$daemon_json" 2>/dev/null; then
              config_success=true
            fi
          fi
          # Clean up temp file if move failed
          sudo rm -f /tmp/daemon.json.tmp 2>/dev/null || true
        else
          echo -e "${YELLOW}#${RESET} jq not available, skipping manual daemon.json configuration...\\n"
        fi
      else
        config_success=true  # Already configured
      fi
    else
      # Create new daemon.json with nvidia runtime (best effort)
      if echo '{"runtimes":{"nvidia":{"path":"nvidia-container-runtime","runtimeArgs":[]}}}' | sudo tee "$daemon_json" > /dev/null 2>&1; then
        config_success=true
      fi
    fi
    
    if ! $config_success; then
      echo -e "${YELLOW}#${RESET} Manual daemon.json configuration unsuccessful. GPU support may require manual setup.\\n"
    fi
  fi
  
  # Restart Docker service
  echo -e "${YELLOW}#${RESET} Restarting Docker service...\\n"
  if ! sudo systemctl restart docker 2>/dev/null; then
    echo -e "${YELLOW}#${RESET} Warning: Failed to restart Docker service. You may need to restart it manually.\\n"
    return 0
  fi
  
  # Verify NVIDIA runtime is available
  echo -e "${YELLOW}#${RESET} Verifying NVIDIA runtime configuration...\\n"
  sleep 2  # Give Docker a moment to fully restart
  
  if docker info 2>/dev/null | grep -q "nvidia"; then
    echo -e "${GREEN}#${RESET} NVIDIA runtime successfully configured and verified.\\n"
  else
    echo -e "${YELLOW}#${RESET} Warning: NVIDIA runtime not detected in Docker info. GPU acceleration may not work.\\n"
    echo -e "${YELLOW}#${RESET} You may need to manually configure /etc/docker/daemon.json and restart Docker.\\n"
  fi
  
  echo -e "${GREEN}#${RESET} NVIDIA container toolkit configuration completed.\\n"
}

get_install_confirmation(){
  echo -e "${YELLOW}#${RESET} This script will install Nomad and its dependencies on your machine."
  echo -e "${YELLOW}#${RESET} If Nomad is already installed here, re-running this script replaces ${NOMAD_DIR}/compose.yml and the helper scripts with the current versions, keeps the existing credentials, database and storage, and moves the admin to the latest Nomad release when one can be reached (never to an older one). A relocated storage path is kept; any other manual edits to compose.yml, such as changed ports, are lost: re-apply them after the installer finishes. ${NOMAD_DIR}/update_nomad.sh is the usual way to update."
  echo -e "${YELLOW}#${RESET} Back up anything important before proceeding."
  read -p "Are you sure you want to continue? (y/N): " choice
  case "$choice" in
    y|Y )
      echo -e "${GREEN}#${RESET} User chose to continue with the installation."
      ;;
    * )
      echo "User chose not to continue with the installation."
      exit 0
      ;;
  esac
}

accept_terms() {
  printf "\n\n"
  echo "License Agreement & Terms of Use"
  echo "__________________________"
  printf "\n\n"
  echo "Nomad is licensed under the Apache License 2.0. The full license can be found at https://www.apache.org/licenses/LICENSE-2.0 or in the LICENSE file of this repository."
  printf "\n"
  echo "By accepting this agreement, you acknowledge that you have read and understood the terms and conditions of the Apache License 2.0 and agree to be bound by them while using Nomad"
  echo -e "\n\n"
  read -p "I have read and accept License Agreement & Terms of Use (y/N)? " choice
  case "$choice" in
    y|Y )
      accepted_terms='true'
      ;;
    * )
      echo "License Agreement & Terms of Use not accepted. Installation cannot continue."
      exit 1
      ;;
  esac
}

create_nomad_directory(){
  # Ensure the main installation directory exists
  if [[ ! -d "$NOMAD_DIR" ]]; then
    echo -e "${YELLOW}#${RESET} Creating directory for Nomad at $NOMAD_DIR...\\n"
    sudo mkdir -p "$NOMAD_DIR"
    sudo chown "$(whoami):$(whoami)" "$NOMAD_DIR"

    echo -e "${GREEN}#${RESET} Directory created successfully.\\n"
  else
    echo -e "${GREEN}#${RESET} Directory $NOMAD_DIR already exists.\\n"
  fi

  # Also ensure the directory has a /storage/logs/ subdirectory
  sudo mkdir -p "${NOMAD_DIR}/storage/logs"

  # Create a admin.log file in the logs directory
  sudo touch "${NOMAD_DIR}/storage/logs/admin.log"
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
    return 1
  fi

  echo -e "${YELLOW}#${RESET} Migrating the existing Nomad installation to ${NOMAD_DIR}...\\n"
  if [[ -f "${LEGACY_NOMAD_DIR}/compose.yml" ]] && command -v docker &> /dev/null; then
    docker compose -p "$LEGACY_COMPOSE_PROJECT_NAME" -f "${LEGACY_NOMAD_DIR}/compose.yml" down || true
  fi

  mv "$LEGACY_NOMAD_DIR" "$NOMAD_DIR"
  # Existing app containers retain their original bind configuration until they are recreated.
  ln -s "$NOMAD_DIR" "$LEGACY_NOMAD_DIR"
  migrate_legacy_runtime_files
  LEGACY_MIGRATION_PERFORMED='true'
  echo -e "${GREEN}#${RESET} Existing installation data moved to ${NOMAD_DIR}.\\n"
}

migrate_legacy_runtime_files() {
  local file
  for file in "${NOMAD_DIR}/compose.yml" "${NOMAD_DIR}/sidecar-updater/update-watcher.sh"; do
    if [[ ! -f "$file" ]]; then
      continue
    fi
    sed -i \
      -e 's|project-nomad_default|nomad_default|g' \
      -e 's|project-nomad|nomad|g' \
      -e 's|ghcr.io/crosstalk-solutions/nomad|ghcr.io/hermes-os/nomad|g' \
      "$file"
  done
}

migrate_legacy_container_networks() {
  if [[ "$LEGACY_MIGRATION_PERFORMED" != 'true' ]]; then
    return 0
  fi

  local container
  local container_networks
  local target_network
  local migration_failed='false'
  while read -r container; do
    case "$container" in
      nomad_admin|nomad_dozzle|nomad_mysql|nomad_redis|nomad_updater) continue ;;
    esac
    # A custom app goes to its own network, as the admin puts it (#102), so it cannot reach the
    # admin API, MySQL, Redis or the curated apps by container name. The admin has started by now
    # and may create the network at the same moment, so a failed create is checked below.
    target_network=nomad_default
    if [[ "$container" == nomad_custom_* ]]; then
      target_network=nomad_custom_apps
      docker network inspect nomad_custom_apps &>/dev/null ||
        docker network create --driver bridge --label io.nomad.managed=true nomad_custom_apps >/dev/null 2>&1 || true
    fi
    docker network connect "$target_network" "$container" 2>/dev/null || true
    if ! container_networks=$(docker inspect --format '{{range $network, $_ := .NetworkSettings.Networks}}{{println $network}}{{end}}' "$container") ||
      ! grep -Fxq "$target_network" <<< "$container_networks"; then
      echo "Failed to connect ${container} to ${target_network}. It remains on the legacy network; resolve the Docker network error and rerun the installer." >&2
      migration_failed='true'
      continue
    fi
    if grep -Fxq project-nomad_default <<< "$container_networks" &&
      ! docker network disconnect project-nomad_default "$container" 2>/dev/null; then
      echo "Failed to disconnect ${container} from the legacy network. Resolve the Docker network error and rerun the installer." >&2
      migration_failed='true'
    fi
  done < <(docker ps -a --filter "name=^nomad_" --format "{{.Names}}")

  if [[ "$migration_failed" == 'true' ]]; then
    return 1
  fi

  if docker network inspect project-nomad_default &>/dev/null &&
    ! docker network rm project-nomad_default 2>/dev/null; then
    echo "Failed to remove the legacy network. Resolve its remaining Docker endpoints and rerun the installer." >&2
    return 1
  fi
}

create_disk_info_file() {
  # Disk info file MUST be created before the admin container starts.
  # Otherwise, Docker will assume we meant to mount a directory and will create an empty directory at the mount point
  echo '{}' > /tmp/nomad-disk-info.json
}

download_management_compose_file() {
  local compose_file_path="${NOMAD_DIR}/compose.yml"
  local compose_temp_path
  local existing_url=''
  local existing_app_key=''
  local existing_db_password=''
  local existing_db_root_password=''
  local existing_mysql_password=''
  local existing_redis_password=''
  local existing_allowed_hosts=''
  local existing_storage_path=''

  if [[ -f "$compose_file_path" ]]; then
    existing_url=$(sed -n 's/^[[:space:]]*- URL=//p' "$compose_file_path" | head -n1)
    existing_app_key=$(sed -n 's/^[[:space:]]*- APP_KEY=//p' "$compose_file_path" | head -n1)
    existing_db_password=$(sed -n 's/^[[:space:]]*- DB_PASSWORD=//p' "$compose_file_path" | head -n1)
    existing_db_root_password=$(sed -n 's/^[[:space:]]*- MYSQL_ROOT_PASSWORD=//p' "$compose_file_path" | head -n1)
    existing_mysql_password=$(sed -n 's/^[[:space:]]*- MYSQL_PASSWORD=//p' "$compose_file_path" | head -n1)
    existing_redis_password=$(sed -n 's/^[[:space:]]*- REDIS_PASSWORD=//p' "$compose_file_path" | head -n1)
    existing_allowed_hosts=$(sed -n 's/^[[:space:]]*- NOMAD_ALLOWED_HOSTS=//p' "$compose_file_path" | head -n1)
    existing_storage_path=$(sed -n 's|^[[:space:]]*-[[:space:]]*\([^:]*\):/app/storage\([[:space:]].*\)\{0,1\}$|\1|p' "$compose_file_path" | head -n1)
  fi

  [[ "$existing_url" == 'replaceme' ]] && existing_url=''
  [[ "$existing_app_key" == 'replaceme' ]] && existing_app_key=''
  [[ "$existing_db_password" == 'replaceme' ]] && existing_db_password=''
  [[ "$existing_db_root_password" == 'replaceme' ]] && existing_db_root_password=''
  [[ "$existing_mysql_password" == 'replaceme' ]] && existing_mysql_password=''
  [[ "$existing_redis_password" == 'replaceme' ]] && existing_redis_password=''
  # The extra host names the admin answers to (see the comment above NOMAD_ALLOWED_HOSTS in the
  # template) are carried over, without a trailing comment or spaces, so a re-run does not shut
  # out a reverse proxy's or a MagicDNS name. Only host-name characters, and those of the URL and
  # quoted forms the admin also reads, may reach sed below; none of them is special to it.
  existing_allowed_hosts="${existing_allowed_hosts%%[[:space:]]#*}"
  existing_allowed_hosts="${existing_allowed_hosts%"${existing_allowed_hosts##*[![:space:]]}"}"
  local host_names="^[][A-Za-z0-9._:,/*\"' -]*\$"
  if [[ ! "$existing_allowed_hosts" =~ $host_names ]]; then
    echo -e "${YELLOW}#${RESET} Could not carry over NOMAD_ALLOWED_HOSTS from ${compose_file_path}: it holds characters a host name cannot have. The new compose file leaves it empty; list your extra host names there again.\\n"
    existing_allowed_hosts=''
  fi

  if ! compose_temp_path=$(mktemp "${compose_file_path}.tmp.XXXXXX"); then
    echo -e "${RED}#${RESET} Failed to create a temporary docker compose file."
    exit 1
  fi
  local source_file="${1:-}"

  echo -e "${YELLOW}#${RESET} Downloading docker-compose file for management...\\n"
  if [[ -n "$source_file" ]]; then
    # Redirection rather than cp so the file keeps the umask-derived mode that
    # the curl path below produces; cp would copy the temp file's 0600 instead.
    if ! cat "$source_file" > "$compose_temp_path"; then
      rm -f "$compose_temp_path"
      echo -e "${RED}#${RESET} Failed to copy the preflighted docker compose file."
      exit 1
    fi
  elif ! curl -fsSL "$MANAGEMENT_COMPOSE_FILE_URL" -o "$compose_temp_path"; then
    rm -f "$compose_temp_path"
    echo -e "${RED}#${RESET} Failed to download the docker compose file. Please check the URL and try again."
    exit 1
  fi

  local app_key="${existing_app_key:-$(generateRandomPass)}"
  local db_root_password="${existing_db_root_password:-$(generateRandomPass)}"
  local db_user_password="${existing_db_password:-${existing_mysql_password:-$(generateRandomPass)}}"
  # Redis keeps no password in its data, so a new one would work too; reusing it leaves the admin
  # and redis services unchanged on a re-run. An admin image that does not read REDIS_PASSWORD
  # would meet a Redis that wants one with NOAUTH and restart forever, so with such an image, or
  # when the check fails, both services get an empty value: Redis then runs without a password,
  # and update_nomad.sh or a later run of this installer fills one in once the admin image reads it.
  local redis_password=''
  local admin_image="${ADMIN_IMAGE_REPO}:${admin_image_tag:-latest}"
  local probe_status=0
  image_reads_redis_password "$admin_image" || probe_status=$?
  case "$probe_status" in
    0)
      # Redis reads the password from a double-quoted config line, where a backslash or a quote is
      # not taken as written, and sed below treats & and \ in it as its own. Generated passwords
      # are letters and digits, so a kept one with anything else is replaced by a new one.
      if [[ -n "$existing_redis_password" && ! "$existing_redis_password" =~ ^[A-Za-z0-9]+$ ]]; then
        echo -e "${YELLOW}#${RESET} The Redis password in ${compose_file_path} holds characters other than letters and digits, which Redis or this installer may not keep as written, so Redis gets a new generated one.\\n"
        existing_redis_password=''
      fi
      redis_password="${existing_redis_password:-$(generateRandomPass)}"
      ;;
    1) echo -e "${YELLOW}#${RESET} ${admin_image} does not read REDIS_PASSWORD, so Redis runs without a password for now. Run sudo bash ${NOMAD_DIR}/update_nomad.sh once a newer Nomad release is out to give it one.\\n" ;;
    *) echo -e "${YELLOW}#${RESET} Could not check whether ${admin_image} reads REDIS_PASSWORD, so Redis runs without a password for now. Run sudo bash ${NOMAD_DIR}/update_nomad.sh later to give it one.\\n" ;;
  esac
  local application_url="${existing_url:-http://${local_ip_address}:8080}"

  # MySQL reads MYSQL_ROOT_PASSWORD and MYSQL_PASSWORD only when it initializes an empty data
  # directory. When compose.yml carried credentials, they were reused above and the data in
  # ${NOMAD_DIR}/mysql belongs to them, so it stays: that directory holds every setting,
  # installed-resource record and chat of an existing installation. Only when there are no
  # credentials to reuse (a first attempt that failed before compose.yml was written) would the
  # freshly generated passwords not match the data; then the directory is moved aside under a
  # timestamped name, never deleted, so MySQL initializes a fresh database that the new
  # passwords open.
  if [[ -d "${NOMAD_DIR}/mysql" && ( -z "$existing_db_root_password" || -z "${existing_db_password:-$existing_mysql_password}" ) ]]; then
    local orphaned_mysql_dir
    orphaned_mysql_dir="${NOMAD_DIR}/mysql.orphaned.$(date +%Y%m%d%H%M%S)"
    echo -e "${YELLOW}#${RESET} Found a MySQL data directory at ${NOMAD_DIR}/mysql but no database credentials to reuse in ${compose_file_path}."
    echo -e "${YELLOW}#${RESET} Moving it to ${orphaned_mysql_dir} so the new credentials can initialize a fresh database. Delete that directory once you are sure it holds nothing you need.\\n"
    if ! sudo mv "${NOMAD_DIR}/mysql" "$orphaned_mysql_dir"; then
      rm -f "$compose_temp_path"
      echo -e "${RED}#${RESET} Failed to move the existing MySQL data directory aside."
      exit 1
    fi
  fi

  # Inject dynamic env values into the compose file. The admin image tag was resolved by
  # resolve_admin_image_tag (a validated release tag, the installed one, or `latest`). The
  # expressions carry the credentials, so they go to sed in a file only root can read, written
  # by the printf builtin: on sed's command line they would show in the process list.
  echo -e "${YELLOW}#${RESET} Configuring docker-compose file env variables...\\n"
  local fill_script
  if ! fill_script=$(mktemp "${compose_file_path}.sed.XXXXXX"); then
    rm -f "$compose_temp_path"
    echo -e "${RED}#${RESET} Failed to configure the docker compose file."
    exit 1
  fi
  if ! printf '%s\n' \
    "s|URL=replaceme|URL=${application_url}|g" \
    "s|APP_KEY=replaceme|APP_KEY=${app_key}|g" \
    "s|DB_PASSWORD=replaceme|DB_PASSWORD=${db_user_password}|g" \
    "s|MYSQL_ROOT_PASSWORD=replaceme|MYSQL_ROOT_PASSWORD=${db_root_password}|g" \
    "s|MYSQL_PASSWORD=replaceme|MYSQL_PASSWORD=${db_user_password}|g" \
    "s|^\([[:space:]]*- REDIS_PASSWORD=\)$|\1${redis_password}|" \
    "s|^\([[:space:]]*- NOMAD_ALLOWED_HOSTS=\)$|\1${existing_allowed_hosts}|" \
    "s|^\([[:space:]]*image: ghcr\.io/hermes-os/nomad\):.*|\1:${admin_image_tag:-latest}|" \
    > "$fill_script" || ! sed -i -f "$fill_script" "$compose_temp_path"; then
    rm -f "$fill_script" "$compose_temp_path"
    echo -e "${RED}#${RESET} Failed to configure the docker compose file."
    exit 1
  fi
  rm -f "$fill_script"

  # A relocated storage folder (the host side of the admin's /app/storage volume) is carried
  # over into the three places the template names it. Without this, a re-run would point the
  # admin at the empty default folder and the library would look lost.
  if [[ -n "$existing_storage_path" && "$existing_storage_path" != '/opt/nomad/storage' ]]; then
    local sed_unsafe='[|&\\]'
    if [[ "$existing_storage_path" == /* && ! "$existing_storage_path" =~ $sed_unsafe ]]; then
      if ! sed -i \
        -e "s|^\([[:space:]]*- \)/opt/nomad/storage:/app/storage|\1${existing_storage_path}:/app/storage|" \
        -e "s|^\([[:space:]]*- NOMAD_STORAGE_PATH=\)/opt/nomad/storage[[:space:]]*$|\1${existing_storage_path}|" \
        -e "s|^\([[:space:]]*- \)/opt/nomad/storage:/storage|\1${existing_storage_path}:/storage|" \
        "$compose_temp_path"; then
        rm -f "$compose_temp_path"
        echo -e "${RED}#${RESET} Failed to carry the storage path over into the docker compose file."
        exit 1
      fi
      echo -e "${GREEN}#${RESET} Kept the relocated storage path ${existing_storage_path}.\\n"
    else
      echo -e "${YELLOW}#${RESET} Could not carry over the storage path '${existing_storage_path}' from ${compose_file_path}; the new compose file uses /opt/nomad/storage. Set your storage path again as described in that file.\\n"
    fi
  fi

  if grep -Eq '^[[:space:]]*-[[:space:]]*(URL|APP_KEY|DB_PASSWORD|MYSQL_ROOT_PASSWORD|MYSQL_PASSWORD|REDIS_PASSWORD)=replaceme$' "$compose_temp_path"; then
    rm -f "$compose_temp_path"
    echo -e "${RED}#${RESET} The downloaded docker compose file contains unresolved credentials."
    exit 1
  fi

  if ! mv "$compose_temp_path" "$compose_file_path"; then
    rm -f "$compose_temp_path"
    echo -e "${RED}#${RESET} Failed to replace the docker compose file."
    exit 1
  fi

  echo -e "${GREEN}#${RESET} Docker compose file configured successfully.\\n"
}

# Asks admin image $1 whether it reads REDIS_PASSWORD, with grep's status: 0 when it does, 1 when
# it does not, anything else when the check itself failed (Docker, or no env schema in the image).
# Admin images published before the Redis password do not read it, and `latest` or a kept
# installed tag can still be one. The image's env schema, /app/start/env.js, names every setting
# the admin reads. resolve_admin_image_tag has put the image on disk, and the check needs no network.
image_reads_redis_password() {
  sudo docker run --rm --network none --entrypoint grep "$1" -q REDIS_PASSWORD /app/start/env.js > /dev/null 2>&1
}

# Picks the admin image tag that compose.yml will name. A re-run starts from the release tag
# the existing compose.yml names when that image is on disk or can be pulled (a host pinned by
# the in-app updater or update_nomad.sh, also one restored onto new hardware or whose images
# were pruned), so a failed release lookup or pull never swaps a pinned release for whatever
# `latest` image is on disk, and an early-access prerelease is never swapped for an older
# release; pin_newer_release moves it forward when it can. Any other tag starts from `latest`
# like a first install, including an upstream tag that the legacy migration carried over onto
# this image name and that was never published here. When the tag stays `latest`, that image
# is refreshed, as the template's former `pull_policy: always` did on every start.
resolve_admin_image_tag() {
  local installed
  installed=$(sed -n 's|^[[:space:]]*image: ghcr\.io/hermes-os/nomad:||p' "${NOMAD_DIR}/compose.yml" 2>/dev/null | head -n1)
  admin_image_tag='latest'
  if [[ "$installed" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
    if sudo docker image inspect "${ADMIN_IMAGE_REPO}:${installed}" > /dev/null 2>&1; then
      admin_image_tag="$installed"
    else
      echo -e "${YELLOW}#${RESET} ${ADMIN_IMAGE_REPO}:${installed} is not on this host; pulling it...\\n"
      if sudo docker pull "${ADMIN_IMAGE_REPO}:${installed}"; then
        admin_image_tag="$installed"
      else
        echo -e "${YELLOW}#${RESET} ${ADMIN_IMAGE_REPO}:${installed} is not on this host and could not be pulled (for example, a tag kept from an upstream installation); starting from :latest like a first install.\\n"
      fi
    fi
  fi
  if pin_newer_release || [[ "$admin_image_tag" != 'latest' ]]; then
    return 0
  fi
  echo -e "${YELLOW}#${RESET} Refreshing ${ADMIN_IMAGE_REPO}:latest...\\n"
  if ! sudo docker pull "${ADMIN_IMAGE_REPO}:latest"; then
    echo -e "${YELLOW}#${RESET} Could not refresh ${ADMIN_IMAGE_REPO}:latest; the image already on disk, if any, is used.\\n"
  fi
}

# Moves admin_image_tag to the newest published release, so compose.yml names a fixed version:
# `docker compose up` then never pulls a newer image on its own, and it works offline once that
# image is on disk. GitHub redirects /releases/latest to /releases/tag/vX.Y.Z, or to /releases
# while nothing is published; the tag is read from that URL, must look like a release tag before
# it can reach sed, must be newer than admin_image_tag (release_is_newer), and its image is
# pulled here so a release without a published image cannot break the start. Fails, leaving
# admin_image_tag as it was, otherwise.
pin_newer_release() {
  local release_url tag
  if ! release_url=$(curl -fsSLI --connect-timeout 10 --max-time 30 -o /dev/null -w '%{url_effective}' "$RELEASES_LATEST_URL" 2>/dev/null); then
    echo -e "${YELLOW}#${RESET} Could not resolve the latest Nomad release; the admin image keeps the '${admin_image_tag}' tag.\\n"
    return 1
  fi
  if [[ "$release_url" != */releases/tag/* ]]; then
    echo -e "${YELLOW}#${RESET} No published Nomad release found; the admin image keeps the '${admin_image_tag}' tag.\\n"
    return 1
  fi
  tag="${release_url##*/}"
  if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo -e "${YELLOW}#${RESET} Unexpected release tag '${tag}'; the admin image keeps the '${admin_image_tag}' tag.\\n"
    return 1
  fi
  if ! release_is_newer "$admin_image_tag" "$tag"; then
    echo -e "${GREEN}#${RESET} The admin image is already at ${admin_image_tag}, not older than release ${tag}; keeping it.\\n"
    return 1
  fi
  echo -e "${YELLOW}#${RESET} Pulling ${ADMIN_IMAGE_REPO}:${tag}...\\n"
  if ! sudo docker pull "${ADMIN_IMAGE_REPO}:${tag}"; then
    echo -e "${YELLOW}#${RESET} No ${ADMIN_IMAGE_REPO}:${tag} image could be pulled; the admin image keeps the '${admin_image_tag}' tag.\\n"
    return 1
  fi
  admin_image_tag="$tag"
  echo -e "${GREEN}#${RESET} The admin image is pinned to release ${tag}.\\n"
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

download_sidecar_file() {
  local url="$1"
  local destination="$2"
  local description="$3"

  echo -e "${YELLOW}#${RESET} Downloading ${description}...\\n"
  if ! curl -fsSL --retry 5 --retry-delay 3 "$url" -o "$destination"; then
    echo -e "${RED}#${RESET} Failed to download the ${description}. Please check the URL and try again."
    exit 1
  fi
  echo -e "${GREEN}#${RESET} Downloaded ${description} to ${destination}.\\n"
}

download_sidecar_files() {
  # The updater and disk-collector sidecars are built on the host from these files
  # (see the build: entries in the compose file), so the updater can target this
  # repository's image and install directory.
  local dir
  for dir in sidecar-updater sidecar-disk-collector; do
    if [[ ! -d "${NOMAD_DIR}/${dir}" ]]; then
      sudo mkdir -p "${NOMAD_DIR}/${dir}"
      sudo chown "$(whoami):$(whoami)" "${NOMAD_DIR}/${dir}"
    fi
  done

  download_sidecar_file "$SIDECAR_UPDATER_DOCKERFILE_URL" "${NOMAD_DIR}/sidecar-updater/Dockerfile" "sidecar updater Dockerfile"
  download_sidecar_file "$SIDECAR_UPDATER_SCRIPT_URL" "${NOMAD_DIR}/sidecar-updater/update-watcher.sh" "sidecar updater script"
  chmod +x "${NOMAD_DIR}/sidecar-updater/update-watcher.sh"
  download_sidecar_file "$SIDECAR_DISK_COLLECTOR_DOCKERFILE_URL" "${NOMAD_DIR}/sidecar-disk-collector/Dockerfile" "disk collector Dockerfile"
  download_sidecar_file "$SIDECAR_DISK_COLLECTOR_SCRIPT_URL" "${NOMAD_DIR}/sidecar-disk-collector/collect-disk-info.sh" "disk collector script"
  chmod +x "${NOMAD_DIR}/sidecar-disk-collector/collect-disk-info.sh"
}

download_helper_scripts() {
  local start_script_path="${NOMAD_DIR}/start_nomad.sh"
  local stop_script_path="${NOMAD_DIR}/stop_nomad.sh"
  local update_script_path="${NOMAD_DIR}/update_nomad.sh"

  echo -e "${YELLOW}#${RESET} Downloading helper scripts...\\n"
  if ! curl -fsSL --retry 5 --retry-delay 3 "$START_SCRIPT_URL" -o "$start_script_path"; then
    echo -e "${RED}#${RESET} Failed to download the start script. Please check the URL and try again."
    exit 1
  fi
  chmod +x "$start_script_path"

  if ! curl -fsSL --retry 5 --retry-delay 3 "$STOP_SCRIPT_URL" -o "$stop_script_path"; then
    echo -e "${RED}#${RESET} Failed to download the stop script. Please check the URL and try again."
    exit 1
  fi
  chmod +x "$stop_script_path"

  if ! curl -fsSL --retry 5 --retry-delay 3 "$UPDATE_SCRIPT_URL" -o "$update_script_path"; then
    echo -e "${RED}#${RESET} Failed to download the update script. Please check the URL and try again."
    exit 1
  fi
  chmod +x "$update_script_path"

  echo -e "${GREEN}#${RESET} Helper scripts downloaded successfully to $start_script_path, $stop_script_path, and $update_script_path.\\n"
}

# --build rebuilds the updater and disk-collector images from the sidecar files downloaded above.
# Without it `up -d` builds a `build:` service only when its image is missing, so a re-run would
# keep running the scripts baked into the old images.
start_management_containers() {
  echo -e "${YELLOW}#${RESET} Starting management containers using docker compose...\\n"
  if ! sudo docker compose -p "$COMPOSE_PROJECT_NAME" -f "${NOMAD_DIR}/compose.yml" up -d --build; then
    echo -e "${RED}#${RESET} Failed to start management containers. Please check the logs and try again."
    exit 1
  fi
  echo -e "${GREEN}#${RESET} Management containers started successfully.\\n"
}

get_local_ip() {
  local_ip_address=$(hostname -I | awk '{print $1}')
  if [[ -z "$local_ip_address" ]]; then
    echo -e "${RED}#${RESET} Unable to determine local IP address. Please check your network configuration."
    exit 1
  fi
}

# Prints "<port> <protocol>" for every host port published by the compose file.
# Ranges such as "6333-6334:6333-6334" are expanded so each host port is checked.
get_published_management_ports() {
  local compose_file="$1"

  awk '
    /^[[:space:]]+ports:[[:space:]]*$/ { in_ports = 1; next }
    in_ports && /^[[:space:]]+-[[:space:]]*/ {
      value = $0
      sub(/^[[:space:]]+-[[:space:]]*"?/, "", value)
      sub(/"?[[:space:]]*(#.*)?$/, "", value)

      protocol = "tcp"
      if (value ~ /\//) {
        protocol = value
        sub(/^.*\//, "", protocol)
        sub(/\/.*$/, "", value)
      }

      count = split(value, parts, ":")
      if (count < 2) next
      host_ports = parts[count - 1]

      if (host_ports ~ /^[0-9]+-[0-9]+$/) {
        split(host_ports, bounds, "-")
        for (port = bounds[1]; port <= bounds[2]; port++) print port, protocol
      } else if (host_ports ~ /^[0-9]+$/) {
        print host_ports, protocol
      }
      next
    }
    in_ports && /^[[:space:]]+[[:alnum:]_-]+:/ { in_ports = 0 }
  ' "$compose_file" | sort -u -k1,1n -k2,2
}

get_propagation_mount_paths() {
  local compose_file="$1"

  awk '
    /:[^#]*:(ro,)?r?(shared|slave)(,|[[:space:]#]|$)/ {
      value = $0
      sub(/^[[:space:]]+-[[:space:]]*"?/, "", value)
      sub(/"?[[:space:]]*(#.*)?$/, "", value)
      sub(/:[^:]*:(ro,)?r?(shared|slave).*/, "", value)
      # Only host paths have mount propagation; a named volume is not inspectable.
      if (value ~ /^[\/.~]/) print value
    }
  ' "$compose_file" | sort -u
}

mount_propagation_for_path() {
  findmnt -no PROPAGATION --target "$1" 2>/dev/null
}

is_port_in_use() {
  local port="$1"
  local protocol="${2:-tcp}"
  local family='-t'

  [[ "$protocol" == "udp" ]] && family='-u'
  ss -H -ln "$family" "sport = :${port}" 2>/dev/null | grep -q .
}

run_host_preflight() {
  local compose_file="$1"
  local mount_path propagation port protocol
  local failed=false
  local port_conflict=false

  while IFS= read -r mount_path; do
    [[ -z "$mount_path" ]] && continue
    if ! propagation=$(mount_propagation_for_path "$mount_path"); then
      echo -e "${RED}#${RESET} Unable to inspect mount propagation for ${mount_path}. Ensure findmnt is installed and the path exists."
      failed=true
    elif [[ "$propagation" != shared* && "$propagation" != slave* ]]; then
      echo -e "${RED}#${RESET} Mount ${mount_path} uses '${propagation}' propagation; mount propagation must be shared or slave for the management containers."
      echo -e "${RED}#${RESET} Configure the host mount as shared, then rerun the installer."
      failed=true
    fi
  done < <(get_propagation_mount_paths "$compose_file")

  if ! command -v ss &> /dev/null; then
    echo -e "${RED}#${RESET} Unable to inspect management ports because the 'ss' command is unavailable. Install iproute2 and rerun the installer."
    failed=true
  else
    while read -r port protocol; do
      [[ -z "$port" ]] && continue
      if is_port_in_use "$port" "$protocol"; then
        echo -e "${RED}#${RESET} Port ${port}/${protocol} is already in use. Stop the listening service or free the port, then rerun the installer."
        port_conflict=true
        failed=true
      fi
    done < <(get_published_management_ports "$compose_file")

    if [[ "$port_conflict" == true ]]; then
      # A pre-fork installation keeps its helper scripts in the legacy directory until the
      # installer has moved it, which it can only do once that stack is stopped.
      if [[ ! -e "$NOMAD_DIR" && -e "$LEGACY_NOMAD_DIR" ]]; then
        echo -e "${RED}#${RESET} If Nomad is already installed on this host, these ports are expected to be in use. Rerunning the installer is not an update path for a running installation: stop it with ${LEGACY_NOMAD_DIR}/stop_nomad.sh, then re-run the installer to move it to ${NOMAD_DIR}."
      else
        echo -e "${RED}#${RESET} If Nomad is already installed on this host, these ports are expected to be in use. Rerunning the installer is not an update path: run ${NOMAD_DIR}/update_nomad.sh to update, or stop Nomad with ${NOMAD_DIR}/stop_nomad.sh before re-running the installer to refresh its configuration; a re-run keeps the database and the credentials of the existing compose.yml."
      fi
    fi
  fi

  if [[ "$failed" == true ]]; then
    echo -e "${RED}#${RESET} Nomad host preflight failed before installation resources were created."
    exit 1
  fi

  echo -e "${GREEN}#${RESET} Host mount propagation and management port checks passed.\\n"
}

cleanup_preflight_compose_file() {
  if [[ -n "$preflight_compose_file" ]]; then
    rm -f "$preflight_compose_file"
  fi
}

verify_gpu_setup() {
  # This function only displays GPU setup status and is completely non-blocking
  # It never exits or returns error codes - purely informational
  
  echo -e "\\n${YELLOW}#${RESET} GPU Setup Verification\\n"
  echo -e "${YELLOW}===========================================${RESET}\\n"
  
  # Check if NVIDIA GPU is present
  if command -v nvidia-smi &> /dev/null; then
    echo -e "${GREEN}✓${RESET} NVIDIA GPU detected:"
    nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null | while read -r line; do
      echo -e "  ${WHITE_R}$line${RESET}"
    done
    echo ""
  else
    echo -e "${YELLOW}○${RESET} No NVIDIA GPU detected (nvidia-smi not available)\\n"
  fi
  
  # Check if NVIDIA Container Toolkit is installed
  if command -v nvidia-ctk &> /dev/null; then
    echo -e "${GREEN}✓${RESET} NVIDIA Container Toolkit installed: $(nvidia-ctk --version 2>/dev/null | head -n1)\\n"
  else
    echo -e "${YELLOW}○${RESET} NVIDIA Container Toolkit not installed\\n"
  fi
  
  # Check if Docker has NVIDIA runtime
  if docker info 2>/dev/null | grep -q "nvidia"; then
    echo -e "${GREEN}✓${RESET} Docker NVIDIA runtime configured\\n"
  else
    echo -e "${YELLOW}○${RESET} Docker NVIDIA runtime not detected\\n"
  fi
  
  # Check for AMD GPU — restrict to display controller classes to avoid false positives
  # from AMD CPU host bridges, PCI bridges, and chipset devices.
  local has_amd_gpu='false'
  local amd_gfx_version=''
  if command -v lspci &> /dev/null; then
    if lspci 2>/dev/null | grep -iE "VGA|3D controller|Display" | grep -iE "amd|radeon" &> /dev/null; then
      has_amd_gpu='true'
      echo -e "${GREEN}✓${RESET} AMD GPU detected — ROCm acceleration will be configured automatically when AI Assistant is installed.\\n"

      # Map AMD codename → gfx version so the admin can pick the right HSA_OVERRIDE_GFX_VERSION.
      # gfx1030/1100/1101/1102 are on AMD's official ROCm allowlist and need NO override —
      # forcing one (e.g. 11.0.0) breaks GPU discovery on these. Other variants do need it.
      local amd_devices
      amd_devices=$(lspci -vmm 2>/dev/null | awk -F'\t' '/^Class:.*(VGA|3D|Display)/{c=1} c && /^Device:/{print $2; c=0}')
      if echo "${amd_devices}" | grep -iq 'Navi 21'; then
        amd_gfx_version='gfx1030'
      elif echo "${amd_devices}" | grep -iq 'Navi 22'; then
        amd_gfx_version='gfx1031'
      elif echo "${amd_devices}" | grep -iq 'Navi 23'; then
        amd_gfx_version='gfx1032'
      elif echo "${amd_devices}" | grep -iq 'Navi 24'; then
        amd_gfx_version='gfx1034'
      elif echo "${amd_devices}" | grep -iq 'Rembrandt'; then
        amd_gfx_version='gfx1035'
      elif echo "${amd_devices}" | grep -iEq 'Phoenix[0-9]?|Hawk ?Point ?[0-9]?|Radeon (780M|760M)'; then
        # Phoenix (Ryzen 7040) / Hawk Point (Ryzen 8040) — 780M & 760M are both gfx1103.
        # lspci device strings vary (Phoenix1/Phoenix2/Phoenix3, "Hawk Point", "HawkPoint1", or the bare
        # "Radeon 780M Graphics" marketing name), so match all of them or the marker goes
        # missing and the 780M silently drops to CPU. Kept before the Strix branches so a
        # "Radeon 780M" string can't be miscaught. See gfx1103 regression.
        amd_gfx_version='gfx1103'
      elif echo "${amd_devices}" | grep -iEq 'Strix Halo'; then
        amd_gfx_version='gfx1151'
      elif echo "${amd_devices}" | grep -iEq 'Strix( Point)?'; then
        amd_gfx_version='gfx1150'
      elif echo "${amd_devices}" | grep -iq 'Navi 31'; then
        amd_gfx_version='gfx1100'
      elif echo "${amd_devices}" | grep -iq 'Navi 32'; then
        amd_gfx_version='gfx1101'
      elif echo "${amd_devices}" | grep -iq 'Navi 33'; then
        amd_gfx_version='gfx1102'
      fi
    fi
  fi

  # Write detected GPU type to a marker file the admin container can read. The admin
  # container lacks lspci and AMD GPUs don't register a Docker runtime, so this is the
  # only reliable way for the admin to know an AMD GPU is present at install time.
  local gpu_marker_path="${NOMAD_DIR}/storage/.nomad-gpu-type"
  if command -v nvidia-smi &> /dev/null; then
    echo 'nvidia' | sudo tee "${gpu_marker_path}" > /dev/null 2>&1 || true
  elif [[ "${has_amd_gpu}" == 'true' ]]; then
    echo 'amd' | sudo tee "${gpu_marker_path}" > /dev/null 2>&1 || true
  else
    sudo rm -f "${gpu_marker_path}" 2>/dev/null || true
  fi

  # Companion marker used by the admin to pick the right HSA_OVERRIDE_GFX_VERSION for
  # the detected card. Absence of this file means "unknown gfx" — the admin falls back
  # to its built-in default. Always rewrite (or remove) on install to keep state fresh.
  local amd_gfx_marker_path="${NOMAD_DIR}/storage/.nomad-amd-gfx"
  if [[ -n "${amd_gfx_version}" ]]; then
    echo "${amd_gfx_version}" | sudo tee "${amd_gfx_marker_path}" > /dev/null 2>&1 || true
  else
    sudo rm -f "${amd_gfx_marker_path}" 2>/dev/null || true
  fi

  echo -e "${YELLOW}===========================================${RESET}\\n"

  # Summary
  if command -v nvidia-smi &> /dev/null && docker info 2>/dev/null | grep -q "nvidia"; then
    echo -e "${GREEN}#${RESET} GPU acceleration is properly configured! The AI Assistant will use your GPU.\\n"
  elif [[ "${has_amd_gpu}" == 'true' ]]; then
    echo -e "${GREEN}#${RESET} GPU acceleration will be enabled (AMD/ROCm) when AI Assistant is installed from the dashboard.\\n"
  else
    echo -e "${YELLOW}#${RESET} GPU acceleration not detected. The AI Assistant will run in CPU-only mode.\\n"
    if command -v nvidia-smi &> /dev/null && ! docker info 2>/dev/null | grep -q "nvidia"; then
      echo -e "${YELLOW}#${RESET} Tip: Your GPU is detected but Docker runtime is not configured.\\n"
      echo -e "${YELLOW}#${RESET} Try restarting Docker: ${WHITE_R}sudo systemctl restart docker${RESET}\\n"
    fi
  fi
}

success_message() {
  echo -e "${GREEN}#${RESET} Nomad installation completed successfully!\\n"
  echo -e "${GREEN}#${RESET} Installation files are located at /opt/nomad\\n\n"
  echo -e "${GREEN}#${RESET} Nomad should automatically start whenever your device reboots. However, if you need to start it manually, you can always do so by running: ${WHITE_R}${NOMAD_DIR}/start_nomad.sh${RESET}\\n"
  echo -e "${GREEN}#${RESET} You can now access the management interface at http://localhost:8080 or http://${local_ip_address}:8080\\n"
  echo -e "${GREEN}#${RESET} Thank you for supporting Nomad!\\n"
}

###################################################################################################################################################################################################
#                                                                                                                                                                                                 #
#                                                                                           Main Script                                                                                           #
#                                                                                                                                                                                                 #
###################################################################################################################################################################################################

main() {
  # Pre-flight checks
  check_is_debian_based
  check_is_x86_64
  check_is_bash
  check_has_sudo
  ensure_dependencies_installed
  check_is_debug_mode

  # Main install
  banner
  get_install_confirmation
  accept_terms
  ensure_docker_installed
  check_docker_compose
  setup_nvidia_container_toolkit
  get_local_ip

  preflight_compose_file=$(mktemp)
  trap cleanup_preflight_compose_file EXIT
  if ! curl -fsSL "$MANAGEMENT_COMPOSE_FILE_URL" -o "$preflight_compose_file"; then
    echo -e "${RED}#${RESET} Failed to download the management compose file for host preflight checks."
    exit 1
  fi
  run_host_preflight "$preflight_compose_file"

  migrate_legacy_installation || exit 1
  create_nomad_directory
  download_sidecar_files
  download_helper_scripts
  resolve_admin_image_tag
  download_management_compose_file "$preflight_compose_file"
  start_management_containers
  migrate_legacy_container_networks || exit 1
  verify_gpu_setup
  success_message
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi

# free_space_check() {
#   if [[ "$(df -B1 / | awk 'NR==2{print $4}')" -le '5368709120' ]]; then
#     header_red
#     echo -e "${YELLOW}#${RESET} You only have $(df -B1 / | awk 'NR==2{print $4}' | awk '{ split( "B KB MB GB TB PB EB ZB YB" , v ); s=1; while( $1>1024 && s<9 ){ $1/=1024; s++ } printf "%.1f %s", $1, v[s] }') of disk space available on \"/\"... \\n"
#     while true; do
#       read -rp $'\033[39m#\033[0m Do you want to proceed with running the script? (y/N) ' yes_no
#       case "$yes_no" in
#          [Nn]*|"")
#             free_space_check_response="Cancel script"
#             free_space_check_date="$(date +%s)"
#             echo -e "${YELLOW}#${RESET} OK... Please free up disk space before running the script again..."
#             cancel_script
#             break;;
#          [Yy]*)
#             free_space_check_response="Proceed at own risk"
#             free_space_check_date="$(date +%s)"
#             echo -e "${YELLOW}#${RESET} OK... Proceeding with the script.. please note that failures may occur due to not enough disk space... \\n"; sleep 10
#             break;;
#          *) echo -e "\\n${RED}#${RESET} Invalid input, please answer Yes or No (y/n)...\\n"; sleep 3;;
#       esac
#     done
#     if [[ -n "$(command -v jq)" ]]; then
#       if [[ "$(dpkg-query --showformat='${version}' --show jq 2> /dev/null | sed -e 's/.*://' -e 's/-.*//g' -e 's/[^0-9.]//g' -e 's/\.//g' | sort -V | tail -n1)" -ge "16" && -e "${eus_dir}/db/db.json" ]]; then
#         jq '.scripts."'"${script_name}"'" += {"warnings": {"low-free-disk-space": {"response": "'"${free_space_check_response}"'", "detected-date": "'"${free_space_check_date}"'"}}}' "${eus_dir}/db/db.json" > "${eus_dir}/db/db.json.tmp" 2>> "${eus_dir}/logs/eus-database-management.log"
#       else
#         jq '.scripts."'"${script_name}"'" = (.scripts."'"${script_name}"'" | . + {"warnings": {"low-free-disk-space": {"response": "'"${free_space_check_response}"'", "detected-date": "'"${free_space_check_date}"'"}}})' "${eus_dir}/db/db.json" > "${eus_dir}/db/db.json.tmp" 2>> "${eus_dir}/logs/eus-database-management.log"
#       fi
#       eus_database_move
#     fi
#   fi
# }
