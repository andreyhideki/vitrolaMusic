# Plano — pendências do PR #11 (teclado × player, retry de downloads, linha da playlist)

Branch: `feat/playlists-ordem-reproducao` · PR: https://github.com/andreyhideki/vitrolaMusic/pull/11
Status: **aguardando aprovação** (nada implementado).

## Objetivo

Fechar o PR #11 com três pendências achadas no teste do APK (Redmi Note 10S e Redmi Pad):

1. Com o teclado virtual aberto no celular (≤ 640px), o `PlayerBar` sobe junto e ocupa quase metade da área visível.
2. O retry de downloads (botões e nova tentativa automática) nunca foi visto funcionando de ponta a ponta.
3. Na `PlaylistView` do celular, a linha da faixa com falha precisa caber "Falhou" + "Tentar de novo" + "Remover".

## Fora do escopo

- Mudar a lógica do downloader (`MAX_ATTEMPTS`, backoff, fila) ou da rota `POST /api/tracks/retry`.
- Redesenhar o player do celular ou o modo carro.
- Esconder o player no tablet/desktop ou em campos que não abrem teclado.
- Simular falha por flag/variável de ambiente em produção (ver Decisões).
- Teste E2E automatizado no aparelho.

## Causa (item 1)

- `.player` é `position: fixed; bottom: env(safe-area-inset-bottom)` e `.main-area` usa `calc(100dvh - var(--player-h) - …)` (`frontend/src/styles.css`).
- No APK, a Activity não define `windowSoftInputMode` (`mobile/android/app/src/main/AndroidManifest.xml`), então o Android redimensiona o WebView quando o teclado abre: o viewport encolhe e o player fixo vai junto para cima do teclado. 112px (`--player-h` no mobile) numa área de ~300px é quase metade.
- No Chrome do Android (PWA/navegador), o padrão é `resizes-visual`: o viewport de layout não encolhe e o player tende a ficar atrás do teclado. Precisa ser conferido, não presumido.

## Tarefas

### Frontend

**F1. Detectar teclado aberto** — novo `frontend/src/useKeyboardOpen.ts` (ao lado de `useMediaQuery.ts`).
- Teclado aberto = há um campo de texto focado (`input` de texto/busca, `textarea`, `contenteditable`) **e** a altura visível (`visualViewport.height`, com `innerHeight` de reserva) caiu mais de ~150px abaixo da altura de referência.
- Altura de referência = maior altura vista com nenhum campo focado, reiniciada ao girar a tela (`orientationchange`/mudança de `screen.orientation`).
- Ouve `focusin`/`focusout` no `document` e `resize` do `visualViewport` e da `window`. Funciona igual no APK (WebView redimensionado) e no navegador (só o viewport visual encolhe).
- Vale no celular, no tablet e em qualquer tela de toque (`screen !== 'desktop' || matchMedia('(pointer: coarse)')`): o Redmi Pad em paisagem tem ~1143px de CSS e cai no layout de desktop.
- Os dois sinais juntos cobrem o caso em que o "voltar" do Android fecha o teclado sem tirar o foco do campo: a altura volta e o player reaparece.

**F2. Recolher o player** — `frontend/src/App.tsx` + `frontend/src/styles.css`.
- `App` acrescenta a classe `keyboard-open` no `.app` quando `useKeyboardOpen()` for `true`.
- CSS (dentro do `@media (max-width: 640px)`): `.app.keyboard-open { --player-h: 0px; }` e `.app.keyboard-open .player { display: none; }`. Zerar `--player-h` faz o `.main-area`, a `.notice-stack` e o `.pwa-toast` usarem a área toda, sem mexer em cada `calc()`.
- Escondido com CSS, não desmontado: o `<audio>` e o estado do player continuam (a música não para).
- Modo carro: o `CarPlayer` é uma camada própria em tela cheia e não tem campo de texto; não precisa de mudança, só de conferência (critério A5).

**F3. Linha da faixa na `PlaylistView` (celular)** — `frontend/src/views/PlaylistView.tsx` + `styles.css`.
- Hoje a linha é `play | info | status | bitrate | duração | [Tentar de novo] | Remover | ⋮⋮` e no ≤ 640px a `.track` só ganha `flex-wrap`; "Baixado" some (`.track .status.ready { display: none }`), mas "Falhou" + dois botões de texto quebram a linha.
- Proposta (decisão D2): no celular, "Tentar de novo" vira um botão de ícone ↻ de 40px com `aria-label="Tentar de novo"` e `title` com o erro; o texto "Falhou" continua visível; bitrate escondido no celular. No desktop nada muda.
- Medir primeiro no 360px (Redmi Note 10S) com título longo; só mexer se quebrar.

### Backend

Sem mudança de código de produção. `retryDownloads` (`api/src/services/downloader.ts`) e `POST /api/tracks/retry` já existem.

**B1. Teste automatizado do retry** — `mobile/src/server/server.test.ts` (é onde as rotas já são testadas, e `make test` só roda o frontend).
- Marca uma faixa como `failed` direto no banco (com `attempts = 3`), chama `POST /api/tracks/retry` e confere: volta para `pending`/`downloading`, `attempts` zerado, `error` limpo e o id na resposta.
- Faixa `ready` com arquivo presente é ignorada; `ready` sem arquivo é reenfileirada.
- Rodar `make mobile-test` (exigência do AGENTS.md para mudanças que tocam `api/src`).

### Testes manuais (roteiro reproduzível do retry)

Como provocar falha: o downloader tenta 3 vezes (espera 5 s e 10 s entre elas) e só então grava `failed`. Sem rede, a busca externa falha e a faixa termina em "Falhou" em ~20–40 s.

**T1. APK (Redmi Note 10S)**
1. Modo avião **ligado** (Wi‑Fi também desligado).
2. Pesquisar não funciona offline, então antes, com rede, abrir a prévia de um álbum pequeno do catálogo; ligar o modo avião e tocar em "Importar" (ou importar com rede e ligar o modo avião logo em seguida, antes de terminar).
3. Esperar as faixas ficarem "Falhou"/"Erro" na `AlbumView`.
4. Adicionar 2+ dessas faixas a uma playlist de teste.
5. Ainda offline: "Tentar de novo" numa faixa → vira "Baixando"/"Na fila" e volta a "Falhou" depois das 3 tentativas (prova que reenfileira e que as tentativas foram zeradas).
6. Desligar o modo avião. Na playlist: "Baixar as N que falharam" → todas viram "Baixado".
7. Repetir 1–3 com outra playlist, sair da tela, desligar o modo avião, **abrir a playlist** → as faixas com falha começam a baixar sozinhas, uma vez por abertura (voltar e reabrir sem falhas não dispara nada).
8. Na `AlbumView`: "Tentar de novo" por faixa e "Baixar as N que faltam".

**T2. Desktop/Docker (alternativa mais rápida)**
- Forçar `failed` no banco: `docker compose exec api node -e "const db=require('better-sqlite3')('/data/vitrola.db'); db.prepare(\"UPDATE tracks SET download_status='failed', attempts=3, error='teste' WHERE id IN (…)\").run()"` (conferir o caminho real do `DATA_DIR`). Como `resumeDownloads()` só pega `pending`, as falhas continuam depois de reiniciar.
- Para falhar de verdade: derrubar a rede do container (`docker network disconnect …`) durante uma importação.

**T3. Teclado** (APK no Redmi Note 10S; Chrome do Android em PWA/navegador; Redmi Pad)
- Início → modos Playlists, Álbuns e Músicas: tocar no filtro de texto; Busca; Configurações (campos de texto); "Adicionar músicas" da playlist.

## Critérios de aceite

A1. No APK, celular, com uma música tocando: ao focar o filtro da Início o teclado abre e o player some; a lista usa toda a altura acima do teclado. A música continua tocando.
A2. Fechando o teclado pelo "voltar" do Android (campo ainda focado) ou tocando fora, o player volta em menos de ~300 ms, na mesma posição e com o mesmo estado.
A3. Girar a tela com o teclado aberto e fechado não deixa o player escondido por engano.
A4. Tablet (Redmi Pad, inclusive em paisagem) e telas de toque: o player some com o teclado aberto e volta ao fechar; no desktop com mouse ele nunca some ao digitar.
A5. Modo carro abre e fecha normalmente; o 🚗 do `Header` continua no celular.
A6. Chrome do Android (navegador/PWA): o player não cobre a lista com o teclado aberto (escondido ou atrás do teclado, sem sobrar meia tela).
A7. Avisos (`.notice-stack`) e o prompt de atualização do PWA não ficam flutuando no meio da tela com o teclado aberto.
A8. O roteiro T1 passa inteiro no APK: botão por faixa, botão "Baixar as N que falharam", tentativa automática ao abrir a playlist (uma vez por abertura) e os dois botões da `AlbumView`.
A9. No 360px, a linha de uma faixa com falha na playlist mostra título, "Falhou", tentar de novo e Remover sem quebrar o layout (no máximo a quebra prevista do título).
A10. `make typecheck`, `make test`, `make mobile-typecheck` e `make mobile-test` passam; o novo teste de retry (B1) passa.
A11. AGENTS.md atualizado: teclado/player na seção de layout responsivo e o roteiro de falha de download (regra de manutenção do projeto).

## Riscos e decisões técnicas

- **D1 — Como detectar o teclado.** Recomendado: heurística `visualViewport` + foco (F1), sem dependência nova, igual no APK e no PWA. Alternativa: `@capacitor/keyboard` (eventos nativos exatos), mas é plugin novo em `mobile/package.json` + `cap sync`, só vale no APK (o PWA continuaria precisando da heurística) e exigiria um adaptador em `platform`. Só adotar se a heurística falhar no Redmi.
- **D2 — Layout da linha com falha no celular.** Recomendado: ↻ como ícone + "Falhou" visível. Alternativa: mandar "Tentar de novo"/"Remover" para um menu "⋯" como na `TrackList` (mais consistente, porém esconde a ação principal de uma faixa com falha).
- **D3 — Sem modo de falha simulada no código.** Provocar a falha pela rede (modo avião) e pelo banco no desktop. Uma flag de teste no downloader passaria pelo APK (que roda o mesmo `downloader.ts`) e é código de produção só para teste.
- **Risco — `windowSoftInputMode`.** Trocar para `adjustPan`/`adjustNothing` no manifest resolveria o player, mas quebraria a rolagem até o campo focado e o `dvh`. Não mexer.
- **Risco — falso positivo da heurística.** Barra de endereço do Chrome sumindo/aparecendo muda a altura em ~56px; o limiar de 150px e a exigência de campo focado evitam esconder o player por isso. Teclados flutuantes/divididos (tablet) não encolhem o viewport: o player fica, o que é aceitável.
- **Risco — APK e adaptadores de `mobile/`.** F1–F3 só tocam `frontend/src`, que o `mobile/` importa sem adaptador; nada novo em `api/src`, então nada de `fs` síncrono nem override em `API_OVERRIDES`. B1 roda a API pelos shims (sql.js), então valida o retry no mesmo caminho do APK. Se D1 virar `@capacitor/keyboard`, adicionar também a `mobile/package.json` e rodar `cap sync`.
- **Risco — `--player-h: 0`.** Qualquer `calc()` que dependa dele passa a usar a área toda; conferir as telas com conteúdo fixo no rodapé (toasts) no A7.
- **Risco — teste do retry offline.** Sem rede a `AlbumPreviewView` pode nem abrir; por isso o roteiro abre a prévia com rede e só depois liga o modo avião.

## Ordem sugerida

1. B1 (teste do retry) e T1/T2 (roteiro manual) — fecham a dúvida principal do PR.
2. F1 + F2 (teclado) e T3.
3. F3 (linha da playlist), depois de medir no aparelho.
4. AGENTS.md e um commit por item (`fix:`/`test:`), no mesmo PR #11.
