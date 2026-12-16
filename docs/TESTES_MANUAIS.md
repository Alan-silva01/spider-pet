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
