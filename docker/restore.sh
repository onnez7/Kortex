#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Uso: kortex-restore <caminho-do-backup.tar.zst> [DATA_DIR]"
  echo "IMPORTANTE: Pare o container kortex-server antes de restaurar o banco."
  exit 1
fi

ARCHIVE="$1"
DATA_DIR="${2:-${KORTEX_DATA_DIR:-${OMUSUBI_DATA_DIR:-/data}}}"

if [ ! -f "${ARCHIVE}" ]; then
  echo "[Kortex Restore] Arquivo não encontrado: ${ARCHIVE}" >&2
  exit 1
fi

mkdir -p "${DATA_DIR}"
DATA_DIR="$(cd "${DATA_DIR}" && pwd)"

echo "[Kortex Restore] Verificando integridade e segurança de ${ARCHIVE}..."
zstd -t -q "${ARCHIVE}"

# Reject symlinks, hardlinks, device nodes, FIFOs, absolute paths, and `..` traversal before extraction
if zstd -dc "${ARCHIVE}" | tar -tvf - | grep -Eq '^[lhbcp]'; then
  echo "[Kortex Restore] ERRO DE SEGURANÇA: o backup contém symlinks, hardlinks ou arquivos especiais." >&2
  exit 1
fi
if zstd -dc "${ARCHIVE}" | tar -tf - | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  echo "[Kortex Restore] ERRO DE SEGURANÇA: o backup contém caminhos absolutos ou '..'." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d "${DATA_DIR}/.restore-XXXXXX")"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

zstd -dc "${ARCHIVE}" | tar --no-same-owner --no-same-permissions -xf - -C "${TMP_DIR}"

# Double-check no symlinks appeared inside extracted tree
if [ -n "$(find "${TMP_DIR}" -type l 2>/dev/null || true)" ]; then
  echo "[Kortex Restore] ERRO DE SEGURANÇA: symlink detectado após extração." >&2
  exit 1
fi

RESTORED_DB="$(find "${TMP_DIR}" -maxdepth 1 -type f -name "*.sqlite" | head -n 1 || true)"
if [ -z "${RESTORED_DB}" ]; then
  echo "[Kortex Restore] Nenhum arquivo .sqlite encontrado dentro do backup!" >&2
  exit 1
fi

QC="$(sqlite3 "${RESTORED_DB}" "PRAGMA quick_check;" 2>/dev/null || true)"
if [ "${QC}" != "ok" ]; then
  echo "[Kortex Restore] ERRO: PRAGMA quick_check falhou no banco do backup (${QC})." >&2
  exit 1
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET_DB="${DATA_DIR}/kortex.sqlite"
if [ ! -f "${TARGET_DB}" ] && [ -f "${DATA_DIR}/omusubi.sqlite" ]; then
  TARGET_DB="${DATA_DIR}/omusubi.sqlite"
fi

if [ -f "${TARGET_DB}" ]; then
  PRE_RESTORE="${TARGET_DB}.pre-restore-${STAMP}"
  SQL_ESC_PRE="$(printf '%s' "${PRE_RESTORE}" | sed "s/'/''/g")"
  # Prefer VACUUM INTO to capture any uncheckpointed WAL transactions cleanly
  if ! sqlite3 "${TARGET_DB}" "PRAGMA busy_timeout=10000; VACUUM INTO '${SQL_ESC_PRE}';" 2>/dev/null; then
    cp -p "${TARGET_DB}" "${PRE_RESTORE}"
    [ -f "${TARGET_DB}-wal" ] && cp -p "${TARGET_DB}-wal" "${PRE_RESTORE}-wal" || true
    [ -f "${TARGET_DB}-shm" ] && cp -p "${TARGET_DB}-shm" "${PRE_RESTORE}-shm" || true
  fi
  rm -f "${TARGET_DB}-wal" "${TARGET_DB}-shm"
  echo "[Kortex Restore] Cópia de segurança anterior salva em ${PRE_RESTORE}"
fi

# Atomic replacement (TMP_DIR lives inside DATA_DIR on the same filesystem)
mv -f "${RESTORED_DB}" "${TARGET_DB}"

if [ -d "${TMP_DIR}/media" ]; then
  mkdir -p "${DATA_DIR}/media"
  # Copy regular files/directories only (no symlinks)
  (cd "${TMP_DIR}/media" && find . -type d -exec mkdir -p "${DATA_DIR}/media/{}" \; && find . -type f -exec cp -p {} "${DATA_DIR}/media/{}" \;)
fi

echo "[Kortex Restore] Restauração concluída em ${DATA_DIR} (${TARGET_DB})."
echo "[Kortex Restore] Reinicie o container kortex-server para carregar os dados."
