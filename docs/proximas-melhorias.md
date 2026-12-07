# Próximas melhorias

Backlog com o que ainda não foi implementado. Quando um item for feito, tire daqui e registre em **Estado atual / Features implementadas** no `AGENTS.md`.

## 1. Login com a conta Google para guardar as playlists no Drive

**Objetivo:** salvar as playlists na conta Google do usuário e carregá-las em qualquer aparelho (PC via Docker, APK, outro celular), num único JSON com todas as playlists.

### Como deve funcionar (definido com o dono do projeto)

1. Em cada aparelho, o usuário entra com a conta Google (login do Google, escolhendo a conta). Vale por aparelho: cada um pode usar uma conta diferente, ou nenhuma.
2. As playlists ficam gravadas no Drive dessa conta, num arquivo próprio do Vitrola Music (um JSON com todas as playlists; ver abaixo onde e em que formato).
3. Ao entrar com a mesma conta em outro aparelho, o app encontra o arquivo e cria as playlists que ainda não existem nele.
4. As músicas não vão para a nuvem: o aparelho cadastra as faixas pelo catálogo e as baixa pela fila normal, como já acontece ao importar uma playlist do catálogo (`importPlaylist` em `api/src/services/importer.ts`).
5. Depois disso, criar, editar, reordenar ou excluir uma playlist num aparelho atualiza o arquivo, e os outros aparelhos da mesma conta recebem a mudança na próxima sincronização.

### Onde guardar: Google Drive, pasta `appDataFolder` (recomendado)

- É uma pasta **oculta e exclusiva do app** no Drive do próprio usuário: ele não vê o arquivo na interface do Drive e o app não enxerga mais nada da conta.
- Escopo OAuth: `https://www.googleapis.com/auth/drive.appdata`. É classificado pelo Google como **não sensível** (como o `drive.file`), então não exige a avaliação de segurança paga (CASA) que os escopos restritos exigem. Confirmar na página de escopos do Drive antes de implementar.
- **Sem servidor nosso:** o próprio app grava e lê o arquivo na conta do usuário. Não há banco na nuvem para manter.
- Alternativa descartada: Firebase/Firestore. Também tem camada gratuita (1 GiB, 50 mil leituras e 20 mil gravações por dia), mas exige projeto Firebase, regras de segurança e cria um backend nosso para cuidar. Para um JSON por usuário, o Drive resolve com menos peças.

### Custo

- **Google:** a API do Drive não é cobrada. A cota padrão do projeto (da ordem de milhares de requisições por minuto) é muito maior do que um app de uso pessoal consome; uma sincronização é 1 leitura + 1 gravação.
- **Espaço:** o arquivo conta na cota do Drive do usuário (15 GB grátis), mas o tamanho é desprezível (ver abaixo).
- **Projeto no Google Cloud:** gratuito. Custos indiretos:
  - Tela de consentimento OAuth em modo "Teste": até **100 usuários de teste** cadastrados à mão, com aviso de "app não verificado". Para uso pessoal/família, basta.
  - Para abrir ao público é preciso publicar o app e passar pela **verificação de marca** (domínio próprio, página inicial e política de privacidade publicadas). Escopo não sensível não paga nada, mas exige esses itens.
  - **Risco:** o Vitrola baixa áudio do YouTube, o que contraria os termos do YouTube. Uma revisão do Google pode recusar ou suspender o projeto OAuth. Para uso pessoal em modo Teste o risco é baixo; para distribuição pública, é o maior ponto de atenção.

### Tamanho por playlist

Cada faixa precisa de um identificador que funcione em outro aparelho. O `id` local (autoincremento do SQLite) não serve; o `ext_id` do catálogo (`catalog:...`) sim. Para faixas sem `ext_id` (importadas da pasta `import/`), guardar título/artista/álbum para tentar casar por nome.

Estimativa por faixa, em JSON:

| Conteúdo por faixa | Tamanho aprox. |
| --- | --- |
| Só `ext_id` | ~35 bytes |
| `ext_id` + título, artista, álbum (fallback e exibição sem rede) | ~150–200 bytes |

| Cenário | Sem compressão | Com gzip |
| --- | --- | --- |
| 1 playlist de 50 faixas | ~10 KB | ~2–3 KB |
| 1 playlist de 1.000 faixas (limite de importação do catálogo) | ~200 KB | ~40 KB |
| 50 playlists × 100 faixas | ~1 MB | ~200 KB |

Conclusão: mesmo uma biblioteca grande fica **na casa de 1 MB**. Um único JSON com todas as playlists é viável; não vale a pena separar em um arquivo por playlist nesta escala.

### Formato sugerido do JSON

```json
{
  "version": 1,
  "updatedAt": "2026-12-04T12:00:00Z",
  "playlists": [
    {
      "uid": "8f0c…",
      "name": "Estrada",
      "description": null,
      "extId": "catalog:playlist:123",
      "updatedAt": "2026-12-03T20:10:00Z",
      "deleted": false,
      "tracks": [
        { "extId": "catalog:456", "title": "…", "artist": "…", "album": "…" }
      ]
    }
  ]
}
```

- `uid` (UUID): nova coluna em `playlists`, criada na migration para as existentes. O `id` local muda de aparelho para aparelho.
- `updatedAt` por playlist para resolver conflitos: na sincronização, junta local + nuvem e, para cada `uid`, vence o mais recente (last-write-wins). Bom o bastante para um usuário só.
- `deleted: true` (tombstone) para a exclusão num aparelho não ser desfeita pela cópia do outro.
- Ao carregar num aparelho novo: cria a playlist, importa as faixas pelo `extId` (mesmo fluxo de `importPlaylist`/`importer.ts`) e enfileira os downloads. Faixas sem `extId` que não casarem por nome ficam listadas como "não encontradas".
- Só playlists. Arquivos de áudio **não** vão para a nuvem: cada aparelho baixa de novo.

### Login com o Google em cada plataforma

| Plataforma | Como | Ponto de atenção |
| --- | --- | --- |
| Navegador em `http://localhost:5173` | Google Identity Services (token client) no frontend; token de acesso de 1 h, sem refresh token | Funciona: o Google aceita `localhost` como origem |
| Navegador pela rede (`http://192.168.x.x:5173`, celular) | — | **Não funciona:** o Google não aceita IP como origem/redirect do OAuth, e exige HTTPS fora de `localhost`. Precisaria de domínio + HTTPS (ex.: Tailscale/Cloudflare Tunnel) |
| APK | Login nativo (Credential Manager + Authorization API do Google, via plugin Capacitor) com cliente OAuth "Android" | O cliente é ligado ao pacote `app.vitrola.music` + SHA-1 do certificado. Como a chave de assinatura não muda (é o `debug.keystore`), basta cadastrar uma vez |

- O token só fica no aparelho (memória ou armazenamento seguro). Não guardar refresh token na API do Docker: exigiria client secret no servidor.
- Sincronizar: ao abrir o app, ao salvar/alterar playlist (com debounce) e por um botão "Sincronizar agora" nas Configurações (seção "Conta Google", escondida se não houver client ID configurado).
- Client IDs públicos em `frontend/.env` (`VITE_GOOGLE_CLIENT_ID`); não são segredo, mas não vão para o repositório.

### Já feito (12/2026)

- Coluna `uid` nas playlists e `updated_at` atualizado em toda alteração.
- Arquivo de playlists com exportar/importar nas Configurações (`api/src/services/playlistFile.ts`; formato e regra de mescla no `AGENTS.md`). O formato real ficou um pouco diferente do rascunho acima: `format: "vitrola-playlists"`, cada faixa leva `artist` e `album` como objetos com `extId`, e as exclusões vão numa lista à parte (`deletedPlaylists: [{ uid, deletedAt }]`, tabela `deleted_playlists`), em vez de `deleted: true` em cada playlist.
- Confirmado na documentação do Google: `drive.appdata` é escopo **recomendado e não sensível**; no Android, a Authorization API (`Identity.getAuthorizationClient(...).authorize()`, `play-services-auth`) devolve o token de acesso direto no aparelho, sem servidor.

### Plano de implementação

**Sincronização = importar o arquivo da nuvem + exportar o local.** Como a importação já mescla (vence o `updatedAt`/`deletedAt` mais recente, por `uid`), depois de importar o arquivo da nuvem o banco local fica com o resultado da mescla, e o export dele é o novo arquivo da nuvem. Não precisa de lógica de mescla nova.

Ciclo (`frontend/src/googleSync.ts`, roda no frontend, igual no navegador e no APK):

1. Pede o token (`platform.google.getToken()`).
2. Procura `vitrola-playlists.json` na `appDataFolder` (`GET drive/v3/files?spaces=appDataFolder&q=name='vitrola-playlists.json'&fields=files(id,headRevisionId)`).
3. Se existe, baixa (`alt=media`) e manda para `POST /api/playlists/import`.
4. `GET /api/playlists/export` e grava no Drive (cria com upload multipart e `parents: ['appDataFolder']`, ou atualiza com `PATCH upload/drive/v3/files/:id?uploadType=media`). Antes de gravar, confere se o `headRevisionId` mudou (outro aparelho gravou no meio); se mudou, repete o ciclo (até 3 vezes).
5. Mostra o resumo como hoje (`created`/`updated`/`deleted`/`queued`), só quando algo mudou.

Quando sincronizar:

- Ao entrar com a conta (primeira vez no aparelho: traz as playlists e enfileira os downloads).
- Ao abrir o app e ao voltar para ele (`resume` no APK, `visibilitychange` no navegador), no máximo 1×/min.
- Depois de alterar playlists, com espera de ~10 s: o helper `api()` avisa o `googleSync` depois de requisições que mudam playlists (`/playlists*` menos `/played`, `/tracks/delete`, `DELETE /tracks/:id`, `DELETE /albums/:id`, `/import/playlist`, `/library/wipe`).
- Botão "Sincronizar agora".

Login por plataforma (`platform.google`: `signIn()`, `getToken({ interactive })`, `signOut()`):

- **APK:** plugin nativo próprio (`GooglePlugin.java`, como os outros do app, sem plugin de terceiros), com `com.google.android.gms:play-services-auth`. `authorize()` com o escopo `drive.appdata`: na primeira vez abre a escolha da conta e o consentimento; depois devolve o token sem tela. Sair: `revokeAccess()`. Não precisa do client ID no código: o Google reconhece o app pelo pacote + SHA-1 cadastrados no cliente "Android".
- **Navegador (`http://localhost:5173`):** Google Identity Services (`accounts.google.com/gsi/client`, carregado só quando há `VITE_GOOGLE_CLIENT_ID`), token client. O token vale 1 h e só fica em memória; renovar abre um popup, que o navegador só deixa abrir com um clique. Então, sem token válido, a sincronização automática espera e as Configurações mostram "Sincronizar agora" (que renova com `login_hint` = e-mail salvo).
- **Navegador pela rede (IP):** a seção não aparece (o Google não aceita IP como origem).
- A conta escolhida (e-mail e nome, de `drive/v3/about?fields=user`) fica salva no aparelho (`localStorage`); o token nunca vai para a API nem para o banco.

Interface (Configurações → "Conta Google", escondida sem client ID no navegador e fora de `localhost`): "Entrar com o Google" → mostra a conta, a hora da última sincronização, "Sincronizar agora" e "Sair (as playlists ficam neste aparelho)".

Decisões a tomar na implementação:

- **"Apagar biblioteca" com conta ligada:** hoje o wipe não registra exclusões, então a próxima sincronização traz as playlists de volta e baixa tudo de novo. Proposta: o modal avisa isso e oferece "Sair da conta também".
- **Docker com vários navegadores:** o banco é um só, mas a conta fica em cada navegador. Para uso pessoal (1 conta) não importa; se precisar, mover a conta para `settings` da API.

Pré-requisito (dono do projeto): projeto no Google Cloud, Drive API ativada, tela de consentimento em modo Teste com o escopo `drive.appdata` e os usuários de teste, cliente OAuth "Web" (origem `http://localhost:5173`, client ID em `frontend/.env` → `VITE_GOOGLE_CLIENT_ID`) e cliente "Android" (`app.vitrola.music` + SHA-1 do `debug.keystore`).

Ordem: (1) pré-requisito; (2) `googleSync.ts` + login no navegador, testado no PC; (3) plugin nativo e teste no Redmi; (4) `AGENTS.md` e tirar este item daqui.

## 2. Atualizar o APK sem precisar reinstalar

**Objetivo:** o app se atualiza sozinho a partir do GitHub Releases. Hoje, para cada versão nova, o usuário precisa baixar o APK no navegador e instalar por cima.

### Por que dá para atualizar quase tudo sem APK novo

Quase todo o código do APK é JavaScript: o frontend e a API (`api/src`, pelos adaptadores) rodam no WebView, a partir da pasta `dist/` empacotada (`webDir` em `mobile/capacitor.config.ts`). Só o código nativo (`mobile/android/.../music/*.java`, Gradle, Manifest, plugins do Capacitor e youtubedl-android) exige um APK novo. Daí duas partes:

1. **Atualização da interface (OTA), sem instalar nada:** o app baixa a pasta web nova e passa a carregá-la no lugar da que veio no APK. Cobre a maioria das versões, que só mexem em `frontend/`, `api/` e `mobile/src`.
2. **Atualização do APK pelo próprio app:** quando a versão nova muda o código nativo, o app baixa o APK do Release e abre o instalador do Android. São um ou dois toques, sem desinstalar e sem perder dados, porque a chave de assinatura é sempre a mesma.

### Parte 1: atualização da interface (OTA)

- **Release:** o `release.yml` passa a anexar também o `vitrola-web-vX.Y.Z.zip` (o `dist/` do `mobile/`) e um `update.json` com `{ version, nativeVersion, url, sha256, signature }`.
- **`nativeVersion`:** número inteiro que sobe a cada mudança no lado nativo (plugins Java, plugins Capacitor, permissões). Fica num arquivo do repo (ex.: `mobile/native-version.txt`), lido pelo `app/build.gradle` e gravado no bundle web. O app só aplica um bundle cujo `nativeVersion` seja igual ao seu; se for maior, cai na parte 2.
- **No app (`mobile/src/liveUpdate.ts`):** ao abrir, no máximo 1×/dia, e por um botão nas Configurações → "Versão", lê o `update.json` da última Release (`releases/latest/download/update.json`). Se a versão for mais nova, baixa o zip, confere o `sha256` e a assinatura, extrai em `files/web/<versão>` e chama `WebView.setServerBasePath()` + `persistServerBasePath()` do `@capacitor/core` (o mesmo mecanismo do Live Updates do Ionic, sem serviço pago). Aplica no próximo início ou com "Reiniciar agora", nunca no meio de uma música.
- **Volta automática:** se o bundle novo não confirmar que subiu (ex.: `liveUpdate.ready()` em até 10 s depois de abrir), o próximo início volta ao bundle anterior, ou ao do APK, e marca a versão como ruim. Manter só as 2 últimas pastas.
- **Segurança:** é código executado no app, baixado da rede. Assinar o zip no CI (chave Ed25519 nos secrets) e guardar a chave pública no APK. HTTPS + `sha256` sozinhos não protegem se a conta do GitHub for comprometida.
- **A verificar:** o `MediaWebViewClient` estende o `BridgeWebViewClient`, então o `setServerBasePath` deve continuar valendo, mas é preciso conferir que `/_vitrola_media_/` e o `detectMediaRangeMode()` seguem funcionando com o bundle vindo de `files/`. Conferir também se a `version.json`/`VersionInfo` mostra a versão do bundle, não a do APK.

### Parte 2: atualização do APK pelo app

- O mesmo `update.json` informa a URL do APK. Se a versão nova tiver `nativeVersion` maior, as Configurações (e um aviso ao abrir) mostram "Nova versão X.Y.Z: baixar e instalar".
- O APK é baixado para o cache do app e aberto com `ACTION_VIEW` pelo `FileProvider` que já existe no Manifest. É preciso a permissão `REQUEST_INSTALL_PACKAGES`, e o Android pede uma vez para permitir "instalar apps desconhecidos" desta fonte. Um método novo no `VitrolaPlugin` (`installApk`).
- Conferir o `sha256` (o `SHA256SUMS.txt` já vai no Release) antes de abrir o instalador.

### Decisões a tomar

- Aplicar sozinho (silencioso, no próximo início) ou perguntar antes? Proposta: OTA silencioso com aviso "Atualizado para X.Y.Z"; APK sempre perguntando, porque o Android exige a confirmação.
- Pré-releases (`-beta`) só para quem ligar uma opção nas Configurações.
- O `release-please` precisa saber quando a mudança é nativa. Proposta: o CI compara o `nativeVersion` com o da Release anterior e falha se arquivos de `mobile/android/` mudaram sem subir o número.

Ordem: (1) `nativeVersion` + zip e `update.json` no `release.yml`; (2) atualização do APK pelo app (parte 2, mais simples, já resolve o problema); (3) OTA com volta automática e assinatura; (4) testar no Redmi uma atualização OTA e uma de APK; (5) `AGENTS.md` e tirar este item daqui.
