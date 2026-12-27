# Changelog

## [0.6.0](https://github.com/andreyhideki/vitrolaMusic/compare/v0.5.1...v0.6.0) (2026-12-27)


### Novidades

* **apk:** toca a música enquanto ela ainda está baixando ([834f034](https://github.com/andreyhideki/vitrolaMusic/commit/834f034ff1db5e7683862d617aaef35fcc9ec437))
* **apk:** toca a música enquanto ela ainda está baixando ([6df7486](https://github.com/andreyhideki/vitrolaMusic/commit/6df7486bd21b7abb9b33e96dacf345155bc7187a))
* **downloads:** espaça a fila grande e reaproveita o vídeo já encontrado ([fae7681](https://github.com/andreyhideki/vitrolaMusic/commit/fae7681010514ae62aee8740bb23d340f48ff8c2))
* **downloads:** espaça a fila grande e reaproveita o vídeo já encontrado ([6ce3d2f](https://github.com/andreyhideki/vitrolaMusic/commit/6ce3d2fb945118b11730e0222ab1d7d4efd47f87))
* **downloads:** pausa a fila quando a rede é limitada e volta sozinha ([d1aee2d](https://github.com/andreyhideki/vitrolaMusic/commit/d1aee2ddc6c5d2601e4e13453b0f721ab7596bd2))
* **downloads:** pausa a fila quando a rede é limitada e volta sozinha ([05cbf8c](https://github.com/andreyhideki/vitrolaMusic/commit/05cbf8c399192b5807a458db499e298ca63649f0))
* **player:** posição, estado e busca na sessão de mídia do navegador ([3dfd85e](https://github.com/andreyhideki/vitrolaMusic/commit/3dfd85ecfecf16641f71b3b4e2176af310bc3d8e))
* **web:** botão voltar do navegador fecha modais e volta telas no app ([457b746](https://github.com/andreyhideki/vitrolaMusic/commit/457b746569bf6a5f7de6c846ee415e16b29747a2))


### Correções

* **downloads:** atualiza o yt-dlp da API para 2026.12.12 ([b228716](https://github.com/andreyhideki/vitrolaMusic/commit/b2287163c05cd4e32096294f2abfebdf03f9a178))
* **downloads:** mostra "Na fila" nas faixas paradas e encurta o aviso da pausa ([4b1ddeb](https://github.com/andreyhideki/vitrolaMusic/commit/4b1ddebb16164af68e2cc8c7713921907372b50c))

## [0.5.1](https://github.com/andreyhideki/vitrolaMusic/compare/v0.5.0...v0.5.1) (2026-12-14)


### Correções

* **playlists:** prévia reconhece playlist importada e importações simultâneas não se perdem ([3c9fdec](https://github.com/andreyhideki/vitrolaMusic/commit/3c9fdec8e78ac9db148efeeef1f5b9a83f4b9505))

## [0.5.0](https://github.com/andreyhideki/vitrolaMusic/compare/v0.4.0...v0.5.0) (2026-12-06)


### Novidades

* **playlists:** exportar e importar as playlists num arquivo ([094a0e1](https://github.com/andreyhideki/vitrolaMusic/commit/094a0e1c532539468ff83191cda45c20dc2f1979))
* **playlists:** levar a exclusão de playlists no arquivo de playlists ([d76aa01](https://github.com/andreyhideki/vitrolaMusic/commit/d76aa01dd9b5ad4cd60c2b584247f95d63088093))

## [0.4.0](https://github.com/andreyhideki/vitrolaMusic/compare/v0.3.0...v0.4.0) (2026-12-04)


### Novidades

* **configuracoes:** apagar todas as playlists e músicas ([a19064c](https://github.com/andreyhideki/vitrolaMusic/commit/a19064ca340565bcadafcba0193780520f649598))
* **downloads:** tentar baixar de novo as faixas que falharam ([63953b6](https://github.com/andreyhideki/vitrolaMusic/commit/63953b6401adeec43ca070d1a157305b176f862e))
* **inicio:** filtro por texto em Playlists, Álbuns e Músicas ([f7c366a](https://github.com/andreyhideki/vitrolaMusic/commit/f7c366a17696162bea87466f15c97f5b5eb8c070))
* **playlists:** 5 sugestões sorteadas do gênero com botão "Outras" ([6ea1e2e](https://github.com/andreyhideki/vitrolaMusic/commit/6ea1e2ea18388a29a14cff012bb33f2821b99504))
* **playlists:** ordena pela última reprodução ([18df42d](https://github.com/andreyhideki/vitrolaMusic/commit/18df42d690a95ac67c032770f46766cfaedba6fc))


### Correções

* **apk:** downloads e playlist continuam com o app em segundo plano ([5b7fd3e](https://github.com/andreyhideki/vitrolaMusic/commit/5b7fd3ed9d22e44addf3b69dcef9a6d3604f2c98))
* **apk:** religa o serviço em primeiro plano se o Android recusar ou encerrar ([1847c32](https://github.com/andreyhideki/vitrolaMusic/commit/1847c32ec2c6284e655d544954566281f791ee22))
* **biblioteca:** apagar tudo responde 200 mesmo se um arquivo não puder ser removido ([d161a78](https://github.com/andreyhideki/vitrolaMusic/commit/d161a7829c258528298adb97fdb76879e434dc43))
* **celular:** esconde o player com o teclado aberto e usa ↻ no "Tentar de novo" ([af49162](https://github.com/andreyhideki/vitrolaMusic/commit/af49162abd4154d561270f7c3efac8781d080f6e))
* **downloads:** apaga o arquivo se a faixa sumir durante a medição e ignora pendentes no retry ([9bd374c](https://github.com/andreyhideki/vitrolaMusic/commit/9bd374c639c45ce337a650943dc4ab0a58e96144))
* **downloads:** consulta os clientes padrão do YouTube além do android ([59cfe93](https://github.com/andreyhideki/vitrolaMusic/commit/59cfe9306f76a231fe202dda24038b0546274db5))
* **downloads:** mostra "Falhou" na tela do álbum e deixa o título legível na linha com falha ([04a97c8](https://github.com/andreyhideki/vitrolaMusic/commit/04a97c88168d5055f0e3cf9c1ff470a909cf7f20))
* **frontend:** erros do retry não derrubam a AlbumView, sem tentativa automática offline e 404 para o acompanhamento ([a3edf57](https://github.com/andreyhideki/vitrolaMusic/commit/a3edf57096a72d5f7afb379f350ab3d8769a8d39))
* **playlists:** resultados e sugestões mostram o status atual do download ([6ed3151](https://github.com/andreyhideki/vitrolaMusic/commit/6ed315104e8ee5e2f634c1e380489389334047da))
* **tablet:** detecta o teclado em telas de toque mesmo no layout de desktop ([81b3fb0](https://github.com/andreyhideki/vitrolaMusic/commit/81b3fb049df59fca2795f5b33b2c5164ebc17dd9))
* **tablet:** esconde o player também no tablet com o teclado aberto ([ea8d9fa](https://github.com/andreyhideki/vitrolaMusic/commit/ea8d9fad5a966b2196fb6c8b97247b2b3cfbc1b9))


### Desempenho

* **downloads:** mede a loudness com ebur128, ~10x mais rápido ([6069b7e](https://github.com/andreyhideki/vitrolaMusic/commit/6069b7e7d74f0a51ce9fa6088643a71940fd623e))

## [0.3.0](https://github.com/andreyhideki/vitrolaMusic/compare/v0.2.0...v0.3.0) (2026-11-28)


### Novidades

* **config:** interruptores nas opções liga/desliga e slider para a limpeza automática ([116e679](https://github.com/andreyhideki/vitrolaMusic/commit/116e679684bb80804ae3098df11ce6705a736270))
* **config:** remove a opção "Cookies do YouTube" ([6c1c7e3](https://github.com/andreyhideki/vitrolaMusic/commit/6c1c7e34fab63cb6dc4b34b636795f3e5d5b2064))
* **inicio:** exibir playlists e álbuns em lista com capa pequena ([3f1a1bd](https://github.com/andreyhideki/vitrolaMusic/commit/3f1a1bd01a8f5ab607bfbb1deb3c1647163a5d72))
* **inicio:** filtros em linha única com rolagem horizontal em telas pequenas ([2ea2918](https://github.com/andreyhideki/vitrolaMusic/commit/2ea2918cefd5827812248257569226bbebc1d84a))
* **inicio:** filtros Tudo/Playlists/Álbuns/Músicas e quantidade de itens configurável ([4df5582](https://github.com/andreyhideki/vitrolaMusic/commit/4df55826cbef0361131ea7b08a6045a24eae9964))
* **menu:** menu lateral em barra de ícones no celular e tablet, com expandir e gesto de deslizar ([0650a8c](https://github.com/andreyhideki/vitrolaMusic/commit/0650a8cab34246ddb13fb190635d4155e16bea50))
* **playlists:** capa em mosaico com as capas dos álbuns ([746e27b](https://github.com/andreyhideki/vitrolaMusic/commit/746e27bf9038040b6ed8c1d3dbd4fb84443e005d))
* **streaming:** opção de streaming vale na hora e libera o ▶ de músicas não baixadas ([7c4e4dc](https://github.com/andreyhideki/vitrolaMusic/commit/7c4e4dc088d14eda1c538e548143e008788613e7))


### Correções

* **carro:** botão ✕ do modo carro coberto pela capa no celular em pé ([0f70668](https://github.com/andreyhideki/vitrolaMusic/commit/0f706684bf5ca034ebf85d3948ac0a95b317e218))
* **estatisticas:** layout não vaza da tela em telas pequenas ([8aecef2](https://github.com/andreyhideki/vitrolaMusic/commit/8aecef2755047d4a8ab627d54f8fe62f712e8ad2))
* **inicio:** remove o botão "Buy me a coffee" da tela inicial ([70263d8](https://github.com/andreyhideki/vitrolaMusic/commit/70263d854e2b4ebbcc1585554cec64a631750408))
* **textos:** revisa os textos da interface ([5b6684b](https://github.com/andreyhideki/vitrolaMusic/commit/5b6684b6a12c60d6b0729c5ea5c6ee30083287be))

## [0.2.0](https://github.com/andreyhideki/vitrolaMusic/compare/v0.1.0...v0.2.0) (2026-11-20)


### Novidades

* add back/forward navigation with view state persistence ([303ff69](https://github.com/andreyhideki/vitrolaMusic/commit/303ff690803e2ff85764cd4b6a3e4c2c53e1c706))
* add brand logo assets and favicon ([9309320](https://github.com/andreyhideki/vitrolaMusic/commit/9309320f31eb2a7f59a0627f65f00a07422ed06f))
* add collapsible sidebar with icons, theme toggle and header integration ([a6b16b0](https://github.com/andreyhideki/vitrolaMusic/commit/a6b16b04a376376325d864d661be0d39c631c40d))
* add light/dark theme styles and fixed player bar ([fbd13d7](https://github.com/andreyhideki/vitrolaMusic/commit/fbd13d7699e8141e1b1431a2a88098f9eae32708))
* add theme, UI state and header components ([99a172c](https://github.com/andreyhideki/vitrolaMusic/commit/99a172c1cbaaa614cce0419abce640bfec31869a))
* adiciona botão Buy me a coffee no menu e na home ([fef7b6d](https://github.com/andreyhideki/vitrolaMusic/commit/fef7b6d6091757fe6d5f6ef2e4a5689b82d5f2ce))
* adiciona filtro por dia no Paranoic ([35c4a44](https://github.com/andreyhideki/vitrolaMusic/commit/35c4a4486dc685721a17f87601b447db02257a5e))
* adiciona menu Paranoic com tela de analytics ([6f9fd3b](https://github.com/andreyhideki/vitrolaMusic/commit/6f9fd3bae6fcfaf1c7f2d53bb205a364bf87fc85))
* adiciona suporte PWA fase 1 (instalável) ([ee49173](https://github.com/andreyhideki/vitrolaMusic/commit/ee4917358ca50f6a992e162e39ede4efb9272ca0))
* APK Android standalone (mobile/) ([6a33f1c](https://github.com/andreyhideki/vitrolaMusic/commit/6a33f1c156dd49b22aa80178d258c7e80b74a5f5))
* **apk:** botão voltar do Android igual ao voltar do app ([d6e2b8f](https://github.com/andreyhideki/vitrolaMusic/commit/d6e2b8feeed7f000aa25b34780f63cd8cfbc2bd0))
* **apk:** integração com o carro e controles de mídia do sistema ([3ef3c16](https://github.com/andreyhideki/vitrolaMusic/commit/3ef3c165dd6540e50389900fe39af1e0d27ee4a6))
* **apk:** notificação mostra "Baixando X de N" ([ae9cacf](https://github.com/andreyhideki/vitrolaMusic/commit/ae9cacf7248b40b55f962ec8337dca36b6c6e26a))
* botão de play das faixas reflete a faixa atual ([0c4bc17](https://github.com/andreyhideki/vitrolaMusic/commit/0c4bc17a955f192f9a8adb14e579760910fb4d12))
* botão do modo carro no topo da tela no celular ([ae1dda2](https://github.com/andreyhideki/vitrolaMusic/commit/ae1dda2a5168bc75a391d10a6dd3a015157cec03))
* busca sticky e chips de artista clicáveis ([aeada54](https://github.com/andreyhideki/vitrolaMusic/commit/aeada54c9bcd9206164d6c8c13227353feb1a10a))
* **busca:** playlists do catálogo, mais resultados, filtros e resultados locais na hora ([cd19f32](https://github.com/andreyhideki/vitrolaMusic/commit/cd19f3297ef16c011213e0329320c52fce8fe77c))
* carrossel de álbuns na home com drag e setas ([4f1b0a8](https://github.com/andreyhideki/vitrolaMusic/commit/4f1b0a8749d04dec97c8e9cef82f744dfbd4c7dc))
* configura link do Buy me a coffee via URL_BUY_ME_A_COFFEE no .env ([80f7e2e](https://github.com/andreyhideki/vitrolaMusic/commit/80f7e2edc223fa03ffa5f640cb9e529529020f8a))
* cookies do YouTube, toast de erro em álbum, grid de álbuns baixados e reload da home ([022e0f3](https://github.com/andreyhideki/vitrolaMusic/commit/022e0f3da83f124fe32a4bf3633f4fa94923a8d6))
* crossfade entre músicas e equalização de volume ([690fc8e](https://github.com/andreyhideki/vitrolaMusic/commit/690fc8edb5a4aa27b01d02c90610e1cd54c0e475))
* define link padrão do Stripe para o botão de apoio ([0ec8b8b](https://github.com/andreyhideki/vitrolaMusic/commit/0ec8b8b12d57b9a7058a464585e5bd0d388f7651))
* endurece segurança da API e adiciona autenticação por token ([6ad1395](https://github.com/andreyhideki/vitrolaMusic/commit/6ad1395ce8ad8d98d22369617122223c675146c8))
* endurece segurança da API e adiciona autenticação por token ([d8cb83d](https://github.com/andreyhideki/vitrolaMusic/commit/d8cb83d0115796279a1e478d63754ff92a6b4764))
* equalização de volume ativada por padrão ([d6f9717](https://github.com/andreyhideki/vitrolaMusic/commit/d6f9717d3745ab606204cc4ca69f91d288766ec5))
* excluir playlist com as músicas, visualização "Músicas baixadas" e exclusão em lote ([07f5d57](https://github.com/andreyhideki/vitrolaMusic/commit/07f5d578ef844b2c0f9f032063461b51364fea71))
* indica álbum em reprodução no botão de play da capa ([c0d3643](https://github.com/andreyhideki/vitrolaMusic/commit/c0d36431642352f030bada3e827cd0410ecbf295))
* layout responsivo com menu em gaveta no mobile ([c3c4bba](https://github.com/andreyhideki/vitrolaMusic/commit/c3c4bbafa1fdb7b59cc18a4d84aab5e4b081537a))
* melhora legibilidade dos gráficos de estatísticas ([257a176](https://github.com/andreyhideki/vitrolaMusic/commit/257a1761e1fe6c3dbcef7f42e19ddeb604941810))
* preserve filters and search results on navigation ([765976c](https://github.com/andreyhideki/vitrolaMusic/commit/765976c06c521e3a85a6491245e3968d0258750d))
* remove excluir da home, limpar busca e atualiza README ([09229f3](https://github.com/andreyhideki/vitrolaMusic/commit/09229f372b0af04a2a55de655774569adbf7abab))
* reordenação de playlist por arrastar e soltar e atalho do player para a origem ([9a09d1e](https://github.com/andreyhideki/vitrolaMusic/commit/9a09d1ed8b42368bd4c7f534d668b5da44a78a79))
* saída de áudio ("Tocar em") e novo estilo das setas ([8c58890](https://github.com/andreyhideki/vitrolaMusic/commit/8c5889046a16cc71ae320faccd3c1a2761c36e38))
* transforma biblioteca em home e amplia resultados da busca ([d69f64d](https://github.com/andreyhideki/vitrolaMusic/commit/d69f64da10fc5eddfa5276f6be0445d134467163))
* uso de disco na home e limpeza automática de faixas não tocadas ([727a648](https://github.com/andreyhideki/vitrolaMusic/commit/727a64832029e9a5d66a0f0aca997f6bfb3ebc6b))
* versão do app nas Configurações e "Forçar atualização" ([29de3e1](https://github.com/andreyhideki/vitrolaMusic/commit/29de3e169baac937edc181a414bd00ae0760491f))


### Correções

* **apk:** seek no WebView sem pular o início do arquivo duas vezes ([4561adf](https://github.com/andreyhideki/vitrolaMusic/commit/4561adf87aefdf0ab2ced40726c83d26c1a588e2))
* layout do player no tablet e fechar Configurações ao salvar ([733ba6b](https://github.com/andreyhideki/vitrolaMusic/commit/733ba6b16aa5568e9fefa83a27f261e89e7d97e4))
* make usa o Docker Desktop no WSL2 em vez do Docker Engine do WSL ([760d913](https://github.com/andreyhideki/vitrolaMusic/commit/760d91335cb2ebded7f07a075037a593c89b440c))
* mantém volume ao trocar de faixa ([fef94df](https://github.com/andreyhideki/vitrolaMusic/commit/fef94df1a46a6c40c2df0d0feca501e67c4c5e2d))
* move menu Paranoic para o final junto a Configurações ([da085d7](https://github.com/andreyhideki/vitrolaMusic/commit/da085d7074939f9ca6bcbfbabf9fd40c358ed95e))
* oculta scrollbar horizontal do menu e reposiciona botão de collapse ([26bb474](https://github.com/andreyhideki/vitrolaMusic/commit/26bb4742359c2a80148a978f7b20737756e3f413))
* padroniza ícones do player e navegação em círculos ([dca6c19](https://github.com/andreyhideki/vitrolaMusic/commit/dca6c199211bbd6d5997b152572c0c9683e8f855))
* sidebar com scroll independente e remove label Ver álbum da busca ([7d0d1c9](https://github.com/andreyhideki/vitrolaMusic/commit/7d0d1c9dc1b4825e1dd42c5fd38f49359e54f081))
* usa player_client=android e tenta download sem cookies primeiro para contornar SABR ([7fc3d19](https://github.com/andreyhideki/vitrolaMusic/commit/7fc3d19298e54285214e02a127c008fdfeb765b0))


### Desempenho

* tela do álbum abre pela cópia do catálogo salva na importação ([8997c31](https://github.com/andreyhideki/vitrolaMusic/commit/8997c317db481e5eee2ea413e256ea5574b7c956))
