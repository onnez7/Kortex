#!/bin/sh
set -eu

DATA_DIR="${KORTEX_DATA_DIR:-${OMUSUBI_DATA_DIR:-/data}}"
BACKUP_DIR="${DATA_DIR}/backups"
RAW_INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
case "${RAW_INTERVAL}" in
  ''|*[!0-9]*)
    INTERVAL=86400
    ;;
  *)
    INTERVAL="${RAW_INTERVAL}"
    if [ "${INTERVAL}" -lt 60 ]; then
      INTERVAL=60
    fi
    ;;
esac

SLEEP_PID=""
BACKUP_PID=""
STOPPED=0

handle_stop() {
  STOPPED=1
  if [ -n "${BACKUP_PID}" ]; then
    kill -TERM "${BACKUP_PID}" 2>/dev/null || true
  fi
  if [ -n "${SLEEP_PID}" ]; then
    kill -TERM "${SLEEP_PID}" 2>/dev/null || true
  fi
}

trap handle_stop INT TERM

run_backup_once() {
  /usr/local/bin/kortex-backup &
  BACKUP_PID=$!
  rc=0
  wait "${BACKUP_PID}" || rc=$?
  BACKUP_PID=""
  if [ "${rc}" -ne 0 ]; then
    rm -f /tmp/last-backup-ok
    if [ "${STOPPED}" -eq 0 ]; then
      echo "[Kortex Backup] AVISO: execução retornou erro (rc=${rc}); próximo ciclo em ${INTERVAL}s." >&2
    fi
  fi
}

# Seed healthcheck freshness from existing latest snapshot if it is younger than INTERVAL;
# otherwise run an immediate startup backup (unless BACKUP_ON_STARTUP=false).
rm -f /tmp/last-backup-ok
LATEST_TS=0
if [ -d "${BACKUP_DIR}" ]; then
  for candidate in "${BACKUP_DIR}"/kortex-full-*.tar.zst "${BACKUP_DIR}"/omusubi-full-*.tar.zst; do
    [ -f "${candidate}" ] || continue
    mtime="$(stat -c %Y "${candidate}" 2>/dev/null || echo 0)"
    case "${mtime}" in
      ''|*[!0-9]*) mtime=0 ;;
    esac
    if [ "${mtime}" -gt "${LATEST_TS}" ]; then
      LATEST_TS="${mtime}"
    fi
  done
fi

NOW_TS="$(date +%s)"
if [ "${LATEST_TS}" -gt 0 ] && [ $((NOW_TS - LATEST_TS)) -lt "${INTERVAL}" ]; then
  printf '%s\n' "${LATEST_TS}" > /tmp/last-backup-ok
  echo "[Kortex Backup] Snapshot recente detectado ($((NOW_TS - LATEST_TS))s atrás); próximo ciclo em ${INTERVAL}s."
elif [ "${BACKUP_ON_STARTUP:-true}" != "false" ]; then
  echo "[Kortex Backup] Nenhum snapshot recente; executando backup inicial..."
  run_backup_once
fi

while [ "${STOPPED}" -eq 0 ]; do
  sleep "${INTERVAL}" &
  SLEEP_PID=$!
  wait "${SLEEP_PID}" || true
  SLEEP_PID=""
  if [ "${STOPPED}" -ne 0 ]; then
    break
  fi
  run_backup_once
done
