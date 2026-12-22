#!/bin/sh
# Os testes de navegador da sala, um depois do outro, cada um com o servidor começando do zero.
#   sh scripts/test-room.sh chat rooms youtube ...
# Eles ficam só no branch dos testes de ponta a ponta (desktop/test/e2e, veja o LEIAME de lá);
# o .github/workflows/room-tests.yml traz a pasta e chama este script.
cd "$(dirname "$0")/../desktop/test/e2e" || exit 1
OUT=${WSS_E2E_OUT:-/tmp/wss-e2e}
export WSS_E2E_OUT="$OUT"
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}
mkdir -p "$OUT"
one() { # nome, tentativa
  rm -rf "$OUT/data"
  sh obs-env.sh # sem ADMIN_PASSWORD: com ela, a sala abre com o aviso de registros por cima
  timeout 240 node "$1-test.js" > "$OUT/$1.$2.log" 2>&1
}
failed=
printf '| Teste | Resultado | Tempo |\n| --- | --- | --- |\n' >> "$SUMMARY"
for name in "$@"; do
  start=$(date +%s)
  if one "$name" 1; then result=passou
  # A máquina do GitHub varia: quem falha roda de novo, e o resumo diz.
  elif one "$name" 2; then result='passou na segunda'
  else result=FALHOU; failed="$failed $name"; fi
  took=$(($(date +%s) - start))
  echo "$name: $result em $took s"
  printf '| %s | %s | %s s |\n' "$name" "$result" "$took" >> "$SUMMARY"
  [ "$result" = passou ] || grep -vE '^OK ' "$OUT/$name.1.log" | head -40
  [ "$result" != FALHOU ] || { echo "--- segunda vez"; grep -vE '^OK ' "$OUT/$name.2.log" | head -40; }
done
[ -z "$failed" ] || { echo "Falharam:$failed"; exit 1; }
