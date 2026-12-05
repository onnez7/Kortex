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

echo "[Kortex Restore] Verificando integridade de ${ARCHIVE}..."
zstd -t -q "${ARCHIVE}"

TMP_DIR="$(mktemp -d "${DATA_DIR}/.restore-XXXXXX")"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT INT TERM

zstd -dc "${ARCHIVE}" | tar -xf - -C "${TMP_DIR}"

RESTORED_DB="$(find "${TMP_DIR}" -maxdepth 1 -type f -name "*.sqlite" | head -n 1 || true)"
if [ -z "${RESTORED_DB}" ]; then
  echo "[Kortex Restore] Nenhum arquivo .sqlite encontrado dentro do backup!" >&2
  exit 1
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET_DB="${DATA_DIR}/kortex.sqlite"
if [ ! -f "${TARGET_DB}" ] && [ -f "${DATA_DIR}/omusubi.sqlite" ]; then
  TARGET_DB="${DATA_DIR}/omusubi.sqlite"
fi

if [ -f "${TARGET_DB}" ]; then
  cp "${TARGET_DB}" "${TARGET_DB}.pre-restore-${STAMP}"
  rm -f "${TARGET_DB}-wal" "${TARGET_DB}-shm"
  echo "[Kortex Restore] Cópia de segurança anterior salva em ${TARGET_DB}.pre-restore-${STAMP}"
fi

cp "${RESTORED_DB}" "${TARGET_DB}"

if [ -d "${TMP_DIR}/media" ]; then
  mkdir -p "${DATA_DIR}/media"
  cp -a "${TMP_DIR}/media/." "${DATA_DIR}/media/"
fi

echo "[Kortex Restore] Restauração concluída em ${DATA_DIR} (${TARGET_DB})."
echo "[Kortex Restore] Reinicie o container kortex-server para carregar os dados."
