#!/bin/sh
# Compila o MediaMTX com o ajuste do Web Screen Share para perda de pacotes (o porquê está em
# webrtc/inbound_reorder.go). Uso: sh build.sh <arquivo de saída>. Precisa do Go 1.27.
# O código vem do proxy de módulos do Go, conferido pelo sum.golang.org.
set -eu
VERSION=v1.21.2
OUT=$1
case $OUT in /*) ;; *) OUT=$PWD/$OUT ;; esac
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'chmod -R u+w "$WORK"; rm -rf "$WORK"' EXIT

cd "$WORK"
SRC=$(go mod download -json "github.com/bluenviron/mediamtx@$VERSION" | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",*$/\1/p')
cp -R "$SRC" src
chmod -R u+w src
cd src
patch -p1 < "$HERE/mediamtx.patch"
cp "$HERE"/webrtc/*.go internal/protocols/webrtc/
printf '%s-wss' "$VERSION" > internal/core/VERSION
# Partes que a sala não usa, mas que o código exige na compilação: o HLS (desligado na
# configuração) e a câmera do Raspberry Pi.
: > internal/servers/hls/hls.min.js
for bits in 32 64; do mkdir -p "internal/staticsources/rpicamera/mtxrpicam_$bits"; : > "internal/staticsources/rpicamera/mtxrpicam_$bits/vazio"; done

export CGO_ENABLED=0
# O teste roda na máquina que compila; a saída pode ser de outra arquitetura (GOARCH).
GOOS= GOARCH= go test ./internal/protocols/webrtc -run InboundReorder
go build -trimpath -ldflags='-s -w' -o "$OUT" .
