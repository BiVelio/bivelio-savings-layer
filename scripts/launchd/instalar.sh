#!/bin/bash
# Instala (o actualiza) el LaunchAgent que vigila el espía del anillo 2.
# Idempotente: ejecutarlo dos veces deja lo mismo; si nada ha cambiado y el
# agente ya está cargado, no lo toca (reiniciarlo corta las sesiones en curso).
# «Nada ha cambiado» se mide contra LO QUE ESTÁ EN MARCHA, no contra el disco:
# desde que se sustituye la copia o el plist hasta que launchd arranca con ellos
# queda la marca ~/.bvsala/espia/.pendiente, y con la marca presente se
# reinicia aunque los ficheros ya coincidan (una pasada anterior con
# BVSALA_ESPIA_SIN_CARGAR, o un reinicio que no llegó a terminar).
#
#   scripts/launchd/instalar.sh
#
# Qué hace:
#   1. copia el espía a ~/.bvsala/espia/ (copia ESTABLE: el árbol de trabajo
#      cambia de rama; el espía solo importa módulos de node, no necesita más);
#   2. deja ~/.bvsala-f0 en 700, y espia.log y las capturas que ya hubiera en
#      600 (solo cambia permisos: no mueve ni borra nada);
#   3. escribe ~/Library/LaunchAgents/<label>.plist desde la plantilla, con la
#      ruta absoluta de node resuelta AHORA (command -v);
#   4. lo carga en launchd (KeepAlive: si el espía muere, vuelve solo).
#
# Entorno (todo opcional):
#   BVSALA_ESPIA_LABEL        etiqueta (por defecto com.bivelio.bvsala-espia)
#   BVSALA_ESPIA_PUERTO       puerto (por defecto 8402)
#   BVSALA_ESPIA_NODE         ruta absoluta de node (por defecto: command -v node)
#   BVSALA_ESPIA_UPSTREAM     upstream del espía; SOLO para pruebas: queda
#                             escrito en el plist
#   BVSALA_ESPIA_SIN_CARGAR=1 escribe los ficheros pero no llama a launchctl
set -euo pipefail
umask 077

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LABEL="${BVSALA_ESPIA_LABEL:-com.bivelio.bvsala-espia}"
PUERTO="${BVSALA_ESPIA_PUERTO:-8402}"
ORIGEN="$AQUI/../espia-anthropic.mjs"
PLANTILLA="$AQUI/com.bivelio.bvsala-espia.plist"
DIR_ESPIA="$HOME/.bvsala/espia"
ESPIA="$DIR_ESPIA/espia-anthropic.mjs"
PENDIENTE="$DIR_ESPIA/.pendiente"
DIR_LOG="$HOME/.bvsala-f0"
LOG="$DIR_LOG/espia.log"
DIR_AGENTES="$HOME/Library/LaunchAgents"
PLIST="$DIR_AGENTES/$LABEL.plist"
DOMINIO="gui/$(id -u)"

di() { printf '[espia-launchd] %s\n' "$*"; }
muere() { printf '[espia-launchd] ERROR: %s\n' "$*" >&2; exit 1; }

[[ "$(uname -s)" == Darwin ]] || muere "launchd solo existe en macOS"
[[ -f "$ORIGEN" ]] || muere "no encuentro el espía en $ORIGEN"
[[ -f "$PLANTILLA" ]] || muere "no encuentro la plantilla $PLANTILLA"
[[ "$PUERTO" =~ ^[0-9]+$ ]] && (( PUERTO >= 1024 && PUERTO <= 65535 )) || muere "puerto inválido: $PUERTO"
[[ "$LABEL" =~ ^[A-Za-z0-9._-]+$ ]] || muere "etiqueta inválida: $LABEL"

NODE="${BVSALA_ESPIA_NODE:-$(command -v node || true)}"
[[ -n "$NODE" && "$NODE" == /* && -x "$NODE" ]] || muere "no encuentro node con ruta absoluta (command -v node → ${NODE:-nada})"
"$NODE" --check "$ORIGEN" || muere "el espía no pasa node --check"
# El espía solo puede importar módulos de node: es lo que permite copiar UN
# fichero. Si un día importa algo relativo, esta instalación lo dice.
# Cuenta también el import dinámico y el de efecto (`import("./x")`, `import "./x"`).
if grep -Eo "(from[[:space:]]+|import[[:space:]]*\(?[[:space:]]*)[\"'][^\"']+[\"']" "$ORIGEN" | grep -Evq "[\"']node:"; then
  muere "el espía importa algo que no es node:* — hay que copiarlo también (revisa instalar.sh)"
fi

# Rutas dentro de un XML: sin caracteres que haya que escapar.
for v in "$HOME" "$NODE" "${BVSALA_ESPIA_UPSTREAM:-}"; do
  case "$v" in *[\<\>\&\"\|]*) muere "ruta con caracteres no admitidos en el plist: $v" ;; esac
done

# 1. La copia estable (escrita entera y movida: launchd nunca ve medio fichero).
mkdir -p "$DIR_ESPIA"
chmod 700 "$DIR_ESPIA"
cambios=0
# La marca va ANTES de sustituir nada y solo se borra tras un bootstrap bueno.
pendiente() { printf '%s\n' "$1" >"$PENDIENTE"; chmod 600 "$PENDIENTE"; }
if ! cmp -s "$ORIGEN" "$ESPIA" 2>/dev/null; then
  pendiente "copia del espía cambiada el $(date -u +%FT%TZ)"
  cp "$ORIGEN" "$ESPIA.tmp.$$"
  chmod 600 "$ESPIA.tmp.$$"
  mv -f "$ESPIA.tmp.$$" "$ESPIA"
  cambios=1
  di "espía copiado a $ESPIA"
fi

# 2. Carpeta de capturas y log, cerrados a otras cuentas.
mkdir -p "$DIR_LOG"
chmod 700 "$DIR_LOG"
[[ -e "$LOG" ]] || : >>"$LOG"
chmod 600 "$LOG"
# Las capturas viejas nacieron con el umask de la shell de su día (644).
find "$DIR_LOG" -maxdepth 1 -type f \( -name 'captura-*.jsonl' -o -name 'espia.log*' \) -perm +077 -exec chmod 600 {} + 2>/dev/null || true

# 3. El plist.
EXTRA=""
if [[ -n "${BVSALA_ESPIA_UPSTREAM:-}" ]]; then
  EXTRA="    <key>BVSALA_ESPIA_UPSTREAM</key>
    <string>${BVSALA_ESPIA_UPSTREAM}</string>"
  di "AVISO: BVSALA_ESPIA_UPSTREAM=${BVSALA_ESPIA_UPSTREAM} queda escrito en el plist (solo para pruebas)"
fi
mkdir -p "$DIR_AGENTES"
TMP="$PLIST.tmp.$$"
trap 'rm -f "$TMP"' EXIT
while IFS= read -r linea || [[ -n "$linea" ]]; do
  if [[ "$linea" == *"@@ENTORNO_EXTRA@@"* ]]; then
    [[ -n "$EXTRA" ]] && printf '%s\n' "$EXTRA"
    continue
  fi
  linea="${linea//@@LABEL@@/$LABEL}"
  linea="${linea//@@NODE@@/$NODE}"
  linea="${linea//@@ESPIA@@/$ESPIA}"
  linea="${linea//@@PUERTO@@/$PUERTO}"
  linea="${linea//@@DIR_ESPIA@@/$DIR_ESPIA}"
  linea="${linea//@@HOME@@/$HOME}"
  linea="${linea//@@LOG@@/$LOG}"
  printf '%s\n' "$linea"
done <"$PLANTILLA" >"$TMP"
grep -q '@@' "$TMP" && muere "quedan marcadores sin sustituir en el plist"
plutil -lint "$TMP" >/dev/null || muere "el plist generado no es válido"
if ! cmp -s "$TMP" "$PLIST" 2>/dev/null; then
  pendiente "plist cambiado el $(date -u +%FT%TZ)"
  chmod 600 "$TMP"
  mv -f "$TMP" "$PLIST"
  cambios=1
  di "plist escrito en $PLIST"
fi
rm -f "$TMP"

if [[ -n "${BVSALA_ESPIA_SIN_CARGAR:-}" ]]; then
  if [[ -e "$PENDIENTE" ]]; then
    di "BVSALA_ESPIA_SIN_CARGAR: ficheros listos, launchd sin tocar. QUEDA PENDIENTE reiniciar el agente: si está cargado sigue con el código anterior hasta la próxima pasada normal de este instalador"
  else
    di "BVSALA_ESPIA_SIN_CARGAR: ficheros listos y sin cambios, launchd sin tocar"
  fi
  exit 0
fi

# 4. Cargar. Si ya está cargado, nada cambió y no hay reinicio pendiente, no se toca.
cargado() { launchctl print "$DOMINIO/$LABEL" >/dev/null 2>&1; }
if cargado; then
  if (( cambios == 0 )) && [[ ! -e "$PENDIENTE" ]]; then
    di "ya instalado y sin cambios: $LABEL sigue como estaba"
    exit 0
  fi
  if (( cambios == 0 )); then
    di "los ficheros ya están al día pero quedó un reinicio pendiente ($(head -n 1 "$PENDIENTE" 2>/dev/null)): reinicio $LABEL (las peticiones en curso por el espía se cortan)"
  else
    di "hay cambios: reinicio $LABEL (las peticiones en curso por el espía se cortan)"
  fi
  launchctl bootout "$DOMINIO/$LABEL" >/dev/null 2>&1 || true
  for _ in $(seq 1 50); do cargado || break; sleep 0.2; done
  cargado && muere "launchd no suelta $LABEL: SIGUE EN MARCHA EL ESPÍA ANTERIOR. Vuelve a ejecutar este instalador en unos segundos (el reinicio queda pendiente y se hará aunque no haya más cambios)"
fi

# Un espía suelto (el nohup de anillo2-ab.zsh) puede tener el puerto: no se
# mata desde aquí. El agente espera y lo releva cuando ese proceso termine.
if command -v lsof >/dev/null 2>&1; then
  ocupa="$(lsof -nP -iTCP:"$PUERTO" -sTCP:LISTEN -t 2>/dev/null | head -n 1 || true)"
  [[ -n "$ocupa" ]] && di "AVISO: el puerto $PUERTO lo tiene ahora el proceso $ocupa (¿un espía suelto?). El agente esperará a que termine; para relevarlo ya: kill $ocupa"
fi

# Solo si alguien lo dejó deshabilitado (un `enable` de más deja una entrada
# permanente en la base de launchd, y no hace falta).
if launchctl print-disabled "$DOMINIO" 2>/dev/null | grep -Fq "\"$LABEL\" => disabled"; then
  launchctl enable "$DOMINIO/$LABEL" >/dev/null 2>&1 || true
fi
launchctl bootstrap "$DOMINIO" "$PLIST" || muere "launchctl bootstrap ha fallado (el reinicio queda pendiente: vuelve a ejecutar este instalador)"
cargado || muere "launchd no tiene $LABEL después de cargarlo (el reinicio queda pendiente: vuelve a ejecutar este instalador)"
rm -f "$PENDIENTE"
di "cargado: $LABEL → 127.0.0.1:$PUERTO, log en $LOG"
di "estado:  launchctl print $DOMINIO/$LABEL | head -n 20"
