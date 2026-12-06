#!/bin/sh
set -eu

DATA_DIR="${KORTEX_DATA_DIR:-${OMUSUBI_DATA_DIR:-/data}}"
BACKUP_DIR="${DATA_DIR}/backups"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
MIN_KEEP="${BACKUP_MIN_KEEP:-3}"
ZSTD_THREADS="${BACKUP_ZSTD_THREADS:-2}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_SQLITE="${BACKUP_DIR}/.db-${STAMP}.sqlite"
TMP_TAR="${BACKUP_DIR}/.kortex-full-${STAMP}.tar"
TMP_ARCHIVE="${BACKUP_DIR}/.kortex-full-${STAMP}.tar.zst"
ARCHIVE="${BACKUP_DIR}/kortex-full-${STAMP}.tar.zst"

cleanup() {
  rm -f "${TMP_SQLITE}" "${TMP_TAR}" "${TMP_ARCHIVE}"
}
trap cleanup EXIT INT TERM

mkdir -p "${BACKUP_DIR}"

DB_FILE=""
if [ -f "${DATA_DIR}/kortex.sqlite" ]; then
  DB_FILE="${DATA_DIR}/kortex.sqlite"
elif [ -f "${DATA_DIR}/omusubi.sqlite" ]; then
  DB_FILE="${DATA_DIR}/omusubi.sqlite"
fi

if [ -z "${DB_FILE}" ]; then
  echo "[Kortex Backup] Nenhum banco SQLite encontrado em ${DATA_DIR}; pulando."
  exit 0
fi

# 1. Consistent online snapshot using SQLite VACUUM INTO with busy timeout
sqlite3 "${DB_FILE}" "PRAGMA busy_timeout=30000; VACUUM INTO '${TMP_SQLITE}';"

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
mv "${TMP_ARCHIVE}" "${ARCHIVE}"

rm -f "${TMP_SQLITE}" "${TMP_TAR}"
date +%s > /tmp/last-backup-ok 2>/dev/null || true
echo "[Kortex Backup] Snapshot verificado e salvo em ${ARCHIVE}"

# 3b. Optional offsite sync via rclone (mounted read-only at /config/rclone.conf, outside /data)
if [ -n "${BACKUP_RCLONE_REMOTE:-}" ] && command -v rclone >/dev/null 2>&1; then
  RCLONE_CFG="${RCLONE_CONFIG:-/config/rclone.conf}"
  if [ -f "${RCLONE_CFG}" ]; then
    if rclone --config "${RCLONE_CFG}" copy "${ARCHIVE}" "${BACKUP_RCLONE_REMOTE}" --transfers=1 --retries=3 --contimeout=30s --timeout=5m; then
      echo "[Kortex Backup] Snapshot enviado para offsite (${BACKUP_RCLONE_REMOTE})"
    else
      echo "[Kortex Backup] AVISO: falha no upload offsite para ${BACKUP_RCLONE_REMOTE} (backup local preservado)" >&2
    fi
  else
    echo "[Kortex Backup] AVISO: BACKUP_RCLONE_REMOTE definido, mas ${RCLONE_CFG} não encontrado." >&2
  fi
fi

# 4. Prune old archives while ALWAYS keeping at least the latest MIN_KEEP snapshots
COUNT=0
for f in $(ls -1t "${BACKUP_DIR}"/kortex-full-*.tar.zst "${BACKUP_DIR}"/omusubi-full-*.tar.zst 2>/dev/null || true); do
  COUNT=$((COUNT + 1))
  if [ "${COUNT}" -le "${MIN_KEEP}" ]; then
    continue
  fi
  if [ -n "$(find "${f}" -mtime +"${RETENTION_DAYS}" 2>/dev/null || true)" ]; then
    rm -f "${f}"
  fi
done

# 5. Also cap manual SQLite snapshots created via UI/API (keep newest 10)
MANUAL_COUNT=0
for f in $(ls -1t "${BACKUP_DIR}"/kortex-backup-*.sqlite "${BACKUP_DIR}"/omusubi-backup-*.sqlite 2>/dev/null || true); do
  MANUAL_COUNT=$((MANUAL_COUNT + 1))
  if [ "${MANUAL_COUNT}" -gt 10 ]; then
    rm -f "${f}"
  fi
done
