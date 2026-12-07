// Perguntas frequentes do menu Ajuda › FAQ (para todos os perfis).
// O texto segue o README (seção 5, "Como usar o sistema", e a seção 11, "Problemas comuns"):
// quando uma regra do sistema mudar, atualize os dois.
// Formato de cada resposta: lista de blocos. Texto simples vira parágrafo; { lista: [...] } vira lista;
// { tabela: { cabecalho, linhas } } vira tabela; com tipo: 'status' a 1ª coluna vira o selo colorido do status,
// com tipo: 'teclas' vira tecla. **assim** vira negrito.
// Cada grupo tem um id (para o filtro), um ícone (nome em Comuns.jsx), a etapa (quando houver) e uma frase de resumo.

export const FAQ = [
  {
    id: 'acesso', grupo: 'Acesso e perfis', icone: 'cadeado', resumo: 'Perfis, senha, bloqueios e sessão.',
    perguntas: [
      {
        p: 'Qual a diferença entre os perfis Equipe e Administrador?',
        r: [
          { tabela: { cabecalho: ['Perfil', 'O que vê e faz'], linhas: [
            ['Equipe', 'Todas as licitações, com as quatro etapas completas. Exclui só as licitações que criou.'],
            ['Administrador', 'Tudo o que a Equipe faz, mais os menus Uso das IAs, Usuários, Segurança e API (Swagger).'],
          ] } },
          'O perfil se chama **Equipe**, e não "Licitante", porque pela Lei 14.133 licitante é a empresa que disputa.',
        ],
      },
      {
        p: 'Esqueci a senha. O que faço?',
        r: [
          'Na tela de entrada, clique em **Esqueceu a senha?**. Com o e-mail do sistema configurado, chega um link para criar a nova senha, que vale por 30 minutos e uma vez só.',
          'Sem e-mail configurado, o pedido vai para o administrador, que gera uma senha temporária e entrega a você. No primeiro acesso com ela, o sistema pede para criar a sua própria senha.',
        ],
      },
      {
        p: 'Apareceu "Muitas tentativas erradas". E agora?',
        r: ['Depois de 5 senhas erradas seguidas, o e-mail fica bloqueado por 15 minutos. Espere e tente de novo, ou peça ao administrador uma **Nova senha**.'],
      },
      {
        p: 'Apareceu "Acesso bloqueado temporariamente por segurança".',
        r: ['O endereço de rede do seu computador foi bloqueado pelo monitor de segurança (por exemplo, depois de muitas senhas erradas). Avise o administrador: ele desbloqueia no menu **Segurança**.'],
      },
      {
        p: 'Criei uma conta pela tela de entrada e não consigo entrar.',
        r: ['O cadastro feito pela própria pessoa fica **aguardando aprovação** do administrador, no menu Usuários. Depois de aprovado, você entra com o perfil Equipe.'],
      },
      {
        p: 'Por que o sistema pediu para eu entrar de novo?',
        r: ['A sessão vale até você fechar a aba ou o navegador, e no máximo 12 horas. Atualizar a página (F5) não derruba a sessão.'],
      },
    ],
  },
  {
    id: 'documentos', grupo: 'Documentos', etapa: '01', icone: 'documento', resumo: 'Criar a licitação, enviar edital e TR, acompanhar a leitura.',
    perguntas: [
      {
        p: 'Como começo uma licitação?',
        r: [
          'Clique em **Nova licitação**, dê um nome e escolha a modalidade e a forma (eletrônica ou presencial). Deixando em branco, o sistema lê a modalidade, a forma e o número do título do edital.',
          'Depois envie o **Edital** (com os anexos) e o **Termo de Referência**. Para corrigir os dados mais tarde, use **Editar dados** no topo da licitação.',
        ],
      },
      {
        p: 'Enviei o documento errado.',
        r: ['Clique em **Excluir** ao lado dele. A fase preparatória recomeça com os documentos que sobraram, e os requisitos são refeitos. Enviar outro edital ou TR com conteúdo diferente também substitui o anterior, depois de confirmar.'],
      },
      {
        p: 'Posso continuar trabalhando enquanto o sistema lê os documentos?',
        r: [
          'Sim. O quadro de processamento pode ser minimizado para um círculo no canto da tela.',
          { lista: [
            '**Avisar quando terminar:** toca um som, muda o título da aba e, se o navegador permitir, mostra uma notificação. A notificação só aparece acessando por localhost; pelo endereço da rede, ficam o som e o título da aba.',
            '**Cancelar processamento:** para o que está em andamento. O que já terminou fica gravado, e **Tentar de novo** retoma depois.',
          ] },
        ],
      },
      {
        p: 'O sistema mostrou um conflito entre documentos. Quem decide?',
        r: ['Você. Quando o TR e o edital dizem coisas diferentes (por exemplo, um valor diferente na planilha), o sistema mostra os dois lados e não escolhe nenhum.'],
      },
    ],
  },
  {
    id: 'requisitos', grupo: 'Requisitos', etapa: '02', icone: 'lista', resumo: 'Validar o que a IA leu do edital e do TR.',
    perguntas: [
      {
        p: 'Por que um requisito não entrou na análise?',
        r: ['Só requisitos **validados** entram na análise. Em cada linha há os botões **editar** (corrige o que a IA leu e já valida ao salvar), **validar** e **rejeitar**. **Validar todos desta aba** valida só a aba aberta.'],
      },
      {
        p: 'O que é a "Cobertura do TR"?',
        r: ['É a conferência de que nenhuma linha do TR ficou de fora. Por exemplo, "49 de 49 linhas" quer dizer que todas as linhas viraram requisito.'],
      },
      {
        p: 'Como sei de onde a IA tirou um requisito?',
        r: ['Cada requisito mostra a origem, por exemplo **TR · p. 3** ou **Edital · p. 6**.'],
      },
    ],
  },
  {
    id: 'propostas', grupo: 'Propostas', etapa: '03', icone: 'empresa', resumo: 'Conferir e corrigir o que veio de cada empresa.',
    perguntas: [
      {
        p: 'Como confiro o que o sistema leu de uma proposta?',
        r: ['Clique em **Ver extração**: aparecem marca, modelo, especificações e os alertas de termo vago, alternativas e contradição.'],
      },
      {
        p: 'Errei o CNPJ, ou a empresa mandou mais um PDF.',
        r: ['Use **Editar proposta**, abaixo do detalhamento da empresa. Dá para corrigir CNPJ e razão social, enviar mais PDFs, trocar ou excluir um PDF. A proposta é lida de novo e a análise dela é refeita.'],
      },
      {
        p: 'O que quer dizer "Lote 1 incompleto: falta o item 2"?',
        r: ['No julgamento por lote, a empresa precisa ofertar todos os itens do lote. O aviso aparece antes da análise para você conferir se falta algum PDF.'],
      },
    ],
  },
  {
    id: 'resultados', grupo: 'Resultados', etapa: '04', icone: 'grafico', resumo: 'Status, revisão, texto de recusa, PDF e ranking.',
    perguntas: [
      {
        p: 'O que significa cada status do checklist?',
        r: [{ tabela: { tipo: 'status', cabecalho: ['Status', 'Quer dizer'], linhas: [
          ['ATENDE', 'A proposta comprova o atendimento.'],
          ['NÃO ATENDE', 'A proposta mostra algo incompatível (ou, com a chave ligada, não informa).'],
          ['NÃO COMPROVADO', 'A proposta não traz a informação (etiqueta faltante).'],
          ['VAGO', 'Termo sem compromisso, como "conforme estoque".'],
          ['PARCIAL', 'Parte atende, parte não.'],
          ['VERIFICAR EXTERNAMENTE', 'Precisa conferir em fonte oficial: benchmark, data de lançamento, ficha técnica.'],
          ['REVISAR', 'As IAs divergiram, há alternativas ou conflito: precisa de uma pessoa.'],
          ['NÃO OFERTADO', 'O fornecedor não propôs aquele item ou lote.'],
        ] } }],
      },
      {
        p: 'Qual a diferença entre NÃO ATENDE e NÃO COMPROVADO?',
        r: ['Depende da chave **Informação ausente na proposta = NÃO ATENDE**, que vale por licitação. Ligada, o que falta na proposta vira NÃO ATENDE. Desligada, vira NÃO COMPROVADO, e cabe diligência.'],
      },
      {
        p: 'A IA errou um resultado. Como corrijo?',
        r: ['Clique em **Revisar** na linha: aparece o exigido, o ofertado e a sugestão do sistema. Escolha o status certo e registre o parecer. A decisão final é sempre de quem conduz a licitação, e a correção fica no Histórico.'],
      },
      {
        p: 'Como gero o texto de recusa ou de diligência?',
        r: ['Use **Gerar texto de recusa / diligência**. O sistema monta o texto formal com cada motivo (exigido, ofertado e motivo) e a fundamentação (art. 59, II, da Lei 14.133/2021). Você pode editar, melhorar a redação com IA, copiar para o SEI ou baixar em .doc.'],
      },
      {
        p: 'Como vejo o trecho no PDF?',
        r: [
          'Em cada linha, **Ver no PDF** abre a página do edital ou do TR e a da proposta lado a lado, com o trecho pintado de amarelo.',
          { lista: [
            'Zoom pelos botões − e +, com Ctrl + rolagem do mouse, com duplo clique ou pelas teclas +, − e 0.',
            'Com a página ampliada, arraste com o mouse para movê-la. PageUp e PageDown trocam de página.',
          ] },
        ],
      },
      {
        p: 'Para que serve o botão "Pesquisar na internet"?',
        r: ['Nas linhas VERIFICAR EXTERNAMENTE, ele procura a informação do modelo ofertado em fontes oficiais e mostra o resultado com os links. É uma sugestão: confira antes de confirmar. Cada pesquisa tem custo.'],
      },
      {
        p: 'Tem jeito de revisar mais rápido?',
        r: [
          'Use o filtro **só o que falta revisar**, marque várias linhas e use a barra **Confirmar sugestão**, **Marcar como Atende** ou **Marcar como Não atende**. Um parecer já escrito não é apagado.',
          'Atalhos de teclado (clique na tabela antes):',
          { tabela: { tipo: 'teclas', cabecalho: ['Tecla', 'Faz'], linhas: [
            ['↑ ↓ ou J K', 'Navega entre as linhas'], ['Espaço', 'Seleciona a linha'], ['A ou N', 'Marca como Atende / Não atende'],
            ['C', 'Confirma a sugestão do sistema'], ['R ou Enter', 'Abre a revisão com parecer'], ['V', 'Ver no PDF'],
          ] } },
        ],
      },
      {
        p: 'Como o ranking por item ordena as empresas?',
        r: [
          'Primeiro quem atende tudo, depois quem tem só pendências, depois quem não atende algum requisito obrigatório e, por último, quem ainda não foi analisado. Dentro de cada grupo, vem primeiro a maior aderência e, empatando, o menor preço.',
          'Na aderência, atende vale 1, pendência vale 0,5, informação que falta vale 0,25 e não atende vale 0. Requisito vago fica fora da conta, e se alguém revisou a linha, vale a revisão. É uma sugestão: a decisão continua sendo de quem conduz a licitação.',
        ],
      },
      {
        p: 'O que é uma "exigência a conferir" na página Análise?',
        r: ['É um requisito em que pelo menos 60% das empresas avaliadas (duas ou mais) falharam. Vale verificar se o texto está claro e se não restringe a competição (Lei 14.133/2021, art. 9º, I, "a").'],
      },
      {
        p: 'Como sei quem alterou alguma coisa na licitação?',
        r: ['O botão **Histórico**, no topo da licitação, mostra quem fez o quê e quando: documentos, propostas, requisitos alterados, revisões (status antes e depois), análises e cancelamentos. Dá para filtrar, buscar e exportar em CSV.'],
      },
    ],
  },
  {
    id: 'problemas', grupo: 'Problemas comuns', icone: 'alerta', resumo: 'Mensagens de erro e o que fazer.',
    perguntas: [
      {
        p: 'Apareceu "O sistema não está respondendo agora".',
        r: ['O sistema pode estar reiniciando depois de uma atualização. Espere uns 20 segundos e tente de novo. Se continuar, avise o administrador.'],
      },
      {
        p: 'Uma etapa ficou com erro no quadro de processamento.',
        r: ['Clique em **Tentar de novo**. Se o erro se repetir, avise o administrador, que vê o motivo no menu Uso das IAs.'],
      },
      {
        p: 'A tela continua na versão antiga depois de uma atualização.',
        r: ['Aperte **Ctrl+F5** para o navegador buscar a tela nova. A versão aparece no rodapé da barra lateral.'],
      },
      {
        p: 'O "Avisar quando terminar" não mostra a notificação.',
        r: ['É normal acessando pelo endereço da rede: o navegador só libera notificações em localhost ou https. O som e o título da aba continuam funcionando.'],
      },
    ],
  },
];
