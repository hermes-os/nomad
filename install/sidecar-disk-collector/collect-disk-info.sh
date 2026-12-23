#!/bin/bash

# Nomad - Disk Info Collector Sidecar
#
# Reads host block device and filesystem info via the /:/host:ro,rslave bind-mount.
# No special capabilities required. Writes JSON to /storage/nomad-disk-info.json, which is read by the admin container.
# Runs continually and updates the JSON data every 2 minutes.

HOST_ROOT="${HOST_ROOT:-/host}"
# PID 1 = host init = root mount namespace. /host/proc/mounts is a symlink to /proc/self/mounts,
# which always reflects the CURRENT process's mount namespace (the container's), not the host's.
# /proc/1/mounts reflects the host init process's namespace, giving us the true host mount table.
MOUNTS_FILE="${MOUNTS_FILE:-${HOST_ROOT}/proc/1/mounts}"
STORAGE_DIR="${STORAGE_DIR:-/storage}"
OUTPUT_FILE="${OUTPUT_FILE:-${STORAGE_DIR}/nomad-disk-info.json}"
# A stale NFS/CIFS mount makes df, and any stat of its mount point, hang; cap each call so one dead
# share cannot stall the cycle.
DF_TIMEOUT="${DF_TIMEOUT:-10}"

log() {
    echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"
}

# Prints one fsSize entry as compact JSON. jq does the quoting, so a space or quote in a
# device or mount path comes out escaped instead of spliced into the document as text.
# Refuses non-numeric sizes (df prints "-" for filesystems that report none), which would
# otherwise make the whole document unparseable for the admin.
emit_filesystem() {
    local dev="$1" mount="$2" size="$3" used="$4" avail="$5" pct="${6/\%/}"
    local n
    for n in "$size" "$used" "$avail" "$pct"; do
        [[ "$n" =~ ^[0-9]+$ ]] || return 1
    done
    jq -cn --arg fs "$dev" --arg mount "$mount" \
        --argjson size "$size" --argjson used "$used" --argjson available "$avail" --argjson use "$pct" \
        '{fs: $fs, size: $size, used: $used, available: $available, use: $use, mount: $mount}'
}

# Reads `df -P -B1 <path>` output and prints "size used avail pct source" for its data line.
# df prints the source as the kernel decoded it, so a share such as "//nas/My Share" spans
# several whitespace-separated fields (so can the mount point at the end). The four numeric
# columns are therefore found by the first "<number>%" field that follows three numbers, and
# the source is printed last so `read` keeps its spaces.
parse_df_output() {
    awk 'NR == 2 {
        for (i = 5; i <= NF; i++) {
            if ($i ~ /^[0-9]+%$/ && $(i-1) ~ /^[0-9]+$/ && $(i-2) ~ /^[0-9]+$/ && $(i-3) ~ /^[0-9]+$/) {
                src = $1
                for (j = 2; j <= i - 4; j++) src = src " " $j
                print $(i-3), $(i-2), $(i-1), $i, src
                exit
            }
        }
    }'
}

# Prints one entry per real filesystem in the mount table $1, looked up under the host root $2.
# The kernel writes a space, tab, newline or backslash in a device or mount-point field as
# \040, \011, \012 or \134; printf '%b' turns them back into the real path (a USB drive
# labelled "My Passport" mounts at /media/user/My Passport) before df looks it up, so such
# disks are reported instead of silently dropped. Each backslash becomes \0 first, because
# '%b' reads \0 plus up to three octal digits: "Disk\0402" (a drive labelled "Disk 2") is then
# read as \0040 and "2", not as \0402. The kernel escapes every backslash, so no other
# backslash is in the field.
collect_filesystems() {
    local mounts_file="$1" host_root="$2"
    local dev mountpoint fstype _opts _rest stats size used avail pct _source

    while IFS=' ' read -r dev mountpoint fstype _opts _rest; do
        # Disregard pseudo and virtual filesystems
        [[ "$fstype" =~ ^(tmpfs|devtmpfs|squashfs|sysfs|proc|devpts|cgroup|cgroup2|overlay|nsfs|autofs|hugetlbfs|mqueue|pstore|fusectl|binfmt_misc)$ ]] && continue
        [[ "$mountpoint" == "none" ]] && continue
        dev=$(printf '%b' "${dev//\\/\\0}")
        mountpoint=$(printf '%b' "${mountpoint//\\/\\0}")

        # Skip Docker bind-mounts to individual files (e.g., /etc/resolv.conf, /etc/hostname, /etc/hosts)
        # These are not real filesystem roots and report misleading sizes. The check stats the mount
        # point, which on a dead NFS or CIFS share waits for the server, so it gets the same cap as
        # df below; a check that times out skips the mount like a df that times out.
        timeout "$DF_TIMEOUT" test ! -f "${host_root}${mountpoint}" || continue

        # Use -P (POSIX) to force single-line output even when device names
        # are long (e.g. NFS mounts), which otherwise wrap across two lines
        stats=$(timeout "$DF_TIMEOUT" df -P -B1 "${host_root}${mountpoint}" 2>/dev/null | parse_df_output)
        [[ -z "$stats" ]] && continue

        read -r size used avail pct _source <<< "$stats"
        emit_filesystem "$dev" "$mountpoint" "$size" "$used" "$avail" "$pct"
    done < "$mounts_file"
}

# Fallback when the host mount table yielded nothing (e.g. it was unreadable): the container
# always has the storage directory bind-mounted from the host, so df on it reflects the actual
# backing device and its capacity.
storage_fallback_filesystem() {
    local stats dev size used avail pct
    mountpoint -q "$STORAGE_DIR" 2>/dev/null || return 1
    stats=$(timeout "$DF_TIMEOUT" df -P -B1 "$STORAGE_DIR" 2>/dev/null | parse_df_output)
    [[ -n "$stats" ]] || return 1
    read -r size used avail pct dev <<< "$stats"
    emit_filesystem "$dev" "$STORAGE_DIR" "$size" "$used" "$avail" "$pct"
}

# One collection cycle, written atomically to OUTPUT_FILE. When the document cannot be
# built the previous file is kept, so the admin never reads a half-written or invalid one.
collect_once() {
    local disk_layout fs_json

    # -b outputs SIZE in bytes as a number rather than a human-readable string
    disk_layout=$(lsblk --sysroot "$HOST_ROOT" --json -b -o NAME,SIZE,TYPE,MODEL,SERIAL,VENDOR,ROTA,TRAN 2>/dev/null)
    if [[ -z "$disk_layout" ]] || ! jq -e . <<< "$disk_layout" > /dev/null 2>&1; then
        log "WARNING: lsblk --sysroot ${HOST_ROOT} failed, using empty block devices"
        disk_layout='{"blockdevices":[]}'
    fi

    fs_json=$(collect_filesystems "$MOUNTS_FILE" "$HOST_ROOT" | jq -cs .)
    if [[ "$fs_json" == "[]" ]]; then
        fs_json=$(storage_fallback_filesystem | jq -cs .)
        [[ "$fs_json" != "[]" ]] && log "Used ${STORAGE_DIR} mount as fallback for filesystem info."
    fi

    # Use a tmp file for atomic update
    if ! jq -n --argjson diskLayout "$disk_layout" --argjson fsSize "$fs_json" \
        '{diskLayout: $diskLayout, fsSize: $fsSize}' > "${OUTPUT_FILE}.tmp"; then
        log "ERROR: Failed to build the disk info JSON; keeping the previous ${OUTPUT_FILE}"
        rm -f "${OUTPUT_FILE}.tmp"
        return 1
    fi

    if mv "${OUTPUT_FILE}.tmp" "$OUTPUT_FILE"; then
        log "Disk info updated successfully."
    else
        log "ERROR: Failed to move temp file to ${OUTPUT_FILE}"
        return 1
    fi
}

main() {
    log "disk-collector sidecar starting..."

    # Write a valid placeholder immediately so admin has something to parse if the
    # file is missing (first install, user deleted it, etc.). The real data from the
    # first full collection cycle below will overwrite this within seconds.
    if [[ ! -f "$OUTPUT_FILE" ]]; then
        echo '{"diskLayout":{"blockdevices":[]},"fsSize":[]}' > "$OUTPUT_FILE"
        log "Created initial placeholder — will be replaced after first collection."
    fi

    while true; do
        collect_once
        sleep 120
    done
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
