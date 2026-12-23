#!/bin/bash
#
# disk_collector_test.sh
#
# The disk-collector sidecar turns the host mount table into the JSON the admin
# reads for the System page. It must emit valid JSON when a device or mount
# point contains a space (the kernel writes it as \040), also when a digit
# follows the space, report such mounts instead of dropping them, refuse sizes
# that are not numbers, and not stall on a filesystem whose df or stat hangs.
# The script is sourced for its functions and run against a fixture mount table
# under a temp host root; df and jq are the real binaries, except where a fake df
# on PATH stands in for a hanging mount or for a share whose decoded source
# contains a space (the real df here only ever reports the sandbox's own device),
# a fake test stands in for a stat that hangs, and a fake lsblk stands in for the
# host's block devices. The collector builds its JSON with jq, which the sidecar
# image installs; where jq is missing, the checks that do not need it still run
# and the cases that run the collector are reported as one TAP skip.
#
# Usage:  bash install/tests/disk_collector_test.sh
#
# Exit codes:
#   0 - All assertions passed (without jq, the collector cases are skipped)
#   1 - One or more assertions failed (each is printed as "not ok - ...")

# shellcheck disable=SC2016
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COLLECTOR="$REPO_ROOT/install/sidecar-disk-collector/collect-disk-info.sh"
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

# Prints the summary and exits: 1 when an assertion failed, 0 otherwise.
finish() {
  if (( failures > 0 )); then
    printf '\n%d test(s) failed\n' "$failures"
    exit 1
  fi
  printf '\nall tests passed\n'
  exit 0
}

for tool in df timeout; do
  if ! command -v "$tool" > /dev/null; then
    fail "$tool is available to run this test"
    exit 1
  fi
done

if ! grep -Fq '[[ "${BASH_SOURCE[0]}" == "$0" ]]' "$COLLECTOR"; then
  fail "collector can be sourced without starting its loop"
  exit 1
fi

# shellcheck source=install/sidecar-disk-collector/collect-disk-info.sh
source "$COLLECTOR"

for fn in collect_filesystems emit_filesystem collect_once storage_fallback_filesystem parse_df_output; do
  if ! declare -F "$fn" > /dev/null; then
    fail "$fn is defined after sourcing"
    exit 1
  fi
done

if grep -Fq 'apk add --no-cache util-linux bash jq' "$REPO_ROOT/install/sidecar-disk-collector/Dockerfile"; then
  pass "sidecar image installs jq"
else
  fail "sidecar image installs jq"
fi

# Every case below runs the collector, which needs jq. Without it they cannot run here, so
# they are skipped instead of failed; the checks above still count.
if ! command -v jq > /dev/null; then
  pass "the collector's filesystem list and disk info document # SKIP jq is not installed"
  finish
fi

# --- Fixture host root and mount table. Mount points with a space, a device with a
# space, a pseudo filesystem and a bind-mounted file are all represented.
HOST="$SANDBOX/host"
mkdir -p "$HOST/media/user/My Passport" "$HOST/media/user/Disk 2" "$HOST/mnt/nas" "$HOST/mnt/stale" "$HOST/etc" "$HOST/run"
printf 'box\n' > "$HOST/etc/hostname"
MOUNTS="$SANDBOX/mounts"
cat > "$MOUNTS" <<'EOF'
/dev/sda1 / ext4 rw,relatime 0 0
tmpfs /run tmpfs rw,nosuid,nodev 0 0
/dev/sdb1 /media/user/My\040Passport ext4 rw,relatime 0 0
/dev/sdc1 /media/user/Disk\0402 ext4 rw,relatime 0 0
//nas/My\040Share /mnt/nas cifs rw,relatime 0 0
/dev/sda1 /etc/hostname ext4 rw,relatime 0 0
EOF

# --- Case 1: the whole result parses and every real filesystem is present once.
output="$(collect_filesystems "$MOUNTS" "$HOST" | jq -cs .)"
if jq -e . <<< "$output" > /dev/null 2>&1; then
  pass "filesystem list is valid JSON with escaped paths"
else
  fail "filesystem list is valid JSON with escaped paths"
  printf '  got: %s\n' "$output"
fi

mounts_seen="$(jq -r '.[].mount' <<< "$output" 2>/dev/null | sort)"
expected_mounts="$(printf '/\n/media/user/Disk 2\n/media/user/My Passport\n/mnt/nas\n' | sort)"
if [[ "$mounts_seen" == "$expected_mounts" ]]; then
  pass "mount points with a space, also before a digit, are reported; pseudo filesystems and bind-mounted files are not"
else
  fail "mount points with a space, also before a digit, are reported; pseudo filesystems and bind-mounted files are not"
  printf '  got:\n%s\n' "$mounts_seen"
fi

if [[ "$(jq -r '.[] | select(.mount == "/mnt/nas") | .fs' <<< "$output" 2>/dev/null)" == '//nas/My Share' ]]; then
  pass "device names with a space are decoded and JSON-escaped"
else
  fail "device names with a space are decoded and JSON-escaped"
fi

if [[ "$(jq -r '[.[] | (.size, .used, .available, .use) | type] | unique | join(",")' <<< "$output" 2>/dev/null)" == 'number' ]]; then
  pass "sizes and usage are JSON numbers"
else
  fail "sizes and usage are JSON numbers"
fi

# --- Case 2: a filesystem that reports no sizes is skipped rather than corrupting the file.
if [[ -z "$(emit_filesystem /dev/sdc1 /mnt/odd - - - -)" ]] && ! emit_filesystem /dev/sdc1 /mnt/odd - - - - > /dev/null; then
  pass "non-numeric df output produces no entry"
else
  fail "non-numeric df output produces no entry"
fi

# jq refuses "-" by itself; null is valid JSON that jq would write as the size, so only the
# collector's own number check keeps it out.
if [[ -z "$(emit_filesystem /dev/sdc1 /mnt/odd null 4 6 40%)" ]] && ! emit_filesystem /dev/sdc1 /mnt/odd null 4 6 40% > /dev/null; then
  pass "a size that is valid JSON but not a number produces no entry"
else
  fail "a size that is valid JSON but not a number produces no entry"
fi

if [[ "$(emit_filesystem '/dev/disk/by-label/Back "up"' '/mnt/x y' 10 4 6 '40%' | jq -r '.mount + "|" + .fs + "|" + (.use|tostring)')" == '/mnt/x y|/dev/disk/by-label/Back "up"|40' ]]; then
  pass "quotes and spaces in names survive as JSON strings"
else
  fail "quotes and spaces in names survive as JSON strings"
fi

# --- Case 3: a hanging df is cut off by the timeout and the other filesystems still appear.
REAL_DF="$(command -v df)"
mkdir -p "$SANDBOX/bin"
cat > "$SANDBOX/bin/df" <<EOF
#!/bin/bash
for arg in "\$@"; do
  [[ "\$arg" == */mnt/stale ]] && sleep 30
done
exec "$REAL_DF" "\$@"
EOF
chmod +x "$SANDBOX/bin/df"
printf '//nas/dead /mnt/stale nfs rw 0 0\n' >> "$MOUNTS"
started=$SECONDS
output="$(PATH="$SANDBOX/bin:$PATH" DF_TIMEOUT=1 collect_filesystems "$MOUNTS" "$HOST" | jq -cs .)"
elapsed=$((SECONDS - started))
if [[ "$elapsed" -lt 10 ]] \
  && jq -e . <<< "$output" > /dev/null 2>&1 \
  && [[ "$(jq -r '[.[] | select(.mount == "/mnt/stale")] | length' <<< "$output")" == '0' ]] \
  && [[ "$(jq -r '[.[] | select(.mount == "/mnt/nas")] | length' <<< "$output")" == '1' ]]; then
  pass "a hanging df is skipped after the timeout without losing the other filesystems"
else
  fail "a hanging df is skipped after the timeout without losing the other filesystems (${elapsed}s)"
  printf '  got: %s\n' "$output"
fi

# --- Case 3b: before df, the collector checks whether the mount point is a bind-mounted file.
# That stat also waits on a dead NFS or CIFS server, so it runs under the same cap. A fake test
# on PATH logs what it is asked and hangs for /mnt/stale.
REAL_TEST="$(type -P test)"
TEST_CALLS="$SANDBOX/test-calls"
mkdir -p "$SANDBOX/stat-bin"
cat > "$SANDBOX/stat-bin/test" <<EOF
#!/bin/bash
printf '%s\n' "\$*" >> "$TEST_CALLS"
for arg in "\$@"; do
  [[ "\$arg" == */mnt/stale ]] && sleep 30
done
exec "$REAL_TEST" "\$@"
EOF
chmod +x "$SANDBOX/stat-bin/test"
: > "$TEST_CALLS"
started=$SECONDS
output="$(PATH="$SANDBOX/stat-bin:$PATH" DF_TIMEOUT=1 collect_filesystems "$MOUNTS" "$HOST" | jq -cs .)"
elapsed=$((SECONDS - started))
if [[ "$elapsed" -lt 10 ]] \
  && grep -q '/mnt/stale$' "$TEST_CALLS" \
  && jq -e . <<< "$output" > /dev/null 2>&1 \
  && [[ "$(jq -r '[.[] | select(.mount == "/mnt/stale")] | length' <<< "$output")" == '0' ]] \
  && [[ "$(jq -r '[.[] | select(.mount == "/mnt/nas")] | length' <<< "$output")" == '1' ]]; then
  pass "a mount point whose stat hangs is skipped after the timeout without losing the other filesystems"
else
  fail "a mount point whose stat hangs is skipped after the timeout without losing the other filesystems (${elapsed}s)"
  printf '  got: %s\n' "$output"
  cat "$TEST_CALLS"
fi

# --- Case 4: df prints the decoded source, so a share named "//nas/My Share" spans two
# fields before the sizes ("//nas/My Share 1000 400 600 40% /host/mnt/nas"), and a mount
# point with a space spans two after them. The sizes must still be read from both lines.
mkdir -p "$SANDBOX/spaced-bin"
cat > "$SANDBOX/spaced-bin/df" <<'EOF_DF'
#!/bin/bash
path="${*: -1}"
printf 'Filesystem 1-blocks Used Available Capacity Mounted on\n'
case "$path" in
  */mnt/nas) printf '//nas/My Share 1000 400 600 40%% %s\n' "$path" ;;
  *) printf '/dev/sdb1 2000 500 1500 25%% %s\n' "$path" ;;
esac
EOF_DF
printf '#!/bin/sh\nexit 0\n' > "$SANDBOX/spaced-bin/mountpoint"
chmod +x "$SANDBOX/spaced-bin/df" "$SANDBOX/spaced-bin/mountpoint"
SPACED_MOUNTS="$SANDBOX/spaced-mounts"
printf '%s\n' '//nas/My\040Share /mnt/nas cifs rw,relatime 0 0' '/dev/sdb1 /media/user/My\040Passport ext4 rw 0 0' > "$SPACED_MOUNTS"
output="$(PATH="$SANDBOX/spaced-bin:$PATH" collect_filesystems "$SPACED_MOUNTS" "$HOST" | jq -cs .)"
if [[ "$(jq -c '.[] | select(.mount == "/mnt/nas") | [.fs, .size, .used, .available, .use]' <<< "$output")" == '["//nas/My Share",1000,400,600,40]' ]] \
  && [[ "$(jq -c '.[] | select(.mount == "/media/user/My Passport") | [.fs, .size, .use]' <<< "$output")" == '["/dev/sdb1",2000,25]' ]]; then
  pass "a share whose df source contains a space is reported with its sizes"
else
  fail "a share whose df source contains a space is reported with its sizes"
  printf '  got: %s\n' "$output"
fi

# The storage fallback takes the source from df itself, spaces included.
fallback="$(PATH="$SANDBOX/spaced-bin:$PATH" STORAGE_DIR="$HOST/mnt/nas" storage_fallback_filesystem)"
if [[ "$(jq -c '[.fs, .size, .used, .available, .use]' <<< "$fallback" 2>/dev/null)" == '["//nas/My Share",1000,400,600,40]' ]]; then
  pass "the storage fallback keeps a source with a space and its sizes"
else
  fail "the storage fallback keeps a source with a space and its sizes"
  printf '  got: %s\n' "$fallback"
fi

# --- Case 5: a full cycle writes a parseable document with both sections.
cat > "$SANDBOX/bin/lsblk" <<'EOF'
#!/bin/bash
printf '{"blockdevices":[{"name":"sda","size":1000204886016,"type":"disk"}]}\n'
EOF
chmod +x "$SANDBOX/bin/lsblk"
OUT="$SANDBOX/nomad-disk-info.json"
if PATH="$SANDBOX/bin:$PATH" DF_TIMEOUT=1 OUTPUT_FILE="$OUT" MOUNTS_FILE="$MOUNTS" HOST_ROOT="$HOST" collect_once > /dev/null 2>&1 \
  && jq -e . "$OUT" > /dev/null 2>&1 \
  && [[ "$(jq -r '.diskLayout.blockdevices[0].name' "$OUT")" == 'sda' ]] \
  && [[ "$(jq -r '.fsSize | length' "$OUT")" == '4' ]] \
  && [[ ! -e "$OUT.tmp" ]]; then
  pass "a collection cycle writes a valid document atomically"
else
  fail "a collection cycle writes a valid document atomically"
  cat "$OUT" 2>/dev/null
fi

# --- Case 6: when lsblk emits garbage the cycle falls back to an empty device list.
cat > "$SANDBOX/bin/lsblk" <<'EOF'
#!/bin/bash
printf 'lsblk: not json\n'
EOF
if PATH="$SANDBOX/bin:$PATH" DF_TIMEOUT=1 OUTPUT_FILE="$OUT" MOUNTS_FILE="$MOUNTS" HOST_ROOT="$HOST" collect_once > /dev/null 2>&1 \
  && [[ "$(jq -c '.diskLayout' "$OUT")" == '{"blockdevices":[]}' ]]; then
  pass "invalid lsblk output falls back to an empty device list"
else
  fail "invalid lsblk output falls back to an empty device list"
  cat "$OUT" 2>/dev/null
fi

finish
