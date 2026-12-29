# Vivver · Contador de agendas

Extensão para Chrome e Edge que soma as vagas do mês exibido no Vivver de Contagem. A faixa começa na legenda, embaixo do calendário. Use a seta ao lado do total para movê-la para o topo ou trazê-la de volta.

**[Baixar assistente de instalação · versão 1.1.0](https://github.com/r4mondev/vivver-contador/releases/download/v1.1.0/instalar-vivver-contador-1.1.0.html)**

Abra o arquivo HTML no Chrome ou Edge e escolha onde preparar a pasta. O assistente já contém a extensão e funciona offline. Você conclui a ativação no navegador.

[![Baixar só a extensão (ZIP)](docs/baixar-extensao.svg)](https://github.com/r4mondev/vivver-contador/releases/download/v1.1.0/vivver-contador-extensao-1.1.0.zip)

[Como instalar](#como-instalar) · [Atualizar a versão anterior](#como-atualizar) · [Projeto completo](https://github.com/r4mondev/vivver-contador/archive/refs/heads/main.zip)

![Resumo na legenda com 163 vagas disponíveis, 125 utilizadas, uma bloqueada, três feriados e total de 288](docs/demonstracao.png)

*Agenda fictícia. A seta muda a posição da faixa e o botão circular refaz a contagem.*

## Como instalar

1. **Escolha uma forma de preparar a pasta.** Abra o [assistente](https://github.com/r4mondev/vivver-contador/releases/download/v1.1.0/instalar-vivver-contador-1.1.0.html), clique em **Escolher local e preparar** e autorize a gravação. Se preferir, extraia o [ZIP da extensão](https://github.com/r4mondev/vivver-contador/releases/download/v1.1.0/vivver-contador-extensao-1.1.0.zip) em uma pasta permanente.
2. Abra `chrome://extensions` no Chrome ou `edge://extensions` no Edge.
3. Ative o **Modo do desenvolvedor** e clique em **Carregar sem compactação** ou **Carregar descompactado**.
4. Selecione a pasta **Vivver Contador 1.1.0** criada pelo assistente ou a pasta extraída que contém `manifest.json`. Mantenha essa pasta no computador.
5. Atualize a aba do [Vivver de Contagem](https://www.contagem-mg.vivver.com/desktop) e abra uma agenda de serviço.

Se o assistente não puder gravar a pasta, use o ZIP. Se o computador bloquear extensões locais, consulte a equipe de TI. O GitHub distribui os arquivos e a ativação é feita no navegador.

Quem baixou o código completo pode carregar a pasta [`src`](src/). O pacote de desenvolvimento gerado localmente inclui uma cópia dessa pasta com o nome `extensao`. O [guia de instalação](docs/LEIA-PRIMEIRO.html) pode ser aberto offline.

## Como atualizar

Se a versão 1.0.0 já está instalada, [baixe o novo ZIP](https://github.com/r4mondev/vivver-contador/releases/download/v1.1.0/vivver-contador-extensao-1.1.0.zip). Guarde uma cópia da pasta anterior. Extraia o conteúdo na mesma pasta que já está carregada no navegador, substituindo os arquivos da extensão. Confira se o novo `manifest.json` ficou no mesmo lugar do antigo.

Na página de extensões, clique em **Recarregar** no cartão do Vivver Contador e atualize a aba do Vivver. Confira se aparece a versão **1.1.0**. Evite manter duas cópias ativas. A [versão 1.0.0](https://github.com/r4mondev/vivver-contador/releases/tag/v1.0.0) continua disponível.

## Como usar

- **Seta para cima ou para baixo** alterna entre o topo do calendário e a legenda. A escolha vale para as agendas desse perfil do navegador. Se o armazenamento estiver indisponível, a mudança vale para a página aberta.
- **Seta circular** refaz a contagem. Se a agenda ainda estiver carregando, aguarde. Traços no lugar dos números indicam que ainda não há um resultado válido.
- No topo, a legenda do Vivver permanece visível. Embaixo, a faixa ocupa o lugar de uma legenda simples. Se houver controles adicionais, a extensão mantém os controles e mostra o resumo em separado. Se a legenda não for identificada, a faixa fica abaixo do calendário.

## Como conferir o total

**Total geral = disponíveis + utilizadas.** No exemplo, 163 + 125 = **288**. A vaga bloqueada e os três feriados aparecem em separado.

| Cor da etiqueta | Situação | Entra no total geral? |
| --- | --- | :---: |
| Verde | Disponível | Sim |
| Laranja | Utilizada | Sim |
| Preto | Bloqueada | Não |
| Vermelho | Feriado | Não |

O contador lê as quantidades nas etiquetas dos dias do mês. Ignora os números dos dias, a tabela de horários e as informações repetidas nos balões de detalhes. Cada calendário visível recebe seu próprio resumo.

Na primeira utilização, confira uma agenda pequena, mude de mês e teste a seta de posição. Alterações na estrutura ou nas cores do Vivver podem impedir a leitura.

## Privacidade

A extensão roda apenas em `https://www.contagem-mg.vivver.com/*`. A permissão `storage` guarda somente a posição escolhida no perfil local do navegador. A extensão calcula os totais na página, sem guardar histórico de agendas, solicitar credenciais, transmitir dados ou alterar registros.

O assistente é opcional e separado da extensão. Ele usa a autorização de pasta para criar e conferir os arquivos locais. Não precisa de acesso ao Vivver. Ao informar um problema, use dados fictícios.

## Testes e pacotes

Para usar o contador, basta instalar a extensão. Para desenvolver, use Node.js 20 ou superior, npm e Python 3.10 ou superior. Execute na raiz do projeto.

```sh
npm ci --ignore-scripts
npm test
python3 build_package.py
```

O [núcleo de cálculo](src/contador-core.js) valida cores, datas e quantidades. Os testes de integração exercitam o [painel](src/contador.js) em uma [agenda fictícia](tests/fixture.html). O Happy DOM simula a geometria e pula a verificação de largura. Para testar a renderização e o assistente, execute também os comandos abaixo.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/browser_test.py
python3 tests/instalacao_test.py
```

A variável `VIVVER_TEST_CHROMIUM` aceita o caminho de um Chromium local. A suíte usa uma agenda fictícia, simula a API de preferências e testa a gravação do assistente em uma pasta isolada com seletor simulado. Não há acesso à sessão autenticada do Vivver.

| Arquivo gerado | Conteúdo |
| --- | --- |
| `build/vivver-contador-extensao-1.1.0.zip` | Manifesto na raiz, scripts, folha de estilos e ícones. |
| `build/instalar-vivver-contador-1.1.0.html` | Assistente offline com os mesmos arquivos da extensão. |
| `../vivver-contador-1.1.0.zip` | Pacote completo com extensão, guia e código-fonte. |
