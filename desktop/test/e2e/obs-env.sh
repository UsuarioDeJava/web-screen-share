#!/bin/sh
# Sobe o MediaMTX e o servidor da sala (porta 3002) com a transmissão pelo OBS ligada, pros
# testes. O MediaMTX fica em bin/mediamtx (veja o LEIAME) ou em WSS_MEDIAMTX.
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=${WSS_REPO:-$(cd "$HERE/../../.." && pwd)}
MTX=${WSS_MEDIAMTX:-$HERE/bin/mediamtx}
OUT=${WSS_E2E_OUT:-/tmp/wss-e2e}
mkdir -p "$OUT"
pkill -x mediamtx; pkill -f "^node server/index.js"; sleep 0.5
(setsid nohup "$MTX" "$HERE/mtx-test.yml" > "$OUT/mtx.log" 2>&1 &)
cd "$REPO"
(ACCOUNTS=${WSS_ACCOUNTS:-} DATA_DIR=${WSS_DATA_DIR:-$OUT/data} PORT=3002 MEDIAMTX_WEBRTC_URL=http://127.0.0.1:8889 MEDIAMTX_API_URL=http://127.0.0.1:9997 MEDIAMTX_PLAYBACK_URL=http://127.0.0.1:9996 MEDIAMTX_API_AUTH=web-screen-share:testpass LOCAL_TURN_SECRET=test setsid nohup node server/index.js > "$OUT/server.log" 2>&1 &)
for i in $(seq 1 30); do grep -q "Transmissão pelo OBS ativa\|AVISO: o servidor de mídia" "$OUT/server.log" 2>/dev/null && break; sleep 0.5; done
