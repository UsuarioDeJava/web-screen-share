# Idiomas

O texto fica no código em português e é a própria chave da tradução.

- **Texto novo:** `__('Compartilhar tela')`, `__('{name} entrou na sala.', { name })` ou
  `__n(n, '{n} pessoa', '{n} pessoas')`. No HTML não precisa de nada: `i18n-dom.js` traduz.
  No servidor, para outra pessoa: `say(socket, '…')`. Valor guardado ou mandado entre
  programas: `__k('…')` onde ele nasce e `__(valor)` onde aparece.
- **Traduções:** `desktop/shared/i18n/<língua>.js`. Todo texto precisa existir em todas.
- **Novidades de cada versão:** `CHANGELOG.md` em português e `desktop/shared/changelog/<língua>.md`
  com os mesmos itens, na mesma ordem.
- **Língua nova:** a lista `LANGUAGES` em `desktop/shared/i18n.js`, o dicionário, as novidades e
  os textos da janela de instalação (`desktop/native/install-splash.cs`).

```sh
node scripts/i18n/keys.js                 # quantos textos e o que falta em cada língua
node scripts/i18n/keys.js --missing de    # os que faltam no alemão
node scripts/i18n/scan.js arquivo.js      # textos do arquivo sem tradução
node --test desktop/test/i18n.test.js     # confere tudo
```

Um texto que não é para traduzir leva `// i18n-ok` na linha, ou entra em `allow.json` quando é
uma palavra usada como valor.
