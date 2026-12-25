#!/bin/sh
# Os testes de unidade, alguns ao mesmo tempo (um por processador).
#   sh scripts/test-unit.sh [arquivo.test.js ...]
cd "$(dirname "$0")/.." || exit 1
OUT=$(mktemp -d)
[ $# -gt 0 ] || set -- desktop/test/*.test.js server/test/*.test.js
printf '%s\n' "$@" | xargs -P "$(nproc)" -I{} sh -c 'n=$(basename "$2"); timeout 150 node --test "$2" > "$1/$n.log" 2>&1 || echo "$2" >> "$1/falhas"' _ "$OUT" {}
# Uma porta sorteada por dois testes ao mesmo tempo também derruba: quem falhou roda de novo, sozinho.
if [ -s "$OUT/falhas" ]; then
  mv "$OUT/falhas" "$OUT/repetir"
  while read -r f; do
    if timeout 150 node --test "$f" > "$OUT/$(basename "$f").log" 2>&1; then echo "Passou sozinho: $f"; else echo "$f" >> "$OUT/falhas"; fi
  done < "$OUT/repetir"
fi
if [ -s "$OUT/falhas" ]; then
  while read -r f; do echo "FALHOU $f"; grep -E "not ok|Error|expected|actual" "$OUT/$(basename "$f").log" | head -12; done < "$OUT/falhas"
  exit 1
fi
echo "Tudo certo: $# arquivos."
