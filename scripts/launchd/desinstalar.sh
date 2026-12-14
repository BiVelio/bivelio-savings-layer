#!/bin/bash
# Quita el LaunchAgent del espía del anillo 2. Idempotente: si no está, no
# falla. NO borra capturas ni espia.log (~/.bvsala-f0 no se toca).
#
#   scripts/launchd/desinstalar.sh
#
# Entorno: BVSALA_ESPIA_LABEL (por defecto com.bivelio.bvsala-espia),
#          BVSALA_ESPIA_SIN_CARGAR=1 (no llama a launchctl).
set -euo pipefail

LABEL="${BVSALA_ESPIA_LABEL:-com.bivelio.bvsala-espia}"
[[ "$LABEL" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "[espia-launchd] ERROR: etiqueta inválida: $LABEL" >&2; exit 1; }
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DIR_ESPIA="$HOME/.bvsala/espia"
DOMINIO="gui/$(id -u)"

di() { printf '[espia-launchd] %s\n' "$*"; }
cargado() { launchctl print "$DOMINIO/$LABEL" >/dev/null 2>&1; }

if [[ -z "${BVSALA_ESPIA_SIN_CARGAR:-}" ]]; then
  if cargado; then
    launchctl bootout "$DOMINIO/$LABEL" >/dev/null 2>&1 || true
    for _ in $(seq 1 50); do cargado || break; sleep 0.2; done
    if cargado; then
      echo "[espia-launchd] ERROR: launchd no suelta $LABEL" >&2
      exit 1
    fi
    di "descargado: $LABEL (el espía que vigilaba está parado)"
  else
    di "$LABEL no estaba cargado"
  fi
fi

if [[ -f "$PLIST" ]]; then rm -f "$PLIST"; di "borrado $PLIST"; fi
if [[ -f "$DIR_ESPIA/espia-anthropic.mjs" ]]; then rm -f "$DIR_ESPIA/espia-anthropic.mjs"; di "borrada la copia $DIR_ESPIA/espia-anthropic.mjs"; fi
rm -f "$DIR_ESPIA/.pendiente"
rmdir "$DIR_ESPIA" 2>/dev/null || true
di "hecho. Las capturas y el log de ~/.bvsala-f0 siguen donde estaban."
