#!/bin/bash

# Nomad Update Sidecar - Polls for update requests and executes them

SHARED_DIR="/shared"
REQUEST_FILE="${SHARED_DIR}/update-request"
STATUS_FILE="${SHARED_DIR}/update-status"
LOG_FILE="${SHARED_DIR}/update-log"
COMPOSE_FILE="/opt/nomad/compose.yml"
COMPOSE_PROJECT_NAME="nomad"
ADMIN_IMAGE_REPO="ghcr.io/hermes-os/nomad"

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

write_status() {
    local stage="$1"
    local progress="$2"
    local message="$3"
    
    cat > "$STATUS_FILE" <<EOF
{
  "stage": "$stage",
  "progress": $progress,
  "message": "$message",
  "timestamp": "$(date -Iseconds)"
}
EOF
}

# Only tags of this shape may reach the sed on compose.yml in perform_update:
# "latest", or a release tag such as v1.36.0 with an optional prerelease suffix
# (v1.36.0-rc.1, offered when early access is on). The admin writes the request
# file from a GitHub release tag_name; a `|`, `&` or newline in it would
# otherwise rewrite compose.yml as sed commands. SystemUpdateService applies the
# same check before it writes the request.
is_valid_image_tag() {
    [[ "$1" =~ ^(latest|v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?)$ ]]
}

# Puts the pre-update compose.yml back after a failed step. The backup stays on
# disk for inspection.
restore_compose_file() {
    local backup="$1"
    if [[ -f "$backup" ]] && cp "$backup" "$COMPOSE_FILE" 2>> "$LOG_FILE"; then
        log "Restored compose.yml from ${backup}"
    else
        log "WARNING: Could not restore compose.yml from ${backup}"
    fi
}

# Close the unauthenticated Dozzle web shell on hosts whose deployed
# compose.yml still carries DOZZLE_ENABLE_SHELL=true. Same effect as
# migrate_legacy_compose_file() in install/update_nomad.sh: only the exact
# list-item shape this repo provisions ("- DOZZLE_ENABLE_SHELL=true", with an
# optional trailing comment) is rewritten. Idempotent, a no-op when the key
# is absent or already false, and never aborts the update: an unreadable
# file or a sed failure only logs and returns success.
migrate_dozzle_shell_setting() {
    if [[ ! -r "$COMPOSE_FILE" ]]; then
        log "WARNING: compose file '${COMPOSE_FILE}' is unreadable - skipping DOZZLE_ENABLE_SHELL migration"
        return 0
    fi
    if sed -i \
        -e 's|^\([[:space:]]*-[[:space:]]*DOZZLE_ENABLE_SHELL\)[[:space:]]*=[[:space:]]*true$|\1=false|' \
        -e 's|^\([[:space:]]*-[[:space:]]*DOZZLE_ENABLE_SHELL\)[[:space:]]*=[[:space:]]*true\([[:space:]].*\)$|\1=false\2|' \
        "$COMPOSE_FILE" 2>> "$LOG_FILE"; then
        log "DOZZLE_ENABLE_SHELL migration applied (idempotent; no-op when already false or absent)"
    else
        log "WARNING: DOZZLE_ENABLE_SHELL migration failed - continuing update without it"
    fi
    return 0
}

perform_update() {
    local target_tag="$1"
    local compose_backup="${COMPOSE_FILE}.pre-update"

    log "Update request received - starting system update (target tag: ${target_tag})"

    # Clear old logs
    > "$LOG_FILE"

    # Stage 1: Starting
    write_status "starting" 0 "System update initiated"
    log "System update initiated"
    sleep 1

    if ! is_valid_image_tag "$target_tag"; then
        log "ERROR: Refusing target image tag '${target_tag}': expected 'latest' or a release tag such as v1.36.0"
        write_status "error" 0 "Invalid target image tag - check logs"
        return 1
    fi

    # Close the unauthenticated Dozzle web shell BEFORE the pull and the
    # per-service recreate below, so the recreated dozzle container picks up
    # DOZZLE_ENABLE_SHELL=false. Never aborts the update on failure.
    migrate_dozzle_shell_setting

    # Stage 2: pull the admin image BEFORE compose.yml names it. If the pull
    # fails (registry unreachable, release without an image), compose.yml must
    # still point at an image that is on disk, or every later `docker compose
    # up` would try to pull the missing tag and fail offline.
    write_status "pulling" 20 "Pulling ${ADMIN_IMAGE_REPO}:${target_tag}..."
    log "Pulling ${ADMIN_IMAGE_REPO}:${target_tag}..."

    # Snapshot the images backing our managed repos before the pull supersedes
    # them, so the post-update cleanup can drop only Nomad's own dangling layers.
    PRE_UPDATE_IMAGE_IDS=$(snapshot_managed_image_ids)

    if ! docker pull "${ADMIN_IMAGE_REPO}:${target_tag}" >> "$LOG_FILE" 2>&1; then
        log "ERROR: Failed to pull ${ADMIN_IMAGE_REPO}:${target_tag}; compose.yml was left unchanged"
        write_status "error" 0 "Failed to pull the admin image - check logs"
        return 1
    fi
    log "Pulled ${ADMIN_IMAGE_REPO}:${target_tag}"

    # Keep the pre-update compose.yml so a failure below can put the previous tag back.
    if ! cp "$COMPOSE_FILE" "$compose_backup" 2>> "$LOG_FILE"; then
        log "ERROR: Failed to back up compose.yml to ${compose_backup}"
        write_status "error" 0 "Failed to back up compose.yml - check logs"
        return 1
    fi

    log "Applying image tag '${target_tag}' to compose.yml..."
    if sed -i "s|\(image: ghcr\.io/hermes-os/nomad\):.*|\1:${target_tag}|" "$COMPOSE_FILE" 2>> "$LOG_FILE"; then
        log "Successfully updated compose.yml admin image tag to '${target_tag}'"
    else
        log "ERROR: Failed to update compose.yml image tag"
        restore_compose_file "$compose_backup"
        write_status "error" 0 "Failed to update compose.yml image tag - check logs"
        return 1
    fi

    write_status "pulling" 40 "Pulling the remaining Docker images..."
    log "Pulling the remaining Docker images..."

    if docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" pull >> "$LOG_FILE" 2>&1; then
        log "Successfully pulled latest images"
        write_status "pulled" 60 "Images pulled successfully"
    else
        log "ERROR: Failed to pull images"
        restore_compose_file "$compose_backup"
        write_status "error" 0 "Failed to pull Docker images - check logs"
        return 1
    fi
    
    sleep 2
    
    # Stage 3: Recreating containers individually (excluding updater)
    write_status "recreating" 65 "Recreating containers individually..."
    log "Recreating containers individually (excluding updater)..."
    
    # List of services to update (excluding updater)
    SERVICES_TO_UPDATE="admin mysql redis dozzle"
    
    local current_progress=65
    local progress_per_service=8  # (95 - 65) / 4 services ≈ 8% per service
    
    for service in $SERVICES_TO_UPDATE; do
        log "Updating service: $service"
        write_status "recreating" $current_progress "Recreating $service..."
        
        # Stop the service
        log "  Stopping $service..."
        docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" stop "$service" >> "$LOG_FILE" 2>&1 || log "  WARNING: Failed to stop $service"
        
        # Remove the container
        log "  Removing old $service container..."
        docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" rm -f "$service" >> "$LOG_FILE" 2>&1 || log "  WARNING: Failed to remove $service"
        
        # Recreate and start with new image
        log "  Starting new $service container..."
        if docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" up -d --no-deps "$service" >> "$LOG_FILE" 2>&1; then
            log "  ✓ Successfully recreated $service"
        else
            log "  ERROR: Failed to recreate $service"
            if [[ "$service" == "admin" ]]; then
                # The new admin never started, so the previous tag is still the one to run.
                # Its container was already removed above: start it again from the restored
                # compose.yml, or Nomad stays down until someone runs start_nomad.sh.
                restore_compose_file "$compose_backup"
                log "  Starting the previous admin container again..."
                if docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" up -d --no-deps admin >> "$LOG_FILE" 2>&1; then
                    log "  ✓ Previous admin container is running again"
                else
                    log "  ERROR: Could not start the previous admin container; run start_nomad.sh on the host"
                fi
            else
                log "  compose.yml keeps tag '${target_tag}' because the new admin already runs on it; the previous compose.yml is at ${compose_backup}"
            fi
            write_status "error" $current_progress "Failed to recreate $service - check logs"
            return 1
        fi
        
        current_progress=$((current_progress + progress_per_service))
    done
    
    log "Successfully recreated all containers"

    # Stage 4: Reclaim disk from superseded images (best-effort; never fails the update)
    prune_old_images

    write_status "complete" 100 "System update completed successfully"
    log "System update completed successfully"

    return 0
}

# Record the full image IDs currently backing our compose-managed repositories
# BEFORE we pull. After the pull, the old digests of moving tags (e.g. :latest)
# become dangling <none> images; knowing their IDs lets the cleanup target only
# Nomad's own images and leave every other app's dangling images on this shared
# host's Docker daemon alone. --no-trunc so IDs match `docker images` output later.
snapshot_managed_image_ids() {
    local managed_repos
    managed_repos=$(docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" config --images 2>/dev/null \
        | sed 's/[:@].*$//' | sort -u)
    [ -z "$managed_repos" ] && return 0
    docker images --no-trunc --format '{{.Repository}} {{.ID}}' | while IFS=' ' read -r repo id; do
        echo "$managed_repos" | grep -qxF "$repo" && echo "$id"
    done | sort -u
}

# Reclaim disk left behind by updates. Every update pulls new image versions but
# never removed the old ones, so /var/lib/containerd grows unbounded across
# releases (observed 50+ GB of orphaned layers on long-running installs; issue
# #858). This runs only after a confirmed-successful recreate.
#
# Deliberately conservative for an offline-first appliance: we do NOT run
# `docker system/image prune -a`, which would delete images for installed-but-
# stopped Supply Depot / curated services and force a re-pull that fails with no
# internet. Instead we (1) drop dangling layers and (2) remove only superseded
# tags of the core services this updater manages (the images in compose.yml),
# keeping the refs now in use. Optional/offline images are never touched.
prune_old_images() {
    write_status "pruning" 97 "Reclaiming disk from old images..."
    log "Pruning superseded Docker images to reclaim disk space..."

    # 1. Drop the prior image layers this update left dangling — but ONLY ours.
    #    We snapshotted the managed repos' image IDs before pulling; any of those
    #    IDs now untagged (<none>) is a superseded Nomad image, safe to remove.
    #    We deliberately do NOT run `docker image prune`, which would also delete
    #    unrelated dangling images from other apps sharing this host's daemon.
    if [ -n "$PRE_UPDATE_IMAGE_IDS" ]; then
        local dangling_now
        dangling_now=$(docker images --no-trunc --filter 'dangling=true' --quiet | sort -u)
        while read -r id; do
            [ -z "$id" ] && continue
            echo "$dangling_now" | grep -qxF "$id" || continue   # keep unless now dangling
            log "  Removing superseded dangling layer: $id"
            # No -f: docker refuses if a container still references it, so
            # anything unexpectedly in use is safely skipped.
            docker rmi "$id" >> "$LOG_FILE" 2>&1 || log "  Skipped $id (still in use or removal failed)"
        done <<< "$PRE_UPDATE_IMAGE_IDS"
    else
        log "  No pre-update image snapshot available; skipping dangling cleanup"
    fi

    # 2. Superseded tags of compose-managed repositories only.
    local in_use_raw in_use managed_repos
    in_use_raw=$(docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" config --images 2>/dev/null)
    # `compose config --images` emits an untagged repo as a bare name, but
    # `docker images` always reports `repo:tag`. Normalise bare refs to `:latest`
    # so the in-use check below matches (otherwise the current image, e.g. the
    # updater's own, looks superseded). Digest refs are left as-is.
    in_use=$(echo "$in_use_raw" | while read -r r; do
        [ -z "$r" ] && continue
        case "${r##*/}" in
            *:*|*@*) echo "$r" ;;
            *) echo "$r:latest" ;;
        esac
    done | sort -u)
    if [ -z "$in_use" ]; then
        log "  Could not resolve in-use images from compose; skipped targeted cleanup"
        log "Image cleanup complete"
        return 0
    fi

    # Repositories we manage = the in-use refs with the tag/digest stripped off.
    managed_repos=$(echo "$in_use" | sed 's/[:@].*$//' | sort -u)

    while IFS=' ' read -r _img_id img_ref; do
        [ -z "$img_ref" ] && continue
        local repo="${img_ref%%:*}"
        # Only touch repositories this updater manages.
        echo "$managed_repos" | grep -qxF "$repo" || continue
        # Keep any ref that is still in use by the current stack.
        echo "$in_use" | grep -qxF "$img_ref" && continue
        log "  Removing superseded image: $img_ref"
        # No -f: docker refuses to remove an image still referenced by a
        # container, which keeps us safe against removing anything in use.
        docker rmi "$img_ref" >> "$LOG_FILE" 2>&1 || log "  Skipped $img_ref (still in use or removal failed)"
    done < <(docker images --format '{{.ID}} {{.Repository}}:{{.Tag}}' | grep -v '<none>')

    log "Image cleanup complete"
}

cleanup() {
    log "Update sidecar shutting down"
    exit 0
}

trap cleanup SIGTERM SIGINT

# Main watch loop
log "Update sidecar started - watching for update requests"
write_status "idle" 0 "Ready for update requests"

while true; do
    # Check if an update request file exists
    if [ -f "$REQUEST_FILE" ]; then
        log "Found update request file"
        
        # Read request details
        REQUEST_DATA=$(cat "$REQUEST_FILE" 2>/dev/null || echo "{}")
        log "Request data: $REQUEST_DATA"

        # Extract target tag from request (defaults to "latest" if not provided)
        TARGET_TAG=$(echo "$REQUEST_DATA" | jq -r '.target_tag // "latest"')
        log "Target image tag: ${TARGET_TAG}"

        # Remove the request file to prevent re-processing
        rm -f "$REQUEST_FILE"

        if perform_update "$TARGET_TAG"; then
            log "Update completed successfully"
        else
            log "Update failed - see logs for details"
        fi
        
        sleep 5
        write_status "idle" 0 "Ready for update requests"
    fi
    
    # Sleep before next check (1 second polling)
    sleep 1
done
