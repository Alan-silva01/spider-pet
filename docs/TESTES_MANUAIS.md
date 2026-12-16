# Testes manuais

Roteiros numerados por marco. Marque com `[x]` o que passou e anote o sistema, os monitores e a escala usados.

## Marco 1: esqueleto do app

Preparação: `npm install` e depois `npm run tauri dev` na pasta do projeto.

1. [ ] O app abre **sem janela visível** e aparece uma **gota** na barra de menus (macOS) ou na bandeja (Windows).
2. [ ] No macOS, **não** aparece ícone no Dock.
3. [ ] Clique na gota: o menu mostra Pausar, Fazer ele dormir, Beber água agora, Resumo do dia, Configurações… e Sair.
4. [ ] Clique em **Configurações…**: abre a janela de configurações com seu nome, o nome "Teia" e o caminho do arquivo de config.
5. [ ] Ligue **Modo depuração**. Na hora, sem reiniciar, cada monitor ganha:
   - moldura verde em volta da tela inteira;
   - linha laranja tracejada "chão" logo acima do Dock/barra de tarefas;
   - quadro no canto superior esquerdo com "monitor N de M", escala e medidas.
6. [ ] **Clique atravessa:** com a moldura visível, clique em ícones da área de trabalho, em janelas e no texto de outros apps. Tudo deve responder normalmente, como se o Spider-Pet não existisse.
7. [ ] **Não rouba o foco:** comece a digitar num editor de texto e ligue/desligue o modo depuração pelas configurações. Clique de volta no editor: o texto continua indo para o editor.
8. [ ] **Sempre no topo:** abra e maximize outra janela. A moldura verde continua visível por cima.
9. [ ] Mude seu nome nas configurações, feche a janela e abra de novo: o nome novo continua lá.
10. [ ] Encerre (bandeja → Sair) e rode `npm run tauri dev` de novo: o nome continua salvo.
11. [ ] **Pausar:** bandeja → Pausar. A moldura some e o item vira "Retomar". Retomar: a moldura volta.
12. [ ] Fechar a janela de configurações **não** encerra o app (a gota continua na bandeja).
13. [ ] **Config corrompida:** com o app fechado, abra o `config.json` e apague uma chave `}` do final. Abra o app e as configurações: aparece um aviso amarelo, os valores voltam ao padrão e existe um arquivo `config.json.corrompido-…` na mesma pasta.

### Com 2 monitores (ou mais)

14. [ ] Cada monitor mostra **a sua** moldura e "monitor 1 de 2", "monitor 2 de 2".
15. [ ] Monitores com **escala diferente** (ex.: notebook Retina + monitor externo comum): no quadro, os limites em v de um monitor terminam onde os do outro começam (sem buraco).
16. [ ] **Desplugar** o monitor externo com o app aberto: em até 2 s a janela dele some, sem erro. **Plugar** de novo: em até 2 s a moldura volta.
17. [ ] Mudar a resolução ou a escala nas configurações do sistema: em até 2 s a moldura se ajusta ao novo tamanho.

### Específico do macOS

18. [ ] Trocar de mesa (Spaces) com Ctrl+→: a moldura aparece em todas as mesas.
19. [ ] Com um app em **tela cheia** (verde da janela): anotar se a moldura aparece por cima. (Esconder em tela cheia é do marco 6; aqui é só observação.)

### Específico do Windows

20. [ ] Não aparece botão na barra de tarefas.
21. [ ] A gota aparece colorida na bandeja (perto do relógio); pode estar escondida na setinha "^".
22. [ ] Com escalas 150% e 100% em monitores lado a lado, conferir o item 15.

### Resultado registrado (marco 1)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt | só a inicialização, verificada pelo Claude nos logs (app sobe, acha 1 monitor, cria a config, CPU 0%) | itens 1 a 22 pendentes de teste pelo usuário |

## Marco 2: personagem em cena

Preparação: `npm run tauri dev`. Para ver só o personagem, desligue o modo depuração nas configurações. Com ele ligado, aparece também uma caixa com estado, posição e quadros por segundo.

1. [ ] Ao abrir, o Teia **cai do alto** do monitor principal e **pousa agachado** com uma mão no chão, logo acima do Dock/barra de tarefas.
2. [ ] Ele alterna sozinho entre **ficar parado** (respira, olha em volta), **andar** e às vezes **correr**. Nunca faz a mesma coisa três vezes seguidas.
3. [ ] Andando, ele fica **de lado** e os pés não "patinam"; parado, fica **três-quartos** virado para você.
4. [ ] As transições entre parado, andando e correndo são suaves (sem estalos de pose).
5. [ ] Ao chegar na **borda da tela**, ele para e depois vai para o outro lado. Não sai da tela.
6. [ ] Há uma **sombra** suave embaixo dos pés.
7. [ ] Os cliques continuam atravessando o personagem (clique num ícone que esteja atrás dele).
8. [ ] **Bandeja → Fazer ele dormir**: ele senta, abaixa a cabeça e aparecem "z z Z". O item muda para **Acordar**. Clicando em Acordar, ele levanta e volta a andar.
9. [ ] **Dormir sozinho**: nas configurações, ponha "Dormir depois de" = 1 minuto. Não mexa no mouse nem no teclado por cerca de 1 minuto: ele dorme. Mexa o mouse: em até 5 s ele acorda.
10. [ ] **Tamanho**: arraste o controle "Tamanho" nas configurações. Ele cresce/encolhe na hora, continua com os pés no chão.
11. [ ] **Pausar** pela bandeja: ele some. **Retomar**: volta de onde estava.

### Com 2 monitores

12. [ ] Ele **atravessa** para o outro monitor andando, sem sumir nem pular. Bem em cima da fronteira, metade do corpo aparece em cada tela.
13. [ ] Se o monitor vizinho tem o chão **mais baixo** (ex.: monitor externo mais alto que o notebook, alinhado pelo topo), ele **cai** ao passar e pousa no chão do outro.
14. [ ] Se o chão vizinho é **mais alto**, ele trata como parede e volta.
15. [ ] Com **escalas diferentes** (Retina + externo), ele tem o mesmo tamanho aparente dos dois lados no macOS; no Windows, mesmo tamanho em pixels físicos.
16. [ ] **Desplugar** o monitor em que ele está: ele reaparece caindo no monitor principal.

### Resultado registrado (marco 2)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt, Retina 2x | verificado pelo Claude nos logs: WebGL inicia, primeiro quadro chega no estado `fall`, sem erros de JavaScript; testes automáticos de física, animação e comportamento passam | itens 1 a 16 pendentes de teste visual pelo usuário |

## Marco 3: lembretes e configurações

Dica: para não esperar 1 hora, ponha "Água → A cada" em **5 min** nas configurações. O primeiro lembrete nunca aparece nos primeiros 90 s depois de abrir o app.

1. [ ] **Bandeja → Resumo do dia**: ele acena e aparece o balão "Hoje: N de 8 copos de água, Alan." com o botão **Ok**.
2. [ ] **Clique só no balão**: com o balão aberto, clique em algo atrás do personagem, fora do balão. O clique chega no app de baixo. Passe o mouse sobre os botões: eles reagem (borda/cor).
3. [ ] Clique em **Ok**: o balão some e ele volta a passear.
4. [ ] **Bandeja → Beber água agora**: ele bebe num copinho e comemora. O topo do menu da bandeja passa a dizer "Hoje: 1 de 8 copos de água" (e, no macOS, aparece `1/8` ao lado da gota).
5. [ ] **Lembrete de água** (com intervalo de 5 min): ele para, vira para você, acena, e aparece "Bebeu água, Alan?" com **Sim** e **Depois**.
6. [ ] Com o balão aberto, mude **seu nome** nas configurações: a frase do balão muda na hora.
7. [ ] **Sim**: ele bebe e comemora; o contador sobe 1.
8. [ ] No próximo lembrete, **Depois**: ele fica triste, o contador não muda, e o lembrete volta depois da soneca (padrão 15 min; ponha 1 min para testar).
9. [ ] Deixe um lembrete sem responder por 3 min: o balão some sozinho.
10. [ ] **O app nunca clica sozinho** em nada.
11. [ ] Feche o app (Sair) e abra de novo: o contador de copos de hoje continua o mesmo.
12. [ ] **Almoço**: ponha o horário para daqui a 2 min. Na hora, aparece "Hora do almoço, Alan!" com **Bora!** e **Depois**. "Bora!" faz ele comemorar e não repete mais hoje.
13. [ ] **Pausas**: ligue 20-20-20 e ponha "Alongar a cada" = 10 min (dentro do horário e dos dias marcados): aparecem os avisos de olhos e de alongar. "Feito" no alongar faz ele alongar junto.
14. [ ] **Me deixa em paz por 1h** (nas configurações): nenhum lembrete aparece; o texto mostra até que horas. "Voltar a lembrar agora" desfaz.
15. [ ] **Dias e horários**: desmarque o dia de hoje na água: o lembrete de água não aparece mais.
16. [ ] **Restaurar padrões** volta tudo; **Abrir pasta da config** abre o Finder/Explorer com `config.json` e `stats.json`.
17. [ ] Se você ficar mais de 2 min sem mexer no computador, nenhum lembrete aparece até você voltar.

### Com 2 monitores

18. [ ] Com ele no monitor 2, peça o **Resumo do dia**: o balão aparece no monitor 2 e o **Ok** funciona.

### Resultado registrado (marco 3)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt | verificado pelo Claude: app recarrega sem erros, `stats.json` criado; testes automáticos do agendador (14), do diretor (8) e do Rust (stats, áreas clicáveis) passam | itens 1 a 18 pendentes de teste visual pelo usuário. Ponto de atenção: confirmar no item 2 que o clique no botão funciona numa janela que não recebe foco (macOS) |

## Marco 4: teia e cursor real

Preparação: ponha "Água → A cada" em 5 min. Para ver a puxada de verdade no macOS, libere a **Acessibilidade** (Configurações → Permissões → Abrir Ajustes). Em modo de desenvolvimento, quem precisa da permissão é o **app do terminal** que rodou `npm run tauri dev`. Depois de liberar, feche e abra o Spider-Pet.

1. [ ] **Primeira vez no macOS**: as configurações abrem sozinhas com "Bem-vindo" e a explicação das permissões. "Entendi" esconde e não aparece mais.
2. [ ] O status da Acessibilidade aparece como "liberada" ou "não liberada" e muda sozinho (em até 3 s) depois de mexer nos Ajustes.
3. [ ] **Sem permissão** (ou com "Deixar a teia puxar" desligado): no lembrete de água, ele acena, lança a teia **até perto do botão Sim**, segura um instante e solta. O mouse **não** se mexe.
4. [ ] **Com permissão**: com o mouse longe do balão, no lembrete ele acena, lança a teia **no seu cursor**, a teia gruda e o ponteiro é **puxado suavemente** (começa devagar, acelera e freia) até o centro do **Sim**. A teia acompanha o ponteiro e mostra fios extras enquanto puxa.
5. [ ] Ao chegar, **nada é clicado**. O botão fica com o mouse em cima, esperando o seu clique.
6. [ ] **Cancelar mexendo o mouse**: durante a puxada, puxe o mouse com vontade para o lado contrário. A puxada para na hora e a teia solta.
7. [ ] **Cancelar com Esc**: durante a puxada, aperte Esc. Ela para.
8. [ ] **O Esc continua funcionando nos outros apps** fora da puxada (ex.: fechar um diálogo no navegador).
9. [ ] **Digitando**: deixe o lembrete chegar enquanto você digita sem parar. A teia só aponta; o mouse não se mexe.
10. [ ] Clicar **Sim** com a teia ainda puxando: a teia solta e ele bebe a água.
11. [ ] Se o cursor já estiver em cima do Sim, ele não lança a teia.
12. [ ] Tremidinha normal da mão durante a puxada **não** cancela.

### Com 2 monitores

13. [ ] Personagem num monitor e cursor no outro: a teia atravessa a fronteira (aparece nos dois) e a puxada leva o cursor de um monitor para o outro sem pular.
14. [ ] (Windows) Escalas diferentes: o cursor para exatamente no centro do Sim nos dois monitores.

### Resultado registrado (marco 4)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt | verificado pelo Claude: app recarrega sem erros; log mostra Acessibilidade = "não" (então o modo esperado é "apontar"); testes automáticos do detector de cancelamento (com atraso de leitura, tremor, puxar para trás e para o lado), do easing e das fases da teia passam | itens 1 a 14 pendentes de teste pelo usuário; a puxada real só funciona depois de liberar a Acessibilidade |

## Marco 5: balanço e física entre telas

Preparação: `npm run tauri dev`. Com o modo depuração ligado, a caixa de estado mostra `swing` durante o balanço. O terminal mostra "balanço: de x=… para x=…" e "pousou em x=…".

1. [ ] De vez em quando (mais ou menos uma ação em cada seis), ele **lança a teia para o alto** da tela, **pula**, balança como um pêndulo, **solta** e voa até o outro lado.
2. [ ] Enquanto balança, o corpo fica **alinhado com a teia** (pendurado pela mão), e a teia vai da mão até o ponto no topo da tela.
3. [ ] Ao soltar, a ponta da teia volta para o alto e some; ele voa em arco e **pousa agachado** quando a queda é forte.
4. [ ] Ele **não passa por baixo do Dock/barra de tarefas** e não atravessa o chão.
5. [ ] A cabeça **não sai pelo topo** da tela (para abaixo da barra de menus).
6. [ ] Nenhum "teleporte": o movimento é contínuo do começo ao fim.
7. [ ] Ele pousa perto de onde mirou (no terminal, "pousou em" fica perto de "destino").
8. [ ] Balanço não interrompe lembretes: se um lembrete vencer durante o balanço, ele espera pousar e então mostra o balão.
9. [ ] Ele não dorme no meio de um balanço.

### Com 2 monitores

10. [ ] Ele **balança de um monitor para o outro**: a teia e o corpo aparecem nas duas telas durante a travessia, sem salto.
11. [ ] Monitores de alturas diferentes: o arco não "some" na área que não existe abaixo do monitor menor; ele pousa no chão do outro monitor.
12. [ ] Ele prefere ir para o outro monitor (alvos em outros monitores têm mais peso).

### Resultado registrado (marco 5)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt | verificado pelo Claude no log do app real: 4 balanços em 2 min, pousos a 0, 13, 16 e 1 v do destino, sem erros; testes automáticos: corda, energia do pêndulo, previsão de pouso, balanço completo para os dois lados e entre 2 monitores de alturas diferentes, sem atravessar o chão e sem passos maiores que 25 v | itens 1 a 12 pendentes de olhar pelo usuário |

## Marco 6: janelas e paredes

Para ver o lembrete de água na hora (com a teia puxando o cursor): bandeja → **Lembrar de água agora**.

Preparação: deixe 2 ou 3 janelas normais abertas (não maximizadas, não em tela cheia), com o topo bem abaixo da barra de menus. Com o modo depuração ligado, os topos onde ele pode ficar aparecem como **linhas verdes**. O terminal mostra "escalada: começou/terminou" e "zip: começou/terminou".

### Escalar

1. [ ] Andando até a borda da tela, às vezes ele **sobe pela borda**: de perfil, **olhando para a borda** (a parede), as mãos encostando nela, mão sobre mão como numa escada, sem escorregar enquanto o corpo sobe.
1a. [ ] Pendurado, ele olha para você e desce **lançando a teia longe e saindo balançando** para dentro da tela (só pula se não houver espaço). Ao lançar, continua **agarrado na parede**, olha para trás e lança com **um braço só**.
1b. [ ] Toda vez que lança a teia (balanço, zip e lembrete de água), ele fica de lado para o alvo, gira o braço por cima do ombro e **a teia sai da mão** na hora em que ela solta.
1c. [ ] Pendurado na teia (balanço e zip), as **duas mãos ficam juntas no fio**, em todo o balanço.
2. [ ] Com uma janela que desce até perto do Dock/barra de tarefas, ele às vezes anda até a **lateral** dela, sobe e **fica em pé no topo**.
3. [ ] Ele não escala janelas que ficam "flutuando" longe do chão.

### Andar em cima das janelas

4. [ ] Às vezes ele **lança a teia** no topo de uma janela e é **puxado até lá** (zip), pousando em pé.
5. [ ] Em cima da janela ele anda e, chegando na beira, **cai** e pousa no chão (ou em outra janela embaixo).
6. [ ] Andando no chão, ele **passa na frente** das janelas (não bate nelas).
7. [ ] **Arraste a janela** com ele em cima: ele vai junto.
8. [ ] **Feche ou minimize** a janela com ele em cima: ele cai.
9. [ ] Ponha outra janela **na frente**, cobrindo parte do topo: a linha verde some naquele trecho e ele não para ali.
10. [ ] Janela **maximizada** não vira plataforma (não há espaço para ele acima dela).
11. [ ] Balançando na teia, ele passa na frente das janelas sem enganchar; depois de soltar, pode pousar em cima de uma.

### Tela cheia

12. [ ] Padrão: com um app em tela cheia, ele **continua aparecendo** e os lembretes seguem normais.
13. [ ] Ligando "Sumir quando um app estiver em tela cheia" nas configurações: em tela cheia ele some daquele monitor, aparece de novo ao sair, e um lembrete que vence durante a tela cheia só aparece depois.
14. [ ] Pausar e retomar pela bandeja com a opção ligada e um app em tela cheia: ele não reaparece por cima da tela cheia.

### Privacidade

15. [ ] No terminal, nenhuma linha mostra título de janela ou nome de app (só "janelas: N visíveis").
16. [ ] (macOS) Nenhum pedido de Gravação de Tela aparece.

### Com 2 monitores / Windows

17. [ ] Janelas no segundo monitor também viram plataformas; ele escala o degrau entre monitores de alturas diferentes.
18. [ ] (Windows) Janelas de outras áreas de trabalho virtuais não viram plataformas; a barra de tarefas não é janela.

### Resultado registrado (marco 6)

| Data | Sistema | Monitores / escala | Itens que passaram | Observações |
|---|---|---|---|---|
| 16/12/2026 | macOS 26.2 (Apple Silicon) | 1 × 1440×900 pt | verificado pelo Claude: lista de janelas chega (log "janelas: 2 visíveis"); o Antigravity em tela cheia foi detectado corretamente (1440×900); no app real, 4 escaladas de borda seguidas (subiu, pendurou, pulou, pousou), sem erros; custo da leitura 0,5 ms; código Windows (FFI) compila para `x86_64-pc-windows-msvc`; 10 testes automáticos novos (plataformas, mão única, escalada de janela/borda/degrau entre monitores, zip, balanço com janelas) | itens 1 a 18 pendentes de olhar pelo usuário; zip e janelas não foram vistos no app real porque o editor estava em tela cheia (sem janelas com topo livre) |

## Marco 8: IA opcional

Precisa de uma chave da API do Claude (console.anthropic.com → API Keys).

1. [ ] Com a IA **desligada** (padrão): bandeja → **Conversar com o Teia…** → escreva algo → aparece "A IA está desligada..." e nada é enviado. (Opcional: `lsof -i -n -P | grep spider-pet` não mostra conexões.)
2. [ ] Configurações → IA → cole a chave → **Guardar** → a situação vira "chave guardada" e o campo fica vazio. O `config.json` **não** contém a chave.
3. [ ] Marque **Ligar a IA**. Na conversa, pergunte "me dá uma ideia de almoço": a resposta vem em até 2 frases, na janelinha e no balão do Teia (que acena), com botão **Ok**.
4. [ ] Bandeja → **Beber água agora**: depois de beber e comemorar, ele comenta em uma frase (ex.: citando os copos de hoje).
5. [ ] Ponha "Mensagens por dia" = 1, mande duas mensagens: a segunda responde "Já conversamos bastante hoje (1 mensagens)...".
6. [ ] Chave errada (Guardar uma chave inventada com 30+ caracteres): "A chave da IA não foi aceita...".
7. [ ] Sem internet (Wi-Fi desligado): "Estou sem internet agora..." e o app segue normal (andando, lembretes).
8. [ ] **Apagar** a chave → situação "sem chave"; conversar → "Falta a chave da IA...".
9. [ ] Com um lembrete aberto, a resposta da conversa aparece só na janelinha (o balão do lembrete não some).
