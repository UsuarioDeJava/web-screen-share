#!/bin/sh
set -e

export DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"

# Certificado próprio largado na pasta de dados (ex.: gerado com `tailscale cert`):
# o primeiro par NOME.crt + NOME.key cuja chave confere com o certificado é usado.
find_custom_cert() {
  for crt in "$DATA_DIR"/*.crt; do
    [ -f "$crt" ] || continue
    [ "$(basename "$crt")" = "selfsigned.crt" ] && continue
    key="${crt%.crt}.key"
    if [ ! -f "$key" ]; then
      echo "AVISO: achei $(basename "$crt"), mas não $(basename "$key") do lado; ignorando." >&2
      continue
    fi
    cert_pub="$(openssl x509 -noout -pubkey -in "$crt" 2>/dev/null || true)"
    key_pub="$(openssl pkey -pubout -in "$key" 2>/dev/null || true)"
    if [ -z "$cert_pub" ] || [ "$cert_pub" != "$key_pub" ]; then
      echo "AVISO: $(basename "$crt") e $(basename "$key") não formam um par válido; ignorando." >&2
      continue
    fi
    echo "$crt"
    return 0
  done
  return 1
}

# getDisplayMedia só funciona em "contexto seguro". Rodando num container (fora
# do PC que transmite), a página do transmissor não é mais "localhost" pra
# quem abre no navegador, então sem HTTPS a captura de tela nem começa. Por
# isso, diferente do start.sh (que só usa HTTPS se achar o Tailscale), aqui a
# imagem sempre sobe em HTTPS: com TLS_CERT/TLS_KEY se definidos, senão com um
# certificado deixado na pasta de dados, senão com um autoassinado gerado aqui.
if [ -z "$TLS_CERT" ] || [ -z "$TLS_KEY" ] || [ ! -f "$TLS_CERT" ] || [ ! -f "$TLS_KEY" ]; then
  if CUSTOM_CERT="$(find_custom_cert)"; then
    export TLS_CERT="$CUSTOM_CERT"
    export TLS_KEY="${CUSTOM_CERT%.crt}.key"
  fi
fi

if [ -z "$TLS_CERT" ] || [ -z "$TLS_KEY" ] || [ ! -f "$TLS_CERT" ] || [ ! -f "$TLS_KEY" ]; then
  if [ ! -f "$DATA_DIR/selfsigned.crt" ] || [ ! -f "$DATA_DIR/selfsigned.key" ]; then
    echo "Gerando certificado HTTPS autoassinado (só acontece uma vez, fica em /data)..."
    openssl req -x509 -newkey rsa:2048 -nodes \
      -keyout "$DATA_DIR/selfsigned.key" \
      -out "$DATA_DIR/selfsigned.crt" \
      -days 3650 \
      -subj "/CN=web-screen-share" \
      -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
  fi
  export TLS_CERT="$DATA_DIR/selfsigned.crt"
  export TLS_KEY="$DATA_DIR/selfsigned.key"
  echo "Usando certificado autoassinado — o navegador vai mostrar um aviso de"
  echo "segurança na primeira visita (normal, clique em avançar/continuar)."
  echo "Pra evitar o aviso, coloque um certificado de verdade (NOME.crt + NOME.key,"
  echo "ex.: gerado com 'tailscale cert') na pasta de dados e reinicie — veja o README."
else
  echo "Usando o certificado $(basename "$TLS_CERT")"
  echo "  válido para: $(openssl x509 -noout -ext subjectAltName -in "$TLS_CERT" 2>/dev/null | tail -n +2 | sed 's/DNS://g; s/^ *//')"
  echo "  expira em:   $(openssl x509 -noout -enddate -in "$TLS_CERT" | cut -d= -f2)"
  if ! openssl x509 -noout -checkend 0 -in "$TLS_CERT" > /dev/null; then
    echo "AVISO: esse certificado já expirou. Gere de novo (ex.: 'tailscale cert') e reinicie."
  elif ! openssl x509 -noout -checkend 2592000 -in "$TLS_CERT" > /dev/null; then
    echo "AVISO: esse certificado expira em menos de 30 dias. Gere de novo e reinicie."
  fi
fi

# TURN embutido (coturn): quando a conexão direta entre dois navegadores falha, o
# vídeo passa por aqui, e é também por onde o OBS manda a transmissão. Por TCP ele é
# alcançado pela porta do site (o Node repassa as conexões TURN); por UDP, pela porta
# 3478 do container (publicada como 3000/udp). Só retransmite UDP e só pra
# 127.0.0.1, sem servir de ponte pra rede local nem pra internet. O aviso do coturn
# sobre allow-loopback-peers não se aplica: por UDP, em 127.0.0.1 só há as próprias
# alocações e o MediaMTX. Retransmissão TCP (RFC 6062) fica desligada: com ela, quem
# pega credenciais na página alcançaria os serviços TCP internos (API do MediaMTX).
if [ ! -s "$DATA_DIR/turn-secret" ]; then
  (umask 077 && openssl rand -hex 32 > "$DATA_DIR/turn-secret")
fi
export LOCAL_TURN_SECRET="$(cat "$DATA_DIR/turn-secret")"
export LOCAL_TURN_PORT="${LOCAL_TURN_PORT:-3478}"

TURN_CONF="$(mktemp)"
# Validação estrita impede injeção de diretivas pelas variáveis de configuração.
# mktemp cria o arquivo privado; ele contém o segredo e não deve ir para os logs.
node server/turn-config.js > "$TURN_CONF"
turnserver -c "$TURN_CONF" >> /tmp/turnserver.log 2>&1 &

# MediaMTX: recebe a transmissão do OBS (WHIP) e repassa pra quem assiste (WHEP).
# Só escuta em 127.0.0.1: o HTTP passa pelo Node e a mídia chega pelo TURN, então ele
# anuncia apenas 127.0.0.1:8189 como endereço. Os outros protocolos ficam desligados.
# A API (que muda a configuração e pode rodar comandos) exige uma senha gerada a
# cada início, que só o Node conhece; publicar e assistir só nos caminhos obs_*, pub_* e
# dos bots (bot_* transmissão, botv_* voz).
MTX_API_PASS="$(openssl rand -hex 24)"
MTX_CONF="$(mktemp)"
# Opcional: UDP direto ao MediaMTX. O padrão continua restrito ao loopback/TURN.
# Aceita um IP ou nome DNS, nunca texto YAML arbitrário vindo do ambiente.
MTX_UDP_ADDRESS=127.0.0.1:8189
MTX_HOSTS='[127.0.0.1]'
if [ -n "${MEDIAMTX_PUBLIC_HOST:-}" ]; then
  case "$MEDIAMTX_PUBLIC_HOST" in
    *[!a-zA-Z0-9.:-]*) echo "MEDIAMTX_PUBLIC_HOST inválido: use IP ou nome DNS sem porta." >&2; exit 1 ;;
    *:*) if ! node -e 'process.exit(require("node:net").isIP(process.env.MEDIAMTX_PUBLIC_HOST) === 6 ? 0 : 1)'; then
      echo "MEDIAMTX_PUBLIC_HOST não aceita porta: use IP ou nome DNS." >&2; exit 1
    fi ;;
  esac
  MTX_UDP_ADDRESS=0.0.0.0:8189
  MTX_HOSTS="[127.0.0.1, \"$MEDIAMTX_PUBLIC_HOST\"]"
fi
# Replay pelo servidor: o MediaMTX guarda os últimos minutos das transmissões com replay
# ligado, na memória (/dev/shm). O compose reserva 2 GB para ela (shm_size no serviço).
# Também vale como variável de ambiente (SHM_SIZE ou shm_size, ex.: 2gb): o Docker não lê a
# variável, mas com o contêiner privilegiado o app aumenta a /dev/shm daqui de dentro. Com a
# /dev/shm pequena do Docker (64 MB), o replay vai para o disco do container, com um aviso.
shm_kb() { df -Pk /dev/shm 2>/dev/null | awk 'NR==2 {print $2}'; }
REPLAY_DIR="${REPLAY_DIR:-}"
if [ -z "$REPLAY_DIR" ]; then
  SHM_KB="$(shm_kb)"
  SHM_WANT="${SHM_SIZE:-${shm_size:-}}"
  if [ -n "$SHM_WANT" ]; then
    # 2gb, 512mb, 4G... no formato do mount: 2g, 512m, 4g.
    SHM_OPT="$(printf '%s' "$SHM_WANT" | tr 'A-Z' 'a-z' | sed 's/b$//')"
    case "$SHM_OPT" in
      ''|*[!0-9kmg]*|[!0-9]*)
        echo "AVISO: SHM_SIZE inválido ($SHM_WANT); use, por exemplo, 2gb." ;;
      *)
        if mount -o "remount,size=$SHM_OPT" /dev/shm 2>/dev/null; then
          SHM_KB="$(shm_kb)"
          echo "A /dev/shm agora tem $(( ${SHM_KB:-0} / 1024 )) MB, pelo SHM_SIZE=$SHM_WANT."
        else
          echo "AVISO: SHM_SIZE=$SHM_WANT só funciona com o contêiner privilegiado; sem isso, use 'shm_size: 2gb' no serviço do compose."
        fi ;;
    esac
  fi
  if [ -n "$SHM_KB" ] && [ "$SHM_KB" -ge 1048576 ]; then
    REPLAY_DIR=/dev/shm/wss-replay
  else
    REPLAY_DIR=/tmp/wss-replay
    echo "AVISO: a /dev/shm tem só $(( ${SHM_KB:-0} / 1024 )) MB; o replay vai para o disco do container."
    echo "Para guardar na memória, adicione 'shm_size: 2gb' ao serviço no compose, no mesmo nível de 'image'."
  fi
fi
# O servidor diz no teste de conexão se o replay está na memória ou no disco.
export REPLAY_DIR
mkdir -p "$REPLAY_DIR"
# logLevel info: registra quando cada transmissão do OBS conecta e por que ela caiu.
cat > "$MTX_CONF" <<EOF
logLevel: info
logDestinations: [stdout]
authMethod: internal
authInternalUsers:
  - user: any
    pass:
    ips: ["127.0.0.1"]
    permissions:
      - action: publish
        path: ~^(obs_|pub_|bot_|botv_)
      - action: read
        path: ~^(obs_|pub_|bot_|botv_)
  - user: web-screen-share
    pass: $MTX_API_PASS
    ips: ["127.0.0.1"]
    permissions:
      - action: api
      - action: playback
api: true
apiAddress: 127.0.0.1:9997
metrics: false
pprof: false
playback: true
playbackAddress: 127.0.0.1:9996
rtsp: false
rtmp: false
hls: false
srt: false
moq: false
webrtc: true
webrtcAddress: 127.0.0.1:8889
webrtcLocalUDPAddress: $MTX_UDP_ADDRESS
webrtcLocalTCPAddress: ""
webrtcIPsFromInterfaces: false
webrtcAdditionalHosts: $MTX_HOSTS
pathDefaults:
  recordPath: $REPLAY_DIR/%path/%Y-%m-%d_%H-%M-%S-%f
  recordFormat: fmp4
  recordPartDuration: 1s
  recordSegmentDuration: 10s
  recordDeleteAfter: 6m
paths:
  all_others:
EOF
mediamtx "$MTX_CONF" &
export MEDIAMTX_WEBRTC_URL=http://127.0.0.1:8889
export MEDIAMTX_API_URL=http://127.0.0.1:9997
export MEDIAMTX_PLAYBACK_URL=http://127.0.0.1:9996
export MEDIAMTX_API_AUTH="web-screen-share:$MTX_API_PASS"

export IN_CONTAINER=1
export CHAT_FILE="${CHAT_FILE:-$DATA_DIR/chat.json}"
exec node server/index.js
