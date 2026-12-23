#!/bin/bash

# Nomad Update Sidecar - Polls for update requests and executes them

SHARED_DIR="/shared"
REQUEST_FILE="${SHARED_DIR}/update-request"
STATUS_FILE="${SHARED_DIR}/update-status"
LOG_FILE="${SHARED_DIR}/update-log"
COMPOSE_FILE="/opt/nomad/compose.yml"
COMPOSE_PROJECT_NAME="nomad"
ADMIN_IMAGE_REPO="ghcr.io/hermes-os/nomad"
# How long a new admin gets to pass its healthcheck (curl /api/health, every 30 s
# in compose.yml) before the update rolls back, how often it is checked, and how
# many restarts mean it is crash-looping. Plain variables so the tests can set them.
ADMIN_HEALTH_TIMEOUT=300
ADMIN_HEALTH_POLL=5
ADMIN_MAX_RESTARTS=3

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

# Puts the pre-update compose.yml back after a failed step, and fails when it
# cannot. The backup stays on disk for inspection.
restore_compose_file() {
    local backup="$1"
    if [[ -f "$backup" ]] && cp "$backup" "$COMPOSE_FILE" 2>> "$LOG_FILE"; then
        log "Restored compose.yml from ${backup}"
        return 0
    fi
    log "WARNING: Could not restore compose.yml from ${backup}"
    return 1
}

# Waits until the admin container compose just started passes its healthcheck.
# Fails at once when the container has exited or keeps restarting (a migration
# that crashes the entrypoint restarts it every few seconds), and after
# ADMIN_HEALTH_TIMEOUT seconds when it is still not healthy. An admin whose
# compose.yml has no healthcheck counts once it has run for 30 s without a
# restart. Each change of state is logged.
wait_for_admin_healthy() {
    local waited=0 running_for=0 id info state health restarts last=''
    while (( waited < ADMIN_HEALTH_TIMEOUT )); do
        id=$(docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" ps -a -q admin 2>/dev/null | head -n1)
        info=''
        if [[ -n "$id" ]]; then
            info=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}}' "$id" 2>/dev/null)
        fi
        read -r state health restarts <<< "$info"
        [[ "$restarts" =~ ^[0-9]+$ ]] || restarts=0
        if [[ "$info" != "$last" ]]; then
            log "  Admin container: ${info:-not found}"
            last="$info"
        fi
        case "$state" in
            exited|dead)
                log "  ERROR: The new admin container stopped (state: ${state})"
                return 1
                ;;
        esac
        if (( restarts >= ADMIN_MAX_RESTARTS )); then
            log "  ERROR: The new admin container restarted ${restarts} times"
            return 1
        fi
        if [[ "$health" == healthy ]]; then
            log "  The new admin is healthy"
            return 0
        fi
        if [[ "$health" == none && "$state" == running ]]; then
            if (( running_for >= 30 )); then
                log "  The new admin has no healthcheck and has run for ${running_for}s without a restart"
                return 0
            fi
            running_for=$((running_for + ADMIN_HEALTH_POLL))
        else
            running_for=0
        fi
        sleep "$ADMIN_HEALTH_POLL"
        waited=$((waited + ADMIN_HEALTH_POLL))
    done
    log "  ERROR: The new admin was not healthy after ${ADMIN_HEALTH_TIMEOUT}s (last state: ${last:-not found})"
    return 1
}

# Puts the previous admin back after the new one failed to start or to become
# healthy: restores compose.yml from the pre-update copy, points the previous tag
# at the previous image again when the pull moved it (an update from `latest` to
# `latest`), and recreates the admin from it. Without the pre-update copy,
# compose.yml still names the new tag, so it only says how to do it by hand.
# Fails when the previous admin could not be started.
roll_back_admin() {
    local backup="$1" previous_tag="$2" previous_image_id="$3" ref current_id
    if ! restore_compose_file "$backup"; then
        log "  WARNING: The previous admin was not restarted; set the admin image tag in ${COMPOSE_FILE} back to ${previous_tag:-its previous tag} (${backup} has it, if it is still there), then run 'docker compose up -d' in /opt/nomad"
        return 1
    fi
    if [[ -n "$previous_tag" && -n "$previous_image_id" ]]; then
        ref="${ADMIN_IMAGE_REPO}:${previous_tag}"
        current_id=$(docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null)
        if [[ "$current_id" != "$previous_image_id" ]]; then
            if docker tag "$previous_image_id" "$ref" >> "$LOG_FILE" 2>&1; then
                log "  Pointed ${ref} at the previous admin image again"
            else
                log "  WARNING: Could not point ${ref} at the previous admin image ${previous_image_id}"
            fi
        fi
    fi
    docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" stop admin >> "$LOG_FILE" 2>&1
    docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" rm -f admin >> "$LOG_FILE" 2>&1
    if docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE" up -d --no-deps admin >> "$LOG_FILE" 2>&1; then
        log "  Restarted the previous admin"
        return 0
    fi
    log "  WARNING: Could not restart the previous admin; run 'docker compose up -d' in /opt/nomad"
    return 1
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

# Turn off the bundled Dozzle's usage beacon (b.dozzle.dev) and its automatic
# GitHub release check on hosts whose deployed compose.yml predates them. Same
# effect as add_dozzle_privacy_settings() in install/update_nomad.sh, with the
# same awk program: adds DOZZLE_NO_ANALYTICS=true and
# DOZZLE_RELEASE_CHECK_MODE=manual, exactly as install/management_compose.yaml
# has them, after the last DOZZLE_ item of the dozzle service's environment
# list. Only that list counts: a DOZZLE_ item under labels or in a command block
# is neither an anchor nor a setting. A key the environment already sets, to any
# value, is kept, so an operator who turned either back on keeps that choice.
# Only the dozzle service changes, a second run changes nothing, and it never
# aborts the update.
migrate_dozzle_privacy_settings() {
    local temp_file output added written status
    # Writes the new file to `out` and prints each setting it adds, then the
    # number of bytes it wrote. Exits 10 when there is no dozzle service and 11
    # when its environment list has no DOZZLE_ item to add the settings after;
    # awk itself exits 1 or 2 on an error.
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

    if [[ ! -r "$COMPOSE_FILE" ]]; then
        log "WARNING: compose file '${COMPOSE_FILE}' is unreadable - skipping Dozzle privacy settings"
        return 0
    fi
    # A copy next to compose.yml keeps its mode and owner, and mv replaces the
    # file in one step.
    if ! temp_file=$(mktemp "${COMPOSE_FILE}.XXXXXX" 2>> "$LOG_FILE") \
        || ! cp -p "$COMPOSE_FILE" "$temp_file" 2>> "$LOG_FILE"; then
        [[ -n "${temp_file:-}" ]] && rm -f "$temp_file"
        log "WARNING: cannot write next to '${COMPOSE_FILE}' - skipping Dozzle privacy settings"
        return 0
    fi
    # LC_ALL=C makes length() count bytes, as wc -c does.
    output=$(LC_ALL=C awk -v out="$temp_file" "$program" "$COMPOSE_FILE" 2>> "$LOG_FILE")
    status=$?
    added="${output%$'\n'*}"
    written="${output##*$'\n'}"
    # BusyBox awk, the one in this image, ignores write errors and still exits
    # 0, so on a full disk the copy can come out short. Status 12 marks that
    # case: the copy never replaces compose.yml.
    if [[ "$status" -eq 0 && -n "$output" ]] \
        && ! { [[ "$written" =~ ^[0-9]+$ ]] && [[ "$(wc -c < "$temp_file")" -eq "$written" ]]; }; then
        status=12
    fi
    if [[ "$status" -eq 0 && -n "$output" ]] && mv -f "$temp_file" "$COMPOSE_FILE" 2>> "$LOG_FILE"; then
        log "Added ${added//$'\n'/ and } to the dozzle service"
        return 0
    fi
    rm -f "$temp_file"
    case "$status" in
        0)
            if [[ -n "$output" ]]; then
                log "WARNING: could not replace '${COMPOSE_FILE}' - Dozzle's usage beacon and release check stay as they were"
            else
                log "Dozzle privacy settings already present in compose.yml; keeping them"
            fi
            ;;
        10) log "No dozzle service in compose.yml - no Dozzle privacy settings to add" ;;
        11) log "WARNING: the dozzle service has no DOZZLE_ environment list item to add DOZZLE_NO_ANALYTICS=true and DOZZLE_RELEASE_CHECK_MODE=manual after - add them yourself" ;;
        12) log "WARNING: could not write all of the new compose.yml (is the disk full?) - it is unchanged, and Dozzle's usage beacon and release check stay as they were" ;;
        *) log "WARNING: Dozzle privacy settings failed - continuing update without them" ;;
    esac
    return 0
}

perform_update() {
    local target_tag="$1"
    local compose_backup="${COMPOSE_FILE}.pre-update"
    local previous_tag previous_image_id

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
    # Likewise turn off Dozzle's usage beacon and automatic release check.
    migrate_dozzle_privacy_settings

    # Stage 2: pull the admin image BEFORE compose.yml names it. If the pull
    # fails (registry unreachable, release without an image), compose.yml must
    # still point at an image that is on disk, or every later `docker compose
    # up` would try to pull the missing tag and fail offline.
    write_status "pulling" 20 "Pulling ${ADMIN_IMAGE_REPO}:${target_tag}..."
    log "Pulling ${ADMIN_IMAGE_REPO}:${target_tag}..."

    # Snapshot the images backing our managed repos before the pull supersedes
    # them, so the post-update cleanup can drop only Nomad's own dangling layers.
    PRE_UPDATE_IMAGE_IDS=$(snapshot_managed_image_ids)

    # The previous admin tag and the image it names now, before the pull can move
    # the tag, so a rollback can start exactly that image again.
    previous_tag=$(sed -n 's|^[[:space:]]*image: ghcr\.io/hermes-os/nomad:||p' "$COMPOSE_FILE" | head -n1)
    is_valid_image_tag "$previous_tag" || previous_tag=''
    previous_image_id=''
    if [[ -n "$previous_tag" ]]; then
        previous_image_id=$(docker image inspect --format '{{.Id}}' "${ADMIN_IMAGE_REPO}:${previous_tag}" 2>/dev/null)
    fi

    if ! docker pull "${ADMIN_IMAGE_REPO}:${target_tag}" >> "$LOG_FILE" 2>&1; then
        log "ERROR: Failed to pull ${ADMIN_IMAGE_REPO}:${target_tag}; the admin image tag in compose.yml was left unchanged"
        write_status "error" 0 "Failed to pull the admin image - check logs"
        return 1
    fi
    log "Pulled ${ADMIN_IMAGE_REPO}:${target_tag}"

    # Keep the pre-update compose.yml so a failure below can put the previous tag back. The
    # tag is also kept above, so the log can name it even if that copy goes missing.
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
                # Its container was stopped and removed above, so start it again.
                roll_back_admin "$compose_backup" "$previous_tag" "$previous_image_id"
            else
                log "  compose.yml keeps tag '${target_tag}' because the new admin already runs on it; the previous compose.yml is at ${compose_backup}"
            fi
            write_status "error" $current_progress "Failed to recreate $service - check logs"
            return 1
        fi

        # A started container is not a working admin: a migration that fails
        # restarts it in a loop. Only a healthy admin lets the update go on, and
        # the old images stay until then, so the previous one can run again.
        if [[ "$service" == "admin" ]]; then
            write_status "recreating" $current_progress "Waiting for the new admin to pass its health check..."
            log "  Waiting up to ${ADMIN_HEALTH_TIMEOUT}s for the new admin to become healthy..."
            if ! wait_for_admin_healthy; then
                if roll_back_admin "$compose_backup" "$previous_tag" "$previous_image_id"; then
                    write_status "error" $current_progress "The new admin did not become healthy, so the previous version${previous_tag:+ ${previous_tag}} was started again - check logs"
                else
                    write_status "error" $current_progress "The new admin did not become healthy and the previous version could not be started - check logs"
                fi
                return 1
            fi
        fi
        
        current_progress=$((current_progress + progress_per_service))
    done
    
    log "Successfully recreated all containers"

    # Stage 4: Reclaim disk from superseded images (best-effort; never fails the update).
    # The previous admin image stays, so a manual rollback works offline.
    prune_old_images "${previous_tag:+${ADMIN_IMAGE_REPO}:${previous_tag}}" "$previous_image_id"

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
# #858). This runs only after a confirmed-successful recreate, with the new admin
# healthy. $1, when set, is an image ref to keep as well: the previous admin tag,
# the one compose.yml.pre-update names. $2, when set, is the image ID that tag
# named before the pull. When the pull moved the tag (an update from 'latest' to
# 'latest'), that image is left untagged, so it is tagged ':previous' and kept;
# the next update that does not need it removes that tag like any superseded one.
#
# Deliberately conservative for an offline-first appliance: we do NOT run
# `docker system/image prune -a`, which would delete images for installed-but-
# stopped Supply Depot / curated services and force a re-pull that fails with no
# internet. Instead we (1) drop dangling layers and (2) remove only superseded
# tags of the core services this updater manages (the images in compose.yml),
# keeping the refs now in use. Optional/offline images are never touched.
prune_old_images() {
    local keep_ref="${1:-}" keep_id="${2:-}"
    write_status "pruning" 97 "Reclaiming disk from old images..."
    log "Pruning superseded Docker images to reclaim disk space..."

    if [ -n "$keep_id" ] && docker images --no-trunc --filter 'dangling=true' --quiet | grep -qxF "$keep_id"; then
        if docker tag "$keep_id" "${ADMIN_IMAGE_REPO}:previous" >> "$LOG_FILE" 2>&1; then
            log "  Tagged the previous admin image $keep_id as ${ADMIN_IMAGE_REPO}:previous for a manual rollback"
            keep_ref=$(printf '%s\n%s' "$keep_ref" "${ADMIN_IMAGE_REPO}:previous")
        else
            log "  WARNING: Could not tag the previous admin image $keep_id; it stays untagged"
        fi
    fi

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
            [ "$id" = "$keep_id" ] && continue                   # the previous admin image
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
    if [ -n "$in_use" ] && [ -n "$keep_ref" ]; then
        in_use=$(printf '%s\n%s\n' "$in_use" "$keep_ref" | sed '/^$/d' | sort -u)
    fi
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

        # A failed update keeps its "error" status until the next request: the
        # admin page may only reconnect after the previous admin is running again,
        # and it reads "idle" after an update it saw start as a finished update.
        if perform_update "$TARGET_TAG"; then
            log "Update completed successfully"
            sleep 5
            write_status "idle" 0 "Ready for update requests"
        else
            log "Update failed - see logs for details"
        fi
    fi
    
    # Sleep before next check (1 second polling)
    sleep 1
done
