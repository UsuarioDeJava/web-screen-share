#!/bin/sh
# Roda o comando com o openbox (gerenciador de janelas) no Xvfb: assim o Chromium lista janelas.
openbox >/dev/null 2>&1 &
WM=$!
sleep 1
"$@"
CODE=$?
kill $WM 2>/dev/null
exit $CODE
