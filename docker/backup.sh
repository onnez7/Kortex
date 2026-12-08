#!/bin/sh
set -eu

DATA_DIR="${KORTEX_DATA_DIR:-${OMUSUBI_DATA_DIR:-/data}}"
BACKUP_DIR="${DATA_DIR}/backups"

parse_uint() {
  raw="$1"
  fallback="$2"
  min_val="$3"
  case "${raw}" in
    ''|*[!0-9]*)
      printf '%s' "${fallback}"
      ;;
    *)
      if [ "${raw}" -lt "${min_val}" ]; then
        printf '%s' "${min_val}"
      else
        printf '%s' "${raw}"
      fi
      ;;
  esac
}

RETENTION_DAYS="$(parse_uint "${BACKUP_RETENTION_DAYS:-14}" 14 1)"
MIN_KEEP="$(parse_uint "${BACKUP_MIN_KEEP:-3}" 3 1)"
ZSTD_THREADS="$(parse_uint "${BACKUP_ZSTD_THREADS:-2}" 2 1)"

mkdir -p "${BACKUP_DIR}"

LOCK_DIR="${BACKUP_DIR}/.kortex-backup.lock"
if ! mkdir "${LOCK_DIR}" 2>/dev/null; then
  # Break stale lock older than 6 hours (e.g. abrupt SIGKILL/power loss)
  if [ -n "$(find "${LOCK_DIR}" -maxdepth 0 -mmin +360 2>/dev/null || true)" ]; then
    rmdir "${LOCK_DIR}" 2>/dev/null || true
    mkdir "${LOCK_DIR}" 2>/dev/null || {
      echo "[Kortex Backup] Outro backup já está em execução; abortando." >&2
      exit 1
    }
  else
    echo "[Kortex Backup] Outro backup já está em execução; pulando." >&2
    exit 0
  fi
fi

STAMP="$(date +%Y%m%d-%H%M%S)-$$"
TMP_SQLITE="${BACKUP_DIR}/.db-${STAMP}.sqlite"
TMP_TAR="${BACKUP_DIR}/.kortex-full-${STAMP}.tar"
TMP_ARCHIVE="${BACKUP_DIR}/.kortex-full-${STAMP}.tar.zst"
ARCHIVE="${BACKUP_DIR}/kortex-full-$(date +%Y%m%d-%H%M%S).tar.zst"

cleanup() {
  rm -f "${TMP_SQLITE}" "${TMP_TAR}" "${TMP_ARCHIVE}"
  rmdir "${LOCK_DIR}" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Reclaim orphaned temp files older than 24h left by past SIGKILL/OOM events
find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name '.db-*.sqlite' -o -name '.kortex-full-*.tar' -o -name '.kortex-full-*.tar.zst' \) -mtime +0 -delete 2>/dev/null || true

DB_FILE=""
if [ -f "${DATA_DIR}/kortex.sqlite" ]; then
  DB_FILE="${DATA_DIR}/kortex.sqlite"
elif [ -f "${DATA_DIR}/omusubi.sqlite" ]; then
  DB_FILE="${DATA_DIR}/omusubi.sqlite"
fi

if [ -z "${DB_FILE}" ]; then
  echo "[Kortex Backup] Nenhum banco SQLite encontrado em ${DATA_DIR}; pulando."
  date +%s > /tmp/last-backup-ok 2>/dev/null || true
  exit 0
fi

# Escape single quotes in SQLite VACUUM INTO destination path
SQL_ESC_TMP="$(printf '%s' "${TMP_SQLITE}" | sed "s/'/''/g")"

# 1. Consistent online snapshot using SQLite VACUUM INTO with busy timeout
sqlite3 "${DB_FILE}" "PRAGMA busy_timeout=30000; VACUUM INTO '${SQL_ESC_TMP}';"

# 2. Bundle snapshot + media directory (tolerate GNU tar exit 1 when live media mutates, fail on >=2)
if [ -d "${DATA_DIR}/media" ]; then
  tar_rc=0
  tar -cf "${TMP_TAR}" -C "${BACKUP_DIR}" ".db-${STAMP}.sqlite" -C "${DATA_DIR}" media || tar_rc=$?
  if [ "${tar_rc}" -gt 1 ]; then
    exit "${tar_rc}"
  fi
else
  tar -cf "${TMP_TAR}" -C "${BACKUP_DIR}" ".db-${STAMP}.sqlite"
fi

# 3. Compress with bounded threads & verify archive integrity before moving atomically
zstd -q -T"${ZSTD_THREADS}" -o "${TMP_ARCHIVE}" "${TMP_TAR}"
zstd -t -q "${TMP_ARCHIVE}"
mv -f "${TMP_ARCHIVE}" "${ARCHIVE}"

rm -f "${TMP_SQLITE}" "${TMP_TAR}"
echo "[Kortex Backup] Snapshot verificado e salvo em ${ARCHIVE}"

# 3b. Optional offsite sync via rclone (mounted read-only at /config/rclone.conf, outside /data)
RCLONE_FAILED=0
if [ -n "${BACKUP_RCLONE_REMOTE:-}" ] && command -v rclone >/dev/null 2>&1; then
  RCLONE_CFG="${RCLONE_CONFIG:-/config/rclone.conf}"
  if [ -f "${RCLONE_CFG}" ]; then
    if rclone --config "${RCLONE_CFG}" copy "${ARCHIVE}" "${BACKUP_RCLONE_REMOTE}" --transfers=1 --retries=3 --contimeout=30s --timeout=5m; then
      echo "[Kortex Backup] Snapshot enviado para offsite (${BACKUP_RCLONE_REMOTE})"
    else
      RCLONE_FAILED=1
      echo "[Kortex Backup] AVISO: falha no upload offsite para ${BACKUP_RCLONE_REMOTE} (backup local preservado)" >&2
    fi
  else
    RCLONE_FAILED=1
    echo "[Kortex Backup] AVISO: BACKUP_RCLONE_REMOTE definido, mas ${RCLONE_CFG} não encontrado." >&2
  fi
fi

# 4. Prune old archives safely (newline-delimited, no glob/whitespace splitting) keeping newest MIN_KEEP
COUNT=0
while IFS= read -r f; do
  [ -n "${f}" ] || continue
  [ -f "${f}" ] || continue
  COUNT=$((COUNT + 1))
  if [ "${COUNT}" -le "${MIN_KEEP}" ]; then
    continue
  fi
  if [ -n "$(find "${f}" -maxdepth 0 -mtime +"${RETENTION_DAYS}" 2>/dev/null || true)" ]; then
    rm -f "${f}"
  fi
done <<EOF
$(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'kortex-full-*.tar.zst' -o -name 'omusubi-full-*.tar.zst' \) -exec stat -c '%Y %n' {} + 2>/dev/null | sort -rn | cut -d' ' -f2-)
EOF

# 5. Also cap manual SQLite snapshots created via UI/API (keep newest 10)
MANUAL_COUNT=0
while IFS= read -r f; do
  [ -n "${f}" ] || continue
  [ -f "${f}" ] || continue
  MANUAL_COUNT=$((MANUAL_COUNT + 1))
  if [ "${MANUAL_COUNT}" -gt 10 ]; then
    rm -f "${f}"
  fi
done <<EOF
$(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'kortex-backup-*.sqlite' -o -name 'omusubi-backup-*.sqlite' \) -exec stat -c '%Y %n' {} + 2>/dev/null | sort -rn | cut -d' ' -f2-)
EOF

if [ "${RCLONE_FAILED}" -ne 0 ] && [ "${BACKUP_RCLONE_STRICT:-false}" = "true" ]; then
  rm -f /tmp/last-backup-ok
  exit 1
fi

date +%s > /tmp/last-backup-ok 2>/dev/null || true
