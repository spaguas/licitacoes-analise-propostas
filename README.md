# Análise de Propostas · SP Águas

Sistema web que lê o **edital** e o **Termo de Referência (TR)** de uma licitação, lista os **requisitos de cada item (ou lote)**, lê as **propostas** dos fornecedores e monta um **checklist** dizendo o que atende e o que não atende, sempre com a **evidência** (página e trecho) de cada resultado.

> O sistema **sugere**. A decisão é sempre de quem conduz a licitação: pregoeiro(a) no pregão; agente ou comissão de contratação, comissão julgadora ou leiloeiro(a) nas outras modalidades (Lei 14.133/2021, art. 8º e art. 31).

---

## Sumário

1. [O que você precisa ter](#1-o-que-você-precisa-ter)
2. [Instalação (primeira vez)](#2-instalação-primeira-vez)
3. [Configurar as IAs no New API](#3-configurar-as-ias-no-new-api)
4. [Ligar e desligar no dia a dia](#4-ligar-e-desligar-no-dia-a-dia)
5. [Como usar o sistema](#5-como-usar-o-sistema)
6. [Atualizar para uma versão nova](#6-atualizar-para-uma-versão-nova)
7. [Comandos úteis](#7-comandos-úteis)
8. [Configurações do arquivo `.env`](#8-configurações-do-arquivo-env)
9. [Segurança, dados e LGPD](#9-segurança-dados-e-lgpd)
10. [Backup](#10-backup)
11. [Problemas comuns e soluções](#11-problemas-comuns-e-soluções)
12. [Versionamento no GitHub da SP Águas](#12-versionamento-no-github-da-sp-águas)
13. [Estrutura do projeto](#13-estrutura-do-projeto)
14. [Para quem vai programar](#14-para-quem-vai-programar)

---

## 1. O que você precisa ter

### Computador

| Item | Mínimo | Recomendado |
|---|---|---|
| Sistema | Windows 10 (22H2) ou Windows 11, 64 bits | Windows 11 |
| Memória (RAM) | 8 GB | **16 GB** (só se for ligar a IA local opcional, o Ollama) |
| Espaço livre em disco | **10 GB** | 20 GB (25 GB com a IA local opcional) |
| Processador | Com virtualização ativada na BIOS (quase todos os atuais) | Igual ao mínimo |
| Internet | Necessária na instalação e para as IAs na nuvem | Igual ao mínimo |

### Programas

| Programa | Para quê | Como instalar |
|---|---|---|
| **Docker Desktop** (com **WSL 2**) | Roda todo o sistema em "containers": você não instala banco, Node ou Python à mão | No PowerShell: `winget install Docker.DockerDesktop` (ou baixe em docker.com). Reinicie o computador depois. |
| **PowerShell** | Rodar os scripts de instalação | Já vem no Windows |
| VS Code (opcional) | Editar o arquivo `.env` com conforto | `winget install Microsoft.VisualStudioCode` |

Depois de instalar o Docker Desktop, abra-o uma vez e espere aparecer **"Engine running"** (barra inferior). Para conferir, no PowerShell:

```powershell
docker --version
docker compose version
```

Os dois comandos precisam mostrar uma versão. Se der erro, o Docker Desktop não está aberto.

> **Memória do Docker:** só com a IA local opcional (Ollama) o Docker precisa de pelo menos **6 GB**. No WSL 2 ele usa até metade da RAM do Windows (8 GB num computador de 16 GB), o que já basta.

### Contas e chaves das IAs

| IA | Papel no sistema (apelido) | Custo | Onde conseguir a chave |
|---|---|---|---|
| **GPT** (OpenAI) | `ia-forte`: requisitos com regra composta, julgamento, pesquisa na internet | Pago (por uso) | platform.openai.com → API keys |
| **Embeddings** (OpenAI) | `ia-embeddings`: rede neural do de-para (`text-embedding-3-small`) | Centavos | A mesma chave da OpenAI |
| **DeepSeek** | `ia-media`: leitura das propostas; divide os requisitos com a `ia-forte` | Centavos | platform.deepseek.com |
| **Gemini Flash-Lite** (Google) | `ia-leve`: linhas simples do TR e habilitação, só documentos públicos (edital/TR) | Gratuito (com limites) | aistudio.google.com → Get API key |

> As chaves dos provedores ficam **só dentro do New API** (o "painel das IAs"). O sistema só conhece **um token**, o do New API.

### Portas que precisam estar livres

| Porta | O que é |
|---|---|
| **8080** | O sistema (telas) |
| **3000** | New API (painel das IAs) |
| **3001** | API do sistema (uso interno) |

Para ver o mapa completo (porta no Windows, porta no container, quem pode acessar, se está respondendo e conflitos): `powershell -ExecutionPolicy Bypass -File .\mapear-portas.ps1`.

O instalador para automaticamente outros containers que estejam usando essas portas.

---

## 2. Instalação (primeira vez)

Tudo é feito no **PowerShell**, com o **Docker Desktop aberto**.

### Passo 1: Extrair o projeto

```powershell
$zip = Get-ChildItem "$HOME\Downloads\licitacoes-spaguas*.zip" | Sort-Object LastWriteTime | Select-Object -Last 1
Expand-Archive -Path $zip.FullName -DestinationPath "$HOME\Documents" -Force
cd "$HOME\Documents\licitacoes-spaguas"
```

O projeto fica em `Documentos\licitacoes-spaguas`. Confira se os scripts estão lá:

```powershell
Get-ChildItem *.ps1
```

Devem aparecer `instalar.ps1`, `definir-token.ps1` e `trocar-senha.ps1`.

### Passo 2: Rodar o instalador

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1 -Limpar
```

O instalador:

1. confere se o Docker está aberto;
2. libera as portas 3000, 3001 e 8080;
3. com `-Limpar`, apaga instalações anteriores **deste sistema** (começa do zero);
4. **pergunta a senha do administrador** (os caracteres não aparecem na tela); use 8 ou mais caracteres, **sem `$` e sem `#`**;
5. cria o arquivo `.env` com todas as outras senhas geradas automaticamente;
6. constrói e liga os containers;
7. se a IA local opcional (Ollama) estiver ligada, baixa os modelos dela; sem ela, pula esta etapa;
8. espera o sistema responder e mostra **"Instalação concluída"**.

> Na primeira vez pode levar de 10 a 30 minutos, dependendo da internet.

### Passo 3: Configurar as IAs

Siga a seção [3. Configurar as IAs no New API](#3-configurar-as-ias-no-new-api).

### Passo 4: Entrar no sistema

Abra **http://localhost:8080** e entre com:

- **E-mail:** `admin@spaguas.sp.gov.br`
- **Senha:** a que você criou no Passo 2

> Digite a senha à mão. O preenchimento automático do navegador pode colocar uma senha antiga.

---

## 3. Configurar as IAs no New API

O **New API** é o "painel das IAs": guarda as chaves dos provedores e entrega cada pedido do sistema para a IA certa. Abra **http://localhost:3000**.

### 3.1 Assistente inicial (só na primeira vez)

1. Confira se aparece **PostgreSQL** → **Next**.
2. Crie o administrador do New API (usuário com **no máximo 12 caracteres**) → **Next**.
3. Escolha **Personal use mode** → **Next** → **Initialize system**.
4. Entre com o usuário que você criou.

### 3.2 Grupo (opcional, recomendado)

Em **Settings → Group Pricing**, clique em **Add group**, crie `licitacoes_ia` (Ratio `1`, Top-up ratio `1`, User selectable marcado) e clique em **Save group settings**. Se preferir, use o grupo `default`, que funciona igual. **O importante é que os canais e o token usem o mesmo grupo.**

### 3.3 Canais (uma IA por canal)

Em **Channels → Create Channel**, crie os canais abaixo. Em todos:
**Groups** = o seu grupo (`licitacoes_ia` ou `default`) · **Auto-disable** = desligado · depois de salvar, o ícone de liga/desliga precisa ficar **verde**.

| Canal | Type | Base URL | API Key | Models | Model Mapping (JSON) |
|---|---|---|---|---|---|
| GPT | OpenAI | padrão (`https://api.openai.com`) | `sk-...` da OpenAI | `ia-forte,ia-embeddings` | `{"ia-forte": "gpt-6.2-sol", "ia-embeddings": "text-embedding-3-small"}` |
| DeepSeek | DeepSeek | padrão | `sk-...` da DeepSeek | `ia-media` | `{"ia-media": "deepseek-flash"}` |
| Gemini | Google Gemini | **vazio** | `AIza...` | `ia-leve` | `{"ia-leve": "gemini-3.5-flash-lite"}` |

- **DeepSeek:** rápida e barata. As propostas vão para a nuvem sempre **mascaradas** (CPF, RG, telefone, e-mail e dados bancários escondidos). Confirme com a TI se é permitido.
- **Gemini gratuito:** recebe só edital e TR, que são públicos. Quando a cota diária acaba, o sistema passa a tarefa para a `ia-media` sozinho e só volta a tentar o Gemini depois de 60 minutos.
- **Sem chave do Gemini:** coloque `ia-forte,ia-embeddings,ia-leve` em **Models** do canal GPT e acrescente `"ia-leve": "gpt-6.2-sol"` ao mapeamento.

> **Parameter Override no canal da `ia-forte`:** não coloque `max_completion_tokens` (nem outro parâmetro fixo) no override desse canal. A **pesquisa na internet** usa a Responses API da OpenAI, que recusa esse parâmetro, e o botão "Pesquisar na internet" mostra o erro. Se o override for necessário para outra coisa, crie um canal separado igual ao GPT, com o modelo `ia-pesquisa` e o mapeamento `{"ia-pesquisa": "gpt-6.2-sol"}`, e coloque `PESQUISA_WEB_ALIAS=ia-pesquisa` no `.env`.

Teste cada canal no ícone de **velocímetro** do cartão. Deve aparecer um tempo em **Response**.

> **Trocar a IA forte (ex.: de Claude para GPT):** o sistema não muda; a troca é só no New API. Crie o canal novo, desligue o antigo (ícone de liga/desliga) e teste no velocímetro. O token do sistema continua o mesmo, e o `.env` não muda. Se o modelo escolhido recusar `temperature` ou `response_format`, o sistema repete a chamada sem eles automaticamente. Para conferir as três frentes depois da troca: `docker compose exec api node src/ia-teste.js` (mostra o modelo que respondeu em cada apelido).

> **IA local (opcional):** o Ollama (Qwen e bge-m3) não vem mais ligado. Só vale a pena em computador com placa de vídeo, porque sem ela fica muito lento. Para usar: `docker compose --profile ollama up -d`, crie um canal **Ollama** com Base URL `http://ollama:11434` e o mapeamento `{"ia-media": "qwen3.5:4b"}` (desligue o canal DeepSeek), e no `.env` use `EMBEDDINGS_VIA=ollama` e `MEDIA_MAX_CONCURRENT=1`.

### 3.4 Como o sistema divide o trabalho entre as IAs

Cada tarefa tem uma **rota** no `.env`, escrita com os apelidos das IAs:

- `a,b` = **principal e reserva**: vai para `a`; a `b` só entra se a `a` falhar, demorar demais ou estiver sem cota.
- `a|b` = **divide a carga**: cada tarefa vai para a IA menos ocupada naquele momento; a outra vira reserva.

| Tarefa | Rota padrão | Por quê |
|---|---|---|
| Linhas curtas e diretas do TR ("COR: preta") | `ROTA_BASICA=ia-leve,ia-media,ia-forte` | Tarefa simples: vai para o Gemini gratuito; sem cota, para a `ia-media` |
| Exigências de habilitação | `ROTA_E3B_HABILITACAO=ia-leve,ia-media,ia-forte` | Lista padronizada, documento público |
| Requisitos por item com regra composta | `ROTA_E3_REQUISITOS=ia-forte\|ia-media` | Divide entre as duas para nenhuma ficar sobrecarregada |
| Requisitos gerais em texto corrido | `ROTA_E3B_TEXTO_CORRIDO=ia-forte\|ia-media` | Idem |
| Leitura da proposta | `ROTA_E4_PROPOSTA=ia-media,ia-forte` | DeepSeek lê; o GPT só entra se ela falhar. A proposta nunca vai para a `ia-leve` |
| De-para quando a rede neural tem dúvida | `ROTA_E5_PARES_DUVIDOSOS=ia-forte\|ia-media` | Casos difíceis |
| Julgamento e habilitação | `ROTA_E6_TRIAGEM=ia-media,ia-forte` e `ROTA_E6_TEXTO_LIVRE=ia-forte,ia-media` | A triagem (DeepSeek) julga todas as linhas; a `ia-forte` confere **só o que não deu ATENDE**. Se as duas discordarem, a linha fica **REVISAR**. Com `E6_MODO=sempre`, as duas julgam tudo (`E6_SEGUNDA_OPINIAO`), como antes |

### 3.5 Economia de tokens

A conta da IA vem quase toda da `ia-forte` (GPT com raciocínio): ela cobra também os tokens do "pensamento", que não aparecem na resposta. Por isso o sistema:

- **julga em duas passadas** (`E6_MODO=sob_demanda`): a DeepSeek julga todas as linhas e a `ia-forte` só confere as que não deram ATENDE. Uma linha que só a DeepSeek julgou mostra só `ia-media` como IA, e por isso a revisão humana continua importante;
- **pede raciocínio baixo** à `ia-forte` nas conferências (`IA_RACIOCINIO_ESFORCO=low`). Se o modelo não aceitar o parâmetro, o sistema repete sem ele sozinho;
- **manda à habilitação só as páginas com certidões, atestados, balanço e declarações** (`HABILITACAO_SO_PAGINAS_RELEVANTES=true`). Catálogos e fichas técnicas ficam de fora. Se nenhuma página tiver esses sinais, vão todas;
- **tira repetições do texto:** cabeçalho e rodapé que se repetem em todas as páginas aparecem só uma vez, as células de tabela que já estão no texto não vão de novo, e o contexto de cada seção da proposta vai uma vez por chamada.

Os trechos que a IA cita continuam sendo conferidos contra o PDF completo.

**Quanto custou cada licitação:** no menu **Uso das IAs**, a tabela **Custo por licitação** mostra os tokens de entrada, saída e raciocínio de cada licitação. **Detalhar** mostra onde foram gastos (leitura da proposta, triagem, confirmação, habilitação...). Para ver também o valor em dólar, preencha `PRECOS_IA` no `.env` com o preço por 1 milhão de tokens de cada IA, copiado da página de preços do provedor:

```
PRECOS_IA=ia-forte:ENTRADA/SAIDA/CACHE;ia-media:ENTRADA/SAIDA/CACHE
```

O valor é uma estimativa; o oficial está no painel do provedor. Chamadas feitas antes da v20 não têm o detalhe dos tokens e ficam fora do custo.

O que conta como "linha básica" é definido por `BASICA_MAX_CARACTERES_LINHA` e `BASICA_MAX_CARACTERES_LOTE`. Se uma IA cortar a resposta no meio (limite de tamanho), a tarefa vai direto para a reserva. O botão **Cancelar processamento** interrompe as chamadas em andamento.

> `ALIASES_NUVEM` diz para quem a proposta só pode ir **mascarada**. `ALIASES_SO_DOCUMENTOS_PUBLICOS` diz quem **nunca** recebe proposta (padrão: `ia-leve`).

### 3.6 Criar o token e ligar no sistema

1. Em **API Keys → Create API Key**: Name `licitacoes-spaguas`, Group = o seu grupo, **Never expires**, **Unlimited Quota** ligado → **Submit**.
2. Copie o token (começa com `sk-`).
3. Na pasta do projeto:

```powershell
powershell -ExecutionPolicy Bypass -File .\definir-token.ps1 -Token sk-SEU-TOKEN
```

O script grava o token no `.env`, reinicia a API e **testa as três IAs**. Se aparecer **OK** para `ia-leve`, `ia-media` e `ia-forte`, está tudo pronto.

---

### 3.7 E-mail (opcional)

Com o e-mail configurado:
- **Esqueceu a senha?** → a pessoa recebe um **link para criar uma nova senha** (vale 30 minutos, uso único).
- **Criar conta** → o administrador recebe um aviso por e-mail; ao aprovar, a pessoa recebe "Seu acesso foi aprovado".

Sem e-mail, tudo continua funcionando pelo menu **Usuários**.

Peça à TI: **servidor SMTP**, **porta** e a **senha** da conta que envia (ex.: `no-reply@spaguas.sp.gov.br`). Depois, na pasta do projeto:

```powershell
powershell -ExecutionPolicy Bypass -File .\configurar-email.ps1
```

O script pergunta os dados (a senha não aparece na tela), grava no `.env`, reinicia a API e **envia um e-mail de teste**.

**Ou, se preferir, edite o `.env` à mão** (acrescente no final; sem espaços em volta do `=`; se a linha já existir, altere a existente em vez de repetir):

```
SMTP_HOST=smtp.office365.com
SMTP_PORTA=587
SMTP_SEGURO=false
SMTP_USUARIO=no-reply@spaguas.sp.gov.br
SMTP_SENHA='COLE-AQUI-A-SENHA'
SMTP_REMETENTE=no-reply@spaguas.sp.gov.br
SMTP_IGNORAR_CERTIFICADO=false
EMAIL_AVISOS_ADMIN=seu.email@dominio.gov.br
APP_URL_PUBLICA=http://localhost:8080
```

- `smtp.office365.com` é o servidor do **Microsoft 365** (contas da empresa). `smtp-mail.outlook.com` é só para contas pessoais (@outlook.com/@hotmail.com).
- A senha vai **entre aspas simples**. Porta **465** → `SMTP_SEGURO=true`; porta **587** → `false`.
- No Microsoft 365, a conta que envia precisa ter o **SMTP autenticado** ativado (a TI faz isso).

Depois de salvar, reinicie a API e teste:

```powershell
docker compose up -d --force-recreate api
docker compose exec api node src/email-teste.js seu.email@dominio.gov.br
```

**Acompanhar os envios:**
- Na tela **Usuários**, o quadro **"E-mail do sistema"** mostra se o e-mail está ativo, os **últimos envios** (✓ ou ✗ com o motivo explicado) e o botão **Enviar e-mail de teste**.
- No terminal: `docker compose logs api --since 30m | Select-String "e-mail"`. Cada envio aparece como `enviado para ... (aceito pelo servidor de e-mail)` ou `falhou para ... (assunto): motivo`.
- "Aceito pelo servidor" e não chegou? Procure no **Lixo Eletrônico**; se não estiver lá, a TI confere a **quarentena** do Microsoft 365.

> **Links nos e-mails:** enquanto `APP_URL_PUBLICA` for `localhost`, os avisos de cadastro e de aprovação vão **sem link** ("abra o sistema e vá ao menu Usuários"), porque filtros de e-mail desconfiam de links para localhost. Só o e-mail de **criar nova senha** leva link (sem ele não funciona).

> **Endereço dos links:** hoje o sistema só abre no computador onde está instalado (`http://localhost:8080`). Quando ele for para um servidor da SP Águas, troque `APP_URL_PUBLICA` no `.env` pelo endereço do servidor, senão os links dos e-mails não abrem em outros computadores.

---

## 4. Ligar e desligar no dia a dia

Com o **Docker Desktop aberto**, na pasta do projeto:

```powershell
cd "$HOME\Documents\licitacoes-spaguas"
docker compose up -d     # liga
docker compose down      # desliga (os dados ficam guardados)
```

Também dá para usar o Docker Desktop: em **Containers**, o grupo **licitacoes-spaguas** tem os botões ▶ (ligar) e ■ (desligar).

| Endereço | O que é |
|---|---|
| http://localhost:8080 | **O sistema** |
| http://localhost:3000 | New API (painel das IAs) |

---

### 4.1 Acessar de outros computadores (pelo IP)

Por padrão o sistema só abre **neste computador** (`http://localhost:8080`). Para outras pessoas da rede da SP Águas acessarem pelo seu IP, numa porta à sua escolha:

```powershell
powershell -ExecutionPolicy Bypass -File .\publicar-na-rede.ps1
```

O script descobre o IP do computador, pede a porta (sugere **8090**; recusa 8080, 5432, 5433, 3000 e 3001 e portas já ocupadas), grava no `.env` (`ENDERECO_WEB=0.0.0.0`, `PORTA_WEB`, `APP_URL_PUBLICA`, usado nos links dos e-mails), libera a porta no **firewall do Windows** (rodando como administrador; senão, mostra o comando), reinicia as telas e testa o acesso pelo IP. No final mostra o endereço para compartilhar, por exemplo `http://10.0.0.25:8090`.

| O que fica acessível pela rede | O que continua só neste computador |
|---|---|
| As **telas** (porta escolhida); a API é acessada por dentro delas | **API** (3001), **New API** (3000) e o **banco** (nenhuma porta publicada) |

- Para voltar a abrir só neste computador: `powershell -ExecutionPolicy Bypass -File .\publicar-na-rede.ps1 -SoLocal`.
- O IP pode mudar quando o computador reconecta; peça à TI um **IP fixo (reserva)** para ele.
- Na rede, o acesso é por **HTTP** (sem cadeado). Serve para homologação e uso interno; para produção, o caminho é um servidor da SP Águas com **HTTPS**.
- Com o Docker Desktop no Windows, o monitor de segurança pode registrar todos os acessos vindos da rede com o mesmo IP interno do Docker; o bloqueio automático por IP fica mais útil num servidor.

---

## 5. Como usar o sistema

O trabalho é feito na página de cada licitação, em **quatro etapas**. No alto da página, o quadro **Andamento da licitação** mostra em que etapa você está e o próximo passo, com um botão que leva direto a ele. No topo também ficam **Editar dados** (nome, modalidade, forma, número e processo SEI) e **Histórico**.

### Etapa 01: Documentos

1. Clique em **Nova licitação**, dê um nome e escolha a **modalidade** (pregão, concorrência, concurso, leilão ou diálogo competitivo) e a **forma** (eletrônica ou presencial). Deixando em branco, o sistema lê a modalidade, a forma e o número do título do edital. Para corrigir depois, use **Editar dados** no topo da licitação. A modalidade define os termos das telas e dos textos de recusa e diligência (por exemplo, "pregoeiro(a)" só aparece no pregão).
2. Envie o **Edital** (com os anexos) e o **Termo de Referência**.
3. Acompanhe o **pop-up de processamento** (pode minimizar para um círculo no canto da tela).
   - **Avisar quando terminar:** toca um som, muda o título da aba e, se o navegador permitir, mostra uma notificação. A notificação só funciona em `http://localhost`; acessando pelo IP da rede, ficam o som e o título da aba.
   - **Cancelar processamento:** para as etapas em andamento; as que estão na fila não começam e o que já terminou fica gravado. Depois, **Tentar de novo** retoma.
4. Enviou o documento errado? Clique em **Excluir** ao lado dele. A fase preparatória recomeça com os documentos que sobraram (os requisitos são refeitos). Enviar outro edital ou TR com conteúdo diferente também substitui o anterior, depois de confirmar.

O sistema mostra:
- **Estrutura da licitação:** se o julgamento é **por item** ou **por lote** (com o trecho e a página onde encontrou), quantos lotes, quantos itens em cada lote e a regra para o fornecedor. Dá para corrigir em **"Corrigir, se preciso"**.
- **Partes do edital:** quais anexos geram requisitos (só o TR) e quais não (contrato, código de conduta, modelos).
- **Itens** com códigos de catálogo, quantidades e valores.
- **Conflitos entre documentos** (ex.: valor do TR diferente da planilha do edital): o sistema não escolhe um lado; você decide.

### Etapa 02: Requisitos

- Abas **Geral**, uma por **item** (ou por **lote**, se o edital for por lote) e **Habilitação**.
- **Cobertura do TR** (ex.: "49 de 49 linhas"): confirma que nenhuma linha do TR ficou de fora.
- Cada requisito mostra a **origem** (`TR · p. 3` ou `Edital · p. 6`).
- Botões em cada linha: ✏️ **editar** (corrige o que a IA leu; ao salvar, já fica validado), ✓ **validar**, ✗ **rejeitar**.
- **Validar todos desta aba** valida só a aba aberta.

> Só requisitos **validados** entram na análise.

### Etapa 03: Propostas

1. Informe o **CNPJ** e a **razão social**.
2. Envie o PDF da proposta (e catálogos, se houver).
3. Clique em **Ver extração** para conferir o que foi lido (marca, modelo, especificações, alertas de *vago*, *alternativas*, *contradição*).
4. Abaixo do detalhamento de cada empresa:
   - **Editar proposta:** corrige CNPJ e razão social, envia mais PDFs, troca ou exclui um PDF. A proposta é lida de novo e a análise dela é refeita.
   - **Excluir proposta:** tira a empresa da licitação, com todos os resultados dela.

No julgamento por lote, a lista já avisa **"Lote 1 incompleto: falta o item 2"** antes da análise.

### Etapa 04: Resultados

Clique em **Iniciar análise** (o botão também aparece numa barra fixa no topo quando você rola a página).

- **Visão completa do fornecedor:** **todos** os requisitos validados (gerais, itens, lotes e habilitação), com a conta fechando no total.
- **Por item:** checklist de cada item com o de-para "Item do TR ⇄ Ofertado".
- **Informação ausente na proposta = NÃO ATENDE:** chave por licitação. Desligada, o que falta vira **NÃO COMPROVADO** (cabe diligência).
- **Julgamento:** automático pelo edital, por item ou por lote.
- **Revisar:** em cada linha, abre um diálogo com o exigido, o ofertado e a sugestão do sistema; escolha o status (confirmar ou corrigir) e registre um parecer.
- **Gerar texto de recusa / diligência:** monta o texto formal com cada motivo (exigido × ofertado × motivo) e a fundamentação (art. 59, II, da Lei 14.133/2021). Os termos seguem a modalidade (por exemplo, "pregoeiro(a)" só no pregão). Pode **editar**, **melhorar a redação com IA**, **copiar** (para o SEI) ou **baixar .doc**.
- **Exportar (CSV):** abre no Excel.

**Ver no PDF**

Em cada linha, **Ver no PDF** abre, em tela cheia, a página do edital/TR e a da proposta lado a lado, com o trecho pintado de amarelo.

- **Zoom:** botões **−** e **+** (50% a 400%), **Largura**, **Página inteira** e **Ir ao trecho**; também com **Ctrl + rolagem do mouse**, **duplo clique** ou as teclas **+**, **−** e **0** (com a página selecionada). **PageUp/PageDown** trocam de página.
- Com a página ampliada, **arraste com o mouse** para movê-la.
- Se um lado não tem PDF, o outro ocupa quase toda a largura. Com os dois, **Ampliar este lado** esconde o outro.

**Pesquisa na internet**

Nas linhas **VERIFICAR EXTERNAMENTE** (ex.: data de lançamento, benchmark, ficha técnica), o botão **Pesquisar na internet** pede à `ia-forte` que procure a informação do modelo ofertado em fontes oficiais. O resultado aparece na linha, com os links das fontes, e conta como sugestão: confira antes de confirmar. Cada pesquisa tem custo na OpenAI. Para desligar: `PESQUISA_WEB_ATIVA=false` no `.env`.

**Revisão mais rápida**

- Filtro **só o que falta revisar**: linhas ainda não conferidas que não estão como Atende.
- Marque várias linhas (ou todas pela caixa do cabeçalho) e use a barra **Confirmar sugestão**, **Marcar como Atende** ou **Marcar como Não atende**. Um parecer já escrito não é apagado.
- Atalhos de teclado (clique na tabela antes):

| Tecla | Faz |
|---|---|
| ↑ ↓ (ou J K) | Navega entre as linhas |
| Espaço | Seleciona a linha |
| A / N | Marca como Atende / Não atende |
| C | Confirma a sugestão do sistema |
| R ou Enter | Abre a revisão com parecer |
| V | Ver no PDF |

**Ranking por item**

O botão **Ranking por item** abre outra página com as empresas ordenadas em cada item (ou lote), da mais próxima à mais distante do edital. A **aderência** conta os requisitos do item, os gerais e os comuns do lote: atende vale 1; pendência (verificar externamente, revisar, parcial) vale 0,5; informação que falta na proposta vale 0,25; não atende vale 0. Requisito vago fica fora da conta, e se alguém revisou a linha, vale a revisão. A ordem é: primeiro quem atende tudo, depois quem tem só pendências, depois quem não atende algum requisito obrigatório e, por último, quem ainda não foi analisado. Dentro de cada grupo, vem primeiro a maior aderência e, empatando, o menor preço. É uma sugestão: a decisão continua sendo de quem conduz a licitação.

- **Comparar:** marque 2 empresas do mesmo item e clique em **Comparar as 2 selecionadas**. Abre uma tabela lado a lado, requisito por requisito, com as diferenças primeiro e destacadas.
- **Exportar planilha (CSV)** com o ranking.

**Análise da licitação**

O botão **Análise** (ao lado do Ranking por item) abre uma página com a visão de conjunto das empresas que participaram:

- **Resumo:** empresas participantes, aderência média e mediana, quantas atendem a tudo, itens em risco, exigências a conferir e quanto da análise já foi revisado (e quantas revisões corrigiram a IA).
- **Aderência ao edital por empresa:** gráfico de barras com todos os requisitos avaliados de cada empresa, com os mesmos pesos do ranking.
- **Resultado dos requisitos por empresa:** quanto de cada empresa é atende, pendência, não comprovado e não atende.
- **Onde as empresas mais falharam em comum:** requisitos que duas ou mais empresas não atenderam ou não comprovaram. Quando pelo menos 60% das empresas avaliadas (duas ou mais) falham no mesmo requisito, ele aparece como **exigência a conferir**: vale verificar se o texto está claro e se não restringe a competição (Lei 14.133/2021, art. 9º, I, "a"). Abaixo, os **tipos de exigência** com mais falhas.
- **Aderência por parte do edital:** mapa de calor (gerais, itens e habilitação) que mostra onde cada empresa perde pontos.
- **Itens: concorrência e preço:** propostas por item, o menor preço entre as empresas aceitáveis comparado ao estimado, e alertas de item **sem proposta**, em que **ninguém atende** ou com **só uma proposta**.
- **Histórico das empresas:** outras licitações do sistema em que a mesma empresa (CNPJ) participou, a aderência média dela nessas licitações e as exigências que ela deixou de cumprir mais de uma vez.

Os gráficos mostram os números ao passar o mouse (ou com Tab), e cada um tem **Ver em tabela**. **Exportar (CSV)** baixa empresas, falhas em comum e itens numa planilha.

**Histórico**

O botão **Histórico**, no topo da licitação, mostra quem fez o quê e quando: documentos enviados ou excluídos, propostas, requisitos alterados, revisões (status antes → depois), análises, cancelamentos, pesquisas na internet e mudanças nos dados da licitação. Dá para filtrar por tipo, buscar por texto e exportar em CSV.

### Usuários e perfis de acesso

| Perfil | O que vê e faz |
|---|---|
| **Administrador** | Todas as licitações (com "Criado por"), os menus **Uso das IAs**, **Usuários**, **Segurança** e **API (Swagger)** |
| **Equipe** | Todas as licitações, com as quatro etapas completas; exclui só as que criou. (O nome não é "Licitante" porque, pela Lei 14.133, licitante é a empresa que disputa.) |

No menu **Usuários** (só administrador):
- **Criar usuário:** informe nome, e-mail e perfil → o sistema mostra uma **senha temporária uma única vez** (entregue à pessoa). No primeiro acesso ela é obrigada a criar a própria senha.
- **Perfil:** troque entre Equipe e Administrador.
- **Desativar / Reativar:** desativar derruba as sessões abertas na hora.
- **Nova senha:** gera outra senha temporária (a antiga para de funcionar).
- **Excluir** (ícone de **lixeira** vermelha): apaga o usuário definitivamente, depois de confirmar. As **licitações que ele criou passam para o administrador que excluiu** (nada se perde); a sessão dele cai na hora. Se a pessoa só não deve mais entrar, prefira **Desativar**, que pode ser desfeito.
- **E-mail do sistema:** quadro com a situação do envio de e-mails, os últimos envios e o botão de teste (ver seção 3.7).

O sistema impede que o administrador desative ou exclua a si mesmo e exige sempre pelo menos um administrador ativo. Exclusões e alterações ficam registradas em **Segurança → Auditoria**.

**Na tela de login:**
- **Criar conta:** a pessoa informa nome, e-mail e senha. O cadastro fica **aguardando aprovação** e aparece em **Usuários → Pedidos aguardando você**. Aprovado, entra como **Equipe** (nunca como administrador). Com e-mail configurado, o administrador recebe um aviso e a pessoa recebe "Seu acesso foi aprovado".
- **Esqueceu a senha?:** com e-mail configurado, a pessoa recebe um **link para criar nova senha** (30 minutos, uso único). Sem e-mail, o pedido aparece para o administrador, que clica em **Gerar senha temporária** e entrega à pessoa (confirme a identidade antes).
- Por segurança, a resposta da tela é sempre a mesma, exista o e-mail ou não, inclusive em **Criar conta** com um e-mail já cadastrado (nesse caso nenhum cadastro novo é criado nem aviso é enviado). Confira se o navegador não preencheu o e-mail sozinho.
- Os campos de senha têm um **ícone de olho** para mostrar/ocultar o que foi digitado.
- O menu **Usuários** mostra um número laranja quando há pedidos esperando.

### Segurança (só administrador)

Painel no estilo do Wordfence, no menu **Segurança** (o número vermelho no menu = eventos graves nas últimas 24 h):

- **Últimas 24 horas:** acessos, senhas erradas, força bruta, injeções, varreduras de robôs e acessos indevidos.
- **IPs bloqueados agora:** com o motivo e até quando; botão **Desbloquear**; formulário para **bloquear um IP** à mão (1 hora a 1 ano).
- **IPs mais suspeitos:** os endereços com mais eventos, com **Ver** e **Bloquear**.
- **Registro de eventos:** filtros por tipo, gravidade e IP; **Exportar (CSV)**.

| Evento | Quando acontece |
|---|---|
| Acesso | login certo |
| Senha errada | login que falhou |
| Força bruta | 5 senhas erradas seguidas no mesmo e-mail, ou 10 do mesmo IP em 15 min |
| Injeção | SQL (`' OR 1=1`, `UNION SELECT`), script (`<script>`), caminho de arquivo (`../`), comando do sistema, na URL ou em qualquer campo (inclusive senha) |
| Varredura (robô) | procura de `/wp-admin`, `/.env`, `/.git`, `/phpmyadmin`… |
| Acesso indevido / negado | usuário da equipe tentando excluir licitação de outra pessoa ou abrir área de administrador |
| Excesso de pedidos | muitos cadastros ou pedidos de senha seguidos |
| Auditoria | usuário criado/alterado, senha redefinida, cadastro aprovado, IP bloqueado/desbloqueado, licitação excluída |

**Bloqueio automático:** 3 eventos graves do mesmo IP em 15 minutos (ou 10 senhas erradas) bloqueiam o IP por 1 hora. O **acesso local** (o computador onde o sistema roda) **nunca** é bloqueado automaticamente. Com o e-mail configurado, o administrador recebe um alerta (no máximo 1 por tipo a cada 30 min).

**Senhas nunca são gravadas no registro:** numa tentativa de injeção no campo de senha, aparece só o tipo do ataque. Os eventos ficam guardados por 90 dias.

### Ajuda › FAQ

Último item do menu, para todos os perfis. Reúne as **perguntas frequentes** sobre o uso do sistema, separadas por assunto e pelas etapas da licitação, com um campo para procurar por palavra (sem ligar para acento) e atalhos para as dúvidas mais procuradas. As perguntas ficam em `frontend/src/faq.js`: quando uma regra desta seção 5 mudar, atualize o FAQ junto.

### API (Swagger)

Menu só do administrador, junto de Uso das IAs, Usuários e Segurança. Mostra as rotas da API agrupadas por assunto, com os campos de cada pedido e de cada resposta, e o botão **Try it out › Execute** para testar cada rota com a própria sessão.

- As chamadas mexem nos **dados de verdade**. Para testar à vontade, use o ambiente de homologação.
- **Baixar openapi.json** gera o arquivo para importar no Postman, no Insomnia ou num gerador de cliente.
- **Ver lista simples** mostra as rotas sem o Swagger (também aparece sozinha se o Swagger não abrir).
- O documento é montado na hora pela API (`GET /api/openapi.json`, só administrador), então sempre corresponde à versão no ar. Rota nova precisa ser descrita em `backend/src/http/openapi.js`: o teste `openapi.test.js` falha se faltar.

### Significado dos status

| Status | Quer dizer |
|---|---|
| ✅ ATENDE | A proposta comprova o atendimento |
| ❌ NÃO ATENDE | A proposta mostra algo incompatível (ou, no modo rigoroso, não informa) |
| ⚪ NÃO COMPROVADO | A proposta não traz a informação (etiqueta **faltante**) |
| ⚠️ VAGO | Termo sem compromisso ("conforme estoque") |
| ⚠️ PARCIAL | Parte atende, parte não |
| 🔍 VERIFICAR EXTERNAMENTE | Conferir em fonte oficial (benchmark, data de lançamento, ficha técnica) |
| ✏️ REVISAR | As IAs divergiram, há alternativas ou conflito: precisa de uma pessoa |
| ✖ NÃO OFERTADO | O fornecedor não propôs aquele item/lote |

---

## 6. Atualizar para uma versão nova

Baixe o pacote novo (`licitacoes-spaguas-AAAA-MM-DD-vN.zip`) na pasta **Downloads** e, no PowerShell, na pasta do projeto:

```powershell
cd "$HOME\Documents\licitacoes-spaguas"
powershell -ExecutionPolicy Bypass -File .\atualizar.ps1
```

O script pega o pacote mais novo da pasta Downloads, mostra qual é e pergunta se pode aplicar. Depois:

1. compara cada arquivo do pacote com o da pasta (o pacote é acumulado e traz arquivos que não mudaram);
2. guarda uma cópia dos arquivos que vão ser trocados em `.atualizacoes\<data>` (para desfazer, se precisar);
3. copia só os arquivos novos ou alterados (o `.env`, o New API e as licitações ficam como estão);
4. reconstrói, **uma parte por vez**, só o que mudou de verdade (telas, API, leitor de PDF), tenta de novo uma vez se o Docker cair, e sobe os containers;
5. confere a versão que ficou no ar.

No fim, aperte **Ctrl+F5** no navegador. A versão aparece no rodapé da barra lateral e na tela de login; se a tela e a API estiverem em versões diferentes, o rodapé avisa.

> Pacote salvo em outro lugar: `.\atualizar.ps1 -Zip C:\caminho\do\pacote.zip`. Para não perguntar antes de aplicar: `-SemConfirmar`.
>
> Se o README estiver aberto no VS Code durante a atualização, feche a aba **sem salvar** (não clique em "Substituir"), para ficar a versão nova.

---

## 7. Comandos úteis

Todos na pasta `Documentos\licitacoes-spaguas`:

| Para… | Comando |
|---|---|
| Ver o que está ligado | `docker compose ps` |
| Ver o log do sistema | `docker compose logs api --tail 50` |
| Acompanhar o log ao vivo | `docker compose logs -f api` (sair: Ctrl+C) |
| Log da leitura de PDFs | `docker compose logs pdf-worker --tail 50` |
| Reiniciar a API (depois de mudar o `.env`) | `docker compose up -d --force-recreate api` |
| Ver o que a API está lendo do `.env` | `docker compose exec api printenv SMTP_HOST` (troque pelo nome da variável) |
| Ver os envios de e-mail | `docker compose logs api --since 30m \| Select-String "e-mail"` |
| Testar as três IAs (modelo que responde em cada apelido) | `docker compose exec api node src/ia-teste.js` |
| Testar o e-mail | `docker compose exec api node src/email-teste.js seu.email@dominio.gov.br` |
| Reiniciar as telas (nginx) | `docker compose restart frontend` |
| Abrir para a rede pelo IP / voltar a só local | `.\publicar-na-rede.ps1` / `.\publicar-na-rede.ps1 -SoLocal` |
| Homologar (todos os testes + relatório) | `powershell -ExecutionPolicy Bypass -File .\homologar.ps1` |
| Trocar a senha de um usuário (quando ninguém consegue entrar) | `powershell -ExecutionPolicy Bypass -File .\trocar-senha.ps1` |
| Configurar o e-mail | `powershell -ExecutionPolicy Bypass -File .\configurar-email.ps1` |
| Trocar o token do New API | `powershell -ExecutionPolicy Bypass -File .\definir-token.ps1 -Token sk-...` |
| Ver o mapa de portas (e salvar em `docs\mapa-de-portas.txt`) | `powershell -ExecutionPolicy Bypass -File .\mapear-portas.ps1 -Salvar` |
| Ver a versão que está no ar | `Invoke-RestMethod http://localhost:3001/api/versao` |
| Fazer backup do banco | Seção [10. Backup](#10-backup) |
| Ver os modelos da IA local (só com o Ollama opcional ligado) | `docker compose exec ollama ollama list` |
| Começar do zero (**apaga os dados deste sistema**) | `powershell -ExecutionPolicy Bypass -File .\instalar.ps1 -Limpar` |

---

## 8. Configurações do arquivo `.env`

O `.env` fica na pasta do projeto e **nunca** deve ser enviado para o Git nem mostrado em prints (tem senhas e o token). Depois de mudar qualquer linha: `docker compose up -d --force-recreate api`.

| Variável | Para que serve |
|---|---|
| `ADMIN_EMAIL` / `ADMIN_SENHA_INICIAL` | Login do administrador criado na instalação (a senha só vale na criação; para trocar, use `trocar-senha.ps1`) |
| `POSTGRES_PASSWORD`, `NEWAPI_DB_PASSWORD`, `APP_SECRET_KEY` | Senhas internas geradas pelo instalador: **não altere depois de instalado** |
| `NEWAPI_TOKEN` | Token do New API (use `definir-token.ps1`) |
| `ALIASES_SO_DOCUMENTOS_PUBLICOS` | IAs que **nunca** recebem propostas (padrão: `ia-leve`, o Gemini gratuito) |
| `ALIASES_NUVEM` | IAs na nuvem: propostas só vão **mascaradas** |
| `ROTA_BASICA` … `ROTA_E6_TEXTO_LIVRE`, `ROTA_E6_TRIAGEM`, `E6_SEGUNDA_OPINIAO` | Qual IA faz cada tarefa: `a,b` = principal e reserva; `a\|b` = divide a carga (seção 3.4) |
| `E6_MODO`, `IA_RACIOCINIO_ESFORCO`, `IA_RACIOCINIO_ALIASES`, `HABILITACAO_SO_PAGINAS_RELEVANTES` | Economia de tokens (seção 3.5) |
| `PRECOS_IA` | Preço por 1 milhão de tokens de cada IA, para o custo estimado no **Uso das IAs** (seção 3.5) |
| `BASICA_MAX_CARACTERES_LINHA`, `BASICA_MAX_CARACTERES_LOTE` | Até que tamanho uma linha do TR conta como "básica" (vai para a `ROTA_BASICA`) |
| `LEVE_RPM`, `LEVE_RPD` | Limites por minuto e por dia do Gemini gratuito |
| `MEDIA_MAX_CONCURRENT`, `FORTE_MAX_CONCURRENT`, `TIMEOUT_*_SEGUNDOS` | Chamadas simultâneas e tempo de espera de cada IA (a `ia-forte` com raciocínio pode passar de 2 minutos) |
| `RETENTATIVAS_ERRO_TEMPORARIO`, `PAUSA_COTA_DIARIA_MINUTOS` | Nova tentativa na mesma IA antes da reserva; tempo fora do Gemini depois que a cota diária acaba |
| `AUSENCIA_COMO_NAO_ATENDE` | Padrão da chave "informação ausente = NÃO ATENDE" para licitações novas |
| `LOCAL_TEXTOS` | Cidade no fecho dos textos de recusa ("São Paulo, 21 de outubro de 2026.") |
| `CAPITULOS_GERAIS_PALAVRAS`, `CAPITULOS_HABILITACAO_PALAVRAS` | Palavras dos capítulos do edital/TR com requisitos gerais e de habilitação |
| `EMBEDDINGS_VIA`, `EMBEDDINGS_ALIAS`, `LIMIAR_DEPARA_NUVEM`, `LIMIAR_SECAO_NUVEM` | Rede neural do de-para: `newapi` (embeddings da OpenAI pelo apelido `ia-embeddings`), `ollama` ou `nenhum` |
| `PESQUISA_WEB_ATIVA`, `PESQUISA_WEB_ALIAS`, `TIMEOUT_PESQUISA_WEB_SEGUNDOS` | Botão **Pesquisar na internet** (liga/desliga, IA usada e tempo máximo) |
| `OLLAMA_MODELO_LOCAL`, `EMBEDDINGS_MODELO`, `LIMIAR_DEPARA` | Só com a IA local opcional (Ollama) |
| `MAX_PDF_MB`, `OCR_ATIVO`, `PDF_WORKER_TIMEOUT_SEGUNDOS` | Tamanho máximo dos PDFs, leitura de PDF escaneado e tempo máximo de leitura de um PDF |
| `SMTP_HOST`, `SMTP_PORTA`, `SMTP_SEGURO`, `SMTP_USUARIO`, `SMTP_SENHA`, `SMTP_REMETENTE` | Envio de e-mails (seção 3.7) |
| `EMAIL_AVISOS_ADMIN` | Quem recebe os avisos de cadastro e os alertas de segurança |
| `APP_URL_PUBLICA` | Endereço do sistema usado nos links dos e-mails (troque quando for para um servidor) |
| `SEGURANCA_*` | Bloqueio automático de IP, limites e dias de histórico do monitor de segurança |

---

## 9. Segurança, dados e LGPD

- **Acesso só pelo seu computador:** as portas ficam presas a `127.0.0.1`. Ninguém da rede acessa o sistema nem o New API.
- **Login obrigatório** em todas as telas; a sessão expira em 12 horas; **Sair** encerra a sessão no servidor.
- **Perfis:** todos os usuários veem e trabalham em todas as licitações. **Excluir** uma licitação é só para quem a criou ou para um administrador; a tentativa de excluir a licitação de outra pessoa é recusada e vai para o monitor de segurança. Usuários, IAs e segurança continuam só para administrador.
- **Senhas:** guardadas com *scrypt* (nunca em texto); mínimo de 8 caracteres com letras e números; senha temporária obrigatória de trocar.
- **Força bruta:** 5 senhas erradas seguidas bloqueiam aquele e-mail por 15 minutos. A mensagem de erro é a mesma para e-mail inexistente, senha errada ou usuário desativado.
- **Injeção de SQL:** todas as consultas usam parâmetros; códigos de registro que não sejam UUID são recusados antes de chegar ao banco.
- **Injeção de CSV:** textos que começam com `=`, `+`, `-` ou `@` são neutralizados nas planilhas exportadas.
- **Injeção de prompt:** as IAs são instruídas a tratar o conteúdo dos PDFs como dado, nunca como ordem; e tudo o que elas devolvem é conferido contra o documento.
- **Navegador:** cabeçalhos de segurança (CSP, proibição de abrir o sistema dentro de outro site, *nosniff*).
- **Proposta nunca vai para a IA gratuita** (Gemini): só edital e TR, que são públicos.
- **Mascaramento LGPD:** antes de qualquer envio à nuvem, CPF, RG, telefone, e-mail e dados bancários são trocados por marcadores. O CNPJ da empresa é mantido.
- **Nada é inventado:** todo requisito e toda especificação têm o trecho literal conferido no documento.
- **Histórico:** cada alteração numa licitação fica registrada com usuário, data e hora (botão **Histórico**).
- **PDFs de teste, `.env` e backups** não devem ir para o Git (já estão no `.gitignore`, e o `subir-github.ps1` para se algum deles estiver na lista).

---

## 10. Backup

Os dados ficam em volumes do Docker (sobrevivem a `docker compose down`, mas **não** a `instalar.ps1 -Limpar`).

**Fazer backup do banco do sistema** (o arquivo fica na pasta `backups`, que não vai para o Git):

```powershell
cd "$HOME\Documents\licitacoes-spaguas"
New-Item -ItemType Directory -Force backups | Out-Null
$arquivo = "backup-licitacoes-$(Get-Date -Format yyyyMMdd-HHmm).dump"
docker compose exec -T postgres pg_dump -U licitacoes -d licitacoes -Fc -f /tmp/$arquivo
docker compose cp postgres:/tmp/$arquivo "backups\$arquivo"
```

**Restaurar** (num sistema recém-instalado; troque o nome do arquivo):

```powershell
$arquivo = "backup-licitacoes-AAAAMMDD-HHMM.dump"
docker compose cp "backups\$arquivo" postgres:/tmp/$arquivo
docker compose exec -T postgres pg_restore -U licitacoes -d licitacoes --clean --if-exists /tmp/$arquivo
docker compose restart api
```

> O formato `.dump` evita problemas de acentuação do PowerShell. O backup tem dados de propostas e de usuários: guarde-o em local seguro, junto com uma cópia do `.env`, e **nunca** no GitHub.

---

## 11. Problemas comuns e soluções

| Sintoma | Causa provável | Solução |
|---|---|---|
| `docker` não é reconhecido / erro de conexão | Docker Desktop fechado | Abra o Docker Desktop e espere "Engine running" |
| "O argumento `.\instalar.ps1` não existe" | Está na pasta errada ou extraiu um zip antigo | `cd "$HOME\Documents\licitacoes-spaguas"` e `Get-ChildItem *.ps1` |
| "E-mail ou senha inválidos" | Senha diferente da criada, preenchimento automático, ou o e-mail não é de um usuário (o `EMAIL_AVISOS_ADMIN` só recebe avisos, não é login) | Digite à mão; o `trocar-senha.ps1` mostra os usuários que existem e troca a senha de um deles |
| "Muitas tentativas erradas" | 5 senhas erradas seguidas | Espere 15 minutos (ou peça ao administrador uma **Nova senha**) |
| "Acesso bloqueado temporariamente por segurança" | O IP foi bloqueado (automático ou manual) | Administrador: **Segurança → Desbloquear**. Emergência (sem conseguir entrar): `docker compose exec postgres psql -U licitacoes -d licitacoes -c "UPDATE bloqueios_ip SET ativo=false;"` |
| Usuário esqueceu a senha | | Ele clica em **Esqueceu a senha?**; o administrador gera a senha em **Usuários** |
| "Seu cadastro está aguardando a aprovação" | Conta criada pela tela de login | Administrador: **Usuários → Aprovar** |
| "Muitos pedidos seguidos" | Vários cadastros ou pedidos de senha em pouco tempo | Espere alguns minutos |
| `configurar-email.ps1`: "O teste falhou" | Servidor, porta, usuário ou senha errados, ou a conta não pode enviar por SMTP | Confira com a TI; no Microsoft 365 a conta precisa ter **SMTP autenticado** liberado |
| Link do e-mail "inválido ou expirado" | Passaram 30 minutos ou o link já foi usado | Peça de novo em **Esqueceu a senha?** |
| `email-teste.js`: "E-mail não configurado" | Faltam as linhas `SMTP_*` no `.env`, ou a API não foi reiniciada | Seção 3.7; depois `docker compose up -d --force-recreate api` |
| `ENOTFOUND SMTP_HOST=smtp...` | A linha ficou com o nome repetido (`SMTP_HOST=SMTP_HOST=...`) | Deixe `SMTP_HOST=smtp.office365.com`, salve e reinicie a API |
| `535 ... Authentication unsuccessful` | Senha errada ou **SMTP autenticado** desligado na conta | TI ativa o SMTP autenticado no Microsoft 365 |
| E-mail "aceito pelo servidor" mas não chegou | Filtro de spam/quarentena | Procure no **Lixo Eletrônico**; TI confere a quarentena e libera o remetente |
| "Cadastro enviado" mas nenhum aviso | O e-mail já tinha cadastro (o navegador pode ter preenchido sozinho) | Cadastre com um e-mail que ainda não existe |
| "O sistema não está respondendo agora" (antigo "Erro 502") | A API estava reiniciando, ou o nginx guardou o endereço antigo da API | Espere 20 s e tente de novo; se continuar, `docker compose restart frontend` (versões novas corrigem sozinhas em até 10 s) |
| http://localhost:3000 ou :8080 "recusou a conexão" | Container desligado | `docker compose ps` e `docker compose up -d` |
| New API: `503 high demand` no Gemini | Google sobrecarregado (temporário) | Espere alguns minutos; o sistema passa a tarefa para a reserva sozinho |
| New API: `404 ... no longer available` no Gemini | Modelo antigo | Use `gemini-3.5-flash-lite` no mapeamento |
| `definir-token.ps1`: "No available channel for model ... under group ..." | Canal sem o grupo do token, ou desligado | No canal: **Groups** igual ao do token e ícone **verde** |
| Pesquisa na internet: erro com `max_completion_tokens` | O canal da `ia-forte` tem **Parameter Override** com esse parâmetro, que a Responses API recusa | Tire o override do canal, ou crie um canal só para a pesquisa (seção 3.3) e reinicie: `docker compose restart new-api` |
| Leitura de PDF: "tempo esgotado" | PDF grande, com muitas tabelas | Aumente `PDF_WORKER_TIMEOUT_SEGUNDOS` no `.env` e reinicie a API |
| "Avisar quando terminar" não mostra notificação | Acesso pelo IP da rede (o navegador só libera notificações em `localhost` ou https) | Normal: o som e o título da aba continuam funcionando |
| Build da atualização cai com `rpc error ... EOF` ou `Input/output error` | Docker sem espaço ou memória durante o build | `docker builder prune -f` (não apaga dados) e monte uma parte por vez: `docker compose build api`, `docker compose build frontend`, `docker compose up -d`. Se continuar: feche o Docker Desktop, `wsl --shutdown`, abra de novo |
| Rodapé avisa versões diferentes da tela e da API | A atualização reconstruiu só uma parte | `docker compose build api; docker compose build frontend; docker compose up -d` e **Ctrl+F5** |
| Etapa com erro no pop-up | Falha de IA ou de leitura | Botão **Tentar de novo**; detalhes: `docker compose logs api --tail 50` |
| A tela continua com a versão antiga | Cache do navegador | **Ctrl+F5** |
| VS Code com faixa roxa "Modo Restrito" | Pasta não confiável | Clique em **Gerenciar → Confiar** |

---

## 12. Versionamento no GitHub da SP Águas

O código fica num repositório **privado** no GitHub (de preferência na organização **spaguas**; peça ao administrador da organização acesso de escrita).

O que **nunca** vai para o Git (já está no `.gitignore`): o `.env` e suas cópias `.env.bak-*` (senhas), os backups do banco (`backups/`, `*.dump` e `.sql` na raiz do projeto), os pacotes de atualização (`*.zip`), a pasta `.atualizacoes/`, `node_modules/`, os arquivos enviados ao sistema e os PDFs reais de licitações (`docs/pdfs-de-teste/`, que podem ter dados pessoais). Os dados de **teste** (gabaritos e PDFs sintéticos) vão, para os testes rodarem.

**Enviar (primeira vez e atualizações):** o script `subir-github.ps1` faz tudo e **para sozinho** se algum arquivo com senha, backup ou PDF real estiver na lista.

```powershell
cd "$HOME\Documents\licitacoes-spaguas"
powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -Repositorio "https://github.com/spaguas/NOME-DO-REPOSITORIO.git" -Mensagem "Descreva a mudança"
```

Depois da primeira vez, o `-Repositorio` pode ser omitido: o script usa o que ficou gravado.

**Quando o repositório já existe no GitHub e a pasta do seu computador não tem o histórico do Git** (por exemplo, o projeto veio dos pacotes `.zip`), o script compara a versão do GitHub com a do seu computador (`backend/src/versao.js`):

| Situação | O que o script faz |
|---|---|
| Seu computador está **mais novo** | Mostra quantos arquivos são novos, alterados e apagados em relação ao GitHub, pede confirmação e envia como uma nova versão por cima da antiga. O histórico do GitHub é mantido. |
| O GitHub está **mais novo** | Para sem enviar nada e explica. Com `-TrazerDoGitHub`, deixa a pasta igual ao GitHub e guarda antes uma cópia dos arquivos que seriam trocados em `.atualizacoes\antes-do-github-<data>`. O `.env` e os dados não são tocados. |
| As duas versões são **iguais** | Envia só o que mudou, depois de confirmar. |

O script nunca usa envio forçado (`push --force`): o que já está no GitHub não se perde.

**A cada atualização:** rode o `atualizar.ps1` e depois o `subir-github.ps1 -Mensagem "vN: o que mudou"`.

---

## 13. Estrutura do projeto

```
licitacoes-spaguas/
├─ docker-compose.yml     todos os serviços (banco, New API, leitor de PDF, API, telas; Ollama opcional)
├─ .env.example           modelo de configuração (o instalador cria o .env a partir dele)
├─ instalar.ps1           instala tudo (primeira vez ou do zero)
├─ atualizar.ps1          aplica o pacote de atualização mais novo da pasta Downloads
├─ definir-token.ps1      grava o token do New API e testa as IAs
├─ trocar-senha.ps1       troca a senha de um usuário (sem apagar ninguém) e libera o bloqueio
├─ publicar-na-rede.ps1   abre as telas para a rede, pelo IP, numa porta escolhida
├─ mapear-portas.ps1      mostra o mapa de portas: o que está aberto, para quem, e se está respondendo
├─ homologar.ps1          roda todos os testes no Docker e gera o relatório de homologação
├─ homologacao/           ambiente (Dockerfile) e roteiro dos testes de homologação
├─ configurar-email.ps1   configura o envio de e-mails e manda um teste
├─ subir-github.ps1       envia o projeto para o GitHub (confere que nenhuma senha ou backup vai junto)
├─ frontend/              telas em React + CSS (logos em frontend/public)
├─ backend/               API em Node.js: regras, IAs, banco, rotas e testes
├─ pdf-worker/            leitura dos PDFs em Python (MarkItDown, pdfplumber, Tesseract)
├─ fixtures/              gabaritos do Pregão 54/2026 usados nos testes
├─ docs/telas/            imagens das telas
└─ backups/               backups do banco (seção 10; não vai para o Git)
```

### Serviços do Docker (projeto `licitacoes-spaguas`)

| Container | Função |
|---|---|
| `licit-frontend` | Telas (http://localhost:8080) |
| `licit-api` | API e regras de análise |
| `licit-pdf-worker` | Leitura dos PDFs e OCR |
| `licit-postgres` | Banco do sistema |
| `licit-new-api` + `licit-newapi-db` | Painel das IAs e o banco dele |
| `licit-ollama` | IA local opcional (Qwen) e rede neural local (bge-m3); só com `--profile ollama` |
| `licit-ollama-modelos` | Baixa os modelos do Ollama e encerra (só com `--profile ollama`) |

---

## 14. Para quem vai programar

### Rodar as telas fora do Docker (vê cada alteração na hora)

Requer **Node.js 20+** (`winget install OpenJS.NodeJS.LTS`). Com o sistema ligado no Docker:

```powershell
cd "$HOME\Documents\licitacoes-spaguas\frontend"
npm install
npm run dev
```

Abra http://localhost:5173.

### Homologação (testes automáticos com relatório)

```powershell
powershell -ExecutionPolicy Bypass -File .\homologar.ps1
```

Roda **todos** os testes (backend e leitor de PDF) dentro do Docker, sem instalar Node nem Python, e salva o relatório em `docs\homologacao\relatorio-homologacao-AAAAMMDD-HHMM.txt`, com data, computador, versão (commit) e o resultado de cada teste. Vereditos:

| Resultado | Significado |
|---|---|
| **HOMOLOGADO** | Todos os testes passaram, inclusive com os documentos reais do Pregão 54/2026 |
| **APROVADO SEM OS DOCUMENTOS REAIS** | Todos passaram, mas os testes com os PDFs reais foram pulados: coloque os 3 PDFs em `docs\pdfs-de-teste` e rode de novo |
| **REPROVADO** | Algum teste falhou (o relatório mostra qual) |

Os PDFs reais e os relatórios não vão para o Git (`.gitignore`).

### Testes automáticos

Os testes não chamam IAs reais (usam respostas gravadas) e não gastam tokens. O fluxo completo usa os PDFs do Pregão 54/2026 (que **não** vão para o Git, porque têm dados pessoais).

```powershell
# backend (Node 20+)
cd backend
npm install
$env:PDFS_DIR = "C:\caminho\para\os\pdfs"; npm test

# leitor de PDF (Python 3.12 + requirements.txt)
cd ..\pdf-worker
pip install -r requirements.txt
$env:PDFS_DIR = "C:\caminho\para\os\pdfs"; python -m unittest discover -s testes -v
```

### Tecnologias

- **Telas:** React 18 + Vite, JavaScript e CSS puro
- **API:** Node.js 20 (sem frameworks; só o pacote `pg`)
- **Documentação da API:** OpenAPI 3 gerado pela própria API e mostrado com o Swagger UI (`swagger-ui-dist`)
- **Leitura de PDF:** Python 3.12 com MarkItDown, pdfplumber e Tesseract (OCR)
- **Banco:** PostgreSQL 16 · **IAs:** New API (GPT, DeepSeek, Gemini e embeddings da OpenAI); Ollama opcional

### Limitações conhecidas

- Reprocessar o TR recria os requisitos (as validações anteriores se perdem).
- A rede neural do de-para usa embeddings prontos (sem ajuste fino com os exemplos da SP Águas).
- Em editais por lote **sem** a coluna LOTE na tabela de itens, cada item vira um lote (o sistema avisa na Etapa 01).

---

## Licença

Distribuído sob a licença **Apache 2.0**. Veja o arquivo [`LICENSE`](LICENSE).
