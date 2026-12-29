# Vivver · Contador de agendas

Extensão para **Chrome e Edge** que soma as vagas do mês exibido no Vivver de Contagem. O resumo aparece junto à legenda do calendário e acompanha as trocas de agenda e de mês.

[Baixar o projeto em ZIP](https://github.com/r4mondev/vivver-contador/archive/refs/heads/main.zip) · [Como instalar](#como-instalar) · [Testes](#testes)

![Agenda fictícia com 163 vagas disponíveis, 125 utilizadas, uma bloqueada, três feriados e total de 288](docs/demonstracao.png)

*A imagem mostra uma agenda de teste com dados fictícios.*

## Como instalar

1. Baixe o ZIP acima e extraia a pasta para um local permanente.
2. Abra `chrome://extensions` no Chrome ou `edge://extensions` no Edge.
3. Ative o **Modo do desenvolvedor** e clique em **Carregar sem compactação** ou **Carregar descompactado**.
4. Selecione a pasta [`src`](src/) dentro do projeto extraído. Ela contém o arquivo `manifest.json`.
5. Atualize a aba do [Vivver de Contagem](https://www.contagem-mg.vivver.com/desktop) e abra a agenda de serviço.

Se você recebeu o pacote de instalação `vivver-contador-1.0.0.zip`, selecione a pasta `extensao` no passo 4. O [guia de instalação](docs/LEIA-PRIMEIRO.html) pode ser aberto no navegador depois de extrair o ZIP. Em um computador com instalação restrita, consulte a equipe de TI.

## Como conferir o total

**Total geral = disponíveis + utilizadas.** Na demonstração, 163 + 125 = **288**. A vaga bloqueada e os três feriados aparecem em separado.

| Cor da etiqueta | Situação | Entra no total geral? |
| --- | --- | :---: |
| Verde | Disponível | Sim |
| Laranja | Utilizada | Sim |
| Preto | Bloqueada | Não |
| Vermelho | Feriado | Não |

O contador lê as quantidades nas etiquetas dos dias do mês. Ele ignora os números dos dias, a tabela de horários e as informações repetidas nos balões de detalhes. Se houver duas agendas visíveis, cada uma recebe o próprio resumo.

Na primeira utilização, confira uma agenda pequena e troque de mês para verificar a atualização. Se o calendário já carregou e o painel ainda pede uma conferência, clique em **Recontar**. Mudanças nas cores ou na estrutura do Vivver podem impedir a leitura.

## Privacidade

A extensão roda apenas em `https://www.contagem-mg.vivver.com/*`. Faz a contagem no navegador, sem pedir credenciais, guardar histórico, enviar os totais a outro servidor ou alterar a agenda. Ao relatar um problema, use dados fictícios e preserve as informações de pacientes e profissionais.

## Testes

Para usar a extensão, basta carregar a pasta no navegador. Para executar os testes de cálculo e integração, use Node.js 20 ou superior e npm na raiz do projeto.

```sh
npm ci --ignore-scripts
npm test
```

O [núcleo de cálculo](src/contador-core.js) valida cores, datas e quantidades. Os testes de integração exercitam o [painel](src/contador.js) em uma [agenda fictícia](tests/fixture.html). O Happy DOM simula as dimensões da página e pula a verificação de largura.

Para conferir a renderização no Chromium, use Python 3 com Playwright e execute os comandos abaixo. A suíte intercepta as requisições e usa a agenda fictícia local.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/browser_test.py
```

O script também aceita o caminho de um Chromium local na variável `VIVVER_TEST_CHROMIUM`. Os resultados e as capturas ficam em `build/`. Os testes locais não validam a sessão autenticada do Vivver.

## Pacote de instalação

Depois de executar `npm test`, rode `python3 build_package.py`. O script verifica o manifesto e cria `vivver-contador-1.0.0.zip` na pasta acima do projeto. Ele reúne a extensão, o guia de instalação e os arquivos de desenvolvimento.
