// Gerado por docs/modelo-dados/gerar_esquemas_openapi.py a partir de esquema.json e dicionario.py.
// Não edite à mão: mudou o banco, rode o script de novo (passo a passo no LEIA-ME da pasta).
export const ESQUEMAS_TABELAS = {
  "Licitacao": {
    "type": "object",
    "description": "Licitação. Cada licitação cadastrada. Na tela se chama \"Licitação\"; o nome da tabela vem da primeira versão, quando o sistema só tratava pregões. (tabela pregoes)",
    "required": [
      "id",
      "nome",
      "status",
      "criado_em",
      "atualizado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da licitação (gerado pelo sistema)."
      },
      "nome": {
        "type": "string",
        "description": "Nome dado na tela para identificar a licitação."
      },
      "numero": {
        "type": "string",
        "nullable": true,
        "description": "Número da licitação no órgão (ex.: 54/2026)."
      },
      "processo": {
        "type": "string",
        "nullable": true,
        "description": "Número do processo SEI."
      },
      "orgao": {
        "type": "string",
        "nullable": true,
        "description": "Órgão que licita (lido do edital ou digitado)."
      },
      "uasg": {
        "type": "string",
        "nullable": true,
        "description": "Código UASG do órgão, quando houver."
      },
      "criterio": {
        "type": "string",
        "nullable": true,
        "description": "Critério de julgamento escrito no edital (menor preço por item, por grupo, global...)."
      },
      "valor_total": {
        "type": "number",
        "nullable": true,
        "description": "Valor total estimado da contratação, em reais."
      },
      "validade_minima_dias": {
        "type": "integer",
        "nullable": true,
        "description": "Validade mínima da proposta exigida pelo edital, em dias."
      },
      "status": {
        "type": "string",
        "description": "Situação da licitação no sistema (ex.: rascunho, analisado, erro)."
      },
      "criado_por": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Usuário que cadastrou. Só ele (ou um administrador) pode excluir."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora do cadastro."
      },
      "atualizado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da última alteração."
      },
      "lote_inicio": {
        "type": "string",
        "format": "date-time",
        "nullable": true,
        "description": "Início do processamento em andamento: as tarefas criadas a partir daqui contam no percentual da tela."
      },
      "ausencia_reprova": {
        "type": "boolean",
        "nullable": true,
        "description": "Informação ausente na proposta conta como NÃO ATENDE? Vazio = usa o padrão do .env (AUSENCIA_COMO_NAO_ATENDE)."
      },
      "julgamento_por_lote": {
        "type": "boolean",
        "nullable": true,
        "description": "Julgamento por grupo (a empresa precisa ofertar todos os itens do grupo)? Vazio = detectar pelo critério do edital."
      },
      "julgamento_fonte": {
        "nullable": true,
        "description": "De onde veio o critério de julgamento: modo (item ou grupo), evidências e conflito encontrado."
      },
      "modalidade": {
        "type": "string",
        "nullable": true,
        "description": "Modalidade da Lei 14.133, art. 28 (pregão, concorrência, concurso, leilão, diálogo competitivo)."
      },
      "forma": {
        "type": "string",
        "nullable": true,
        "description": "Eletrônica ou presencial."
      }
    }
  },
  "Documento": {
    "type": "object",
    "description": "Documento. Cada PDF enviado para a licitação: edital, TR, anexos e propostas. (tabela documentos)",
    "required": [
      "id",
      "pregao_id",
      "papel",
      "publico",
      "nome_arquivo",
      "hash",
      "status",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do documento."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação a que pertence."
      },
      "papel": {
        "type": "string",
        "description": "Que documento é: edital, tr, anexo, proposta ou complementar (catálogo, prospecto da mesma empresa)."
      },
      "publico": {
        "type": "boolean",
        "description": "Documento público (edital, TR)? Só documento público pode ir para a ia-leve gratuita."
      },
      "nome_arquivo": {
        "type": "string",
        "description": "Nome original do arquivo enviado."
      },
      "hash": {
        "type": "string",
        "description": "Impressão digital do arquivo: o sistema reconhece o mesmo PDF enviado de novo para a mesma licitação."
      },
      "paginas": {
        "type": "integer",
        "nullable": true,
        "description": "Número de páginas."
      },
      "analise": {
        "nullable": true,
        "description": "Resultado da leitura do documento (texto por página, estrutura encontrada)."
      },
      "status": {
        "type": "string",
        "description": "Situação da leitura do documento (ex.: recebido, erro, cancelado)."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora do envio."
      }
    }
  },
  "ParteDocumento": {
    "type": "object",
    "description": "Parte do documento. Os capítulos e anexos encontrados dentro de um documento (ex.: Termo de Referência, Habilitação, Modelo de proposta), com a página onde começam. (tabela partes_documento)",
    "required": [
      "id",
      "documento_id",
      "pregao_id",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da parte."
      },
      "documento_id": {
        "type": "string",
        "format": "uuid",
        "description": "Documento em que a parte foi encontrada."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação (repetida aqui para consultas rápidas; sem chave estrangeira)."
      },
      "titulo": {
        "type": "string",
        "nullable": true,
        "description": "Título da parte como aparece no documento."
      },
      "nome": {
        "type": "string",
        "nullable": true,
        "description": "Nome padronizado da parte."
      },
      "tipo": {
        "type": "string",
        "nullable": true,
        "description": "Tipo da parte (especificação, habilitação, geral...)."
      },
      "pagina_inicio": {
        "type": "integer",
        "nullable": true,
        "description": "Página onde a parte começa."
      },
      "gera_requisitos": {
        "type": "boolean",
        "nullable": true,
        "description": "Desta parte saem requisitos? Partes como modelos de declaração não geram."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da leitura."
      }
    }
  },
  "Item": {
    "type": "object",
    "description": "Item. Os itens da licitação, lidos da planilha de itens do edital ou do TR. (tabela itens)",
    "required": [
      "id",
      "pregao_id",
      "numero",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do item."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "numero": {
        "type": "string",
        "description": "Número do item como texto (único por licitação). Hoje é normalizado (\"003\" vira \"3\"); a POC muda isso."
      },
      "lote": {
        "type": "string",
        "nullable": true,
        "description": "Grupo do item, quando houver."
      },
      "descricao": {
        "type": "string",
        "nullable": true,
        "description": "Descrição do item."
      },
      "unidade": {
        "type": "string",
        "nullable": true,
        "description": "Unidade de fornecimento (un., caixa, serviço...)."
      },
      "quantidade": {
        "type": "integer",
        "nullable": true,
        "description": "Quantidade."
      },
      "valor_unitario_estimado": {
        "type": "number",
        "nullable": true,
        "description": "Valor unitário estimado, em reais."
      },
      "codigos_catalogo": {
        "nullable": true,
        "description": "Códigos de catálogo citados (CATMAT, CATSER)."
      },
      "fonte": {
        "nullable": true,
        "description": "Onde a informação foi lida (documento, página, trecho)."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da leitura."
      }
    }
  },
  "Requisito": {
    "type": "object",
    "description": "Requisito. Cada exigência extraída do edital ou do TR: técnica, de um item, de um grupo ou geral, e de habilitação. (tabela requisitos)",
    "required": [
      "id",
      "pregao_id",
      "codigo",
      "categoria",
      "atributo",
      "tipo",
      "obrigatorio",
      "origem",
      "status_validacao",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do requisito."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "item_numero": {
        "type": "string",
        "nullable": true,
        "description": "Número do item, como texto. Vazio = requisito geral ou do grupo. Liga ao item pelo número, sem chave estrangeira."
      },
      "codigo": {
        "type": "string",
        "description": "Código do requisito exibido na tela."
      },
      "linha_codigo": {
        "type": "string",
        "nullable": true,
        "description": "Linha do esqueleto de onde saiu (liga a linhas_esqueleto.codigo pelo valor)."
      },
      "categoria": {
        "type": "string",
        "description": "TECNICO ou HABILITACAO."
      },
      "secao": {
        "type": "string",
        "nullable": true,
        "description": "Seção do documento."
      },
      "atributo": {
        "type": "string",
        "description": "O que é exigido (ex.: memória RAM, garantia)."
      },
      "tipo": {
        "type": "string",
        "description": "Como comparar: numerico, faixa, booleano, opcao, norma, condicional, texto_livre, verificacao_externa ou campos_proposta."
      },
      "operador": {
        "type": "string",
        "nullable": true,
        "description": "Comparação para valores (>=, , <)."
      },
      "valor": {
        "nullable": true,
        "description": "Valor exigido."
      },
      "valor_min": {
        "type": "number",
        "nullable": true,
        "description": "Mínimo da faixa."
      },
      "valor_max": {
        "type": "number",
        "nullable": true,
        "description": "Máximo da faixa."
      },
      "unidade": {
        "type": "string",
        "nullable": true,
        "description": "Unidade do valor (GB, meses, W...)."
      },
      "opcoes": {
        "nullable": true,
        "description": "Opções aceitas, quando o tipo é opcao."
      },
      "condicao": {
        "type": "string",
        "nullable": true,
        "description": "Condição para o requisito valer (ex.: \"se for ofertado monitor\")."
      },
      "obrigatorio": {
        "type": "boolean",
        "description": "É obrigatório? Desejáveis não reprovam."
      },
      "conflito": {
        "type": "string",
        "nullable": true,
        "description": "Aviso quando a extração teve problema e o requisito precisa de conferência."
      },
      "origem": {
        "description": "Evidência: documento, página e trecho de onde saiu."
      },
      "status_validacao": {
        "type": "string",
        "description": "pendente, validado ou rejeitado."
      },
      "extraido_por": {
        "type": "string",
        "nullable": true,
        "description": "Qual IA (ou regra) extraiu."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da extração."
      },
      "lote": {
        "type": "string",
        "nullable": true,
        "description": "Grupo do requisito. Com item vazio e grupo preenchido, vale para todos os itens do grupo."
      }
    }
  },
  "Conflito": {
    "type": "object",
    "description": "Conflito de informação. Informações que aparecem diferentes em dois lugares dos documentos (ex.: critério de julgamento, valor estimado de um item) e precisam de conferência. (tabela conflitos)",
    "required": [
      "id",
      "pregao_id",
      "campo",
      "valores",
      "resolvido",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do conflito."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "campo": {
        "type": "string",
        "description": "Que informação diverge (ex.: \"Critério de julgamento\")."
      },
      "valores": {
        "description": "Os valores encontrados e onde cada um aparece."
      },
      "resolvido": {
        "type": "boolean",
        "description": "Alguém já conferiu?"
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora em que foi encontrado."
      }
    }
  },
  "Fornecedor": {
    "type": "object",
    "description": "Fornecedor. Empresas que enviaram proposta, identificadas pelo CNPJ. Uma empresa aparece uma vez só, mesmo participando de várias licitações. (tabela fornecedores)",
    "required": [
      "id",
      "cnpj",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do fornecedor."
      },
      "cnpj": {
        "type": "string",
        "description": "CNPJ (único)."
      },
      "razao_social": {
        "type": "string",
        "nullable": true,
        "description": "Razão social."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora do primeiro cadastro."
      }
    }
  },
  "Proposta": {
    "type": "object",
    "description": "Proposta. A proposta de uma empresa numa licitação. Os PDFs complementares da mesma empresa apontam para a proposta principal. (tabela propostas)",
    "required": [
      "id",
      "pregao_id",
      "fornecedor_id",
      "status",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da proposta."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "fornecedor_id": {
        "type": "string",
        "format": "uuid",
        "description": "Empresa que enviou."
      },
      "documento_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "PDF da proposta."
      },
      "validade_dias": {
        "type": "integer",
        "nullable": true,
        "description": "Validade da proposta declarada, em dias."
      },
      "prazo_entrega_dias": {
        "type": "integer",
        "nullable": true,
        "description": "Prazo de entrega declarado, em dias."
      },
      "garantia_meses": {
        "type": "integer",
        "nullable": true,
        "description": "Garantia declarada, em meses."
      },
      "referencias_externas": {
        "nullable": true,
        "description": "Trechos que mandam conferir em outro lugar (site do fabricante, catálogo)."
      },
      "status": {
        "type": "string",
        "description": "Situação da leitura da proposta (ex.: recebida, cancelada)."
      },
      "extraido_por": {
        "type": "string",
        "nullable": true,
        "description": "Qual IA leu a proposta."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora do envio."
      },
      "principal_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Proposta principal, quando este PDF complementa outro da mesma empresa. Vazio = é a principal."
      },
      "itens_disputados": {
        "nullable": true,
        "description": "Itens que a empresa declarou disputar no envio. Vazio = todos os encontrados na proposta."
      }
    }
  },
  "ItemOfertado": {
    "type": "object",
    "description": "Item da proposta. Cada item ofertado numa proposta: marca, modelo, quantidade e preço. (tabela itens_proposta)",
    "required": [
      "id",
      "proposta_id",
      "pregao_id",
      "item_numero",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do item ofertado."
      },
      "proposta_id": {
        "type": "string",
        "format": "uuid",
        "description": "Proposta."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação (repetida para consultas; sem chave estrangeira)."
      },
      "item_numero": {
        "type": "string",
        "description": "Número do item como a empresa escreveu. Liga ao item do edital pelo número, sem chave estrangeira."
      },
      "marca": {
        "type": "string",
        "nullable": true,
        "description": "Marca ofertada."
      },
      "fabricante": {
        "type": "string",
        "nullable": true,
        "description": "Fabricante."
      },
      "modelo": {
        "type": "string",
        "nullable": true,
        "description": "Modelo ofertado."
      },
      "quantidade": {
        "type": "integer",
        "nullable": true,
        "description": "Quantidade ofertada."
      },
      "valor_unitario": {
        "type": "number",
        "nullable": true,
        "description": "Valor unitário ofertado, em reais."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da leitura."
      }
    }
  },
  "Especificacao": {
    "type": "object",
    "description": "Especificação. Cada característica declarada pela empresa para um item ofertado (ex.: \"Memória: 16 GB\"). (tabela especificacoes)",
    "required": [
      "id",
      "item_proposta_id",
      "codigo",
      "origem",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da especificação."
      },
      "item_proposta_id": {
        "type": "string",
        "format": "uuid",
        "description": "Item ofertado."
      },
      "codigo": {
        "type": "string",
        "description": "Código da especificação dentro do item."
      },
      "secao_declarada": {
        "type": "string",
        "nullable": true,
        "description": "Seção da proposta em que aparece."
      },
      "atributo_declarado": {
        "type": "string",
        "nullable": true,
        "description": "Atributo como a empresa escreveu."
      },
      "valor": {
        "nullable": true,
        "description": "Valor declarado."
      },
      "unidade": {
        "type": "string",
        "nullable": true,
        "description": "Unidade do valor."
      },
      "vago": {
        "type": "boolean",
        "nullable": true,
        "description": "Termo sem compromisso verificável (\"ou superior\", \"de acordo com o edital\")?"
      },
      "alternativas": {
        "nullable": true,
        "description": "Opções oferecidas quando a empresa não fixa uma só."
      },
      "contradiz": {
        "type": "string",
        "nullable": true,
        "description": "Descrição de contradição com outro trecho da proposta."
      },
      "negado": {
        "type": "boolean",
        "nullable": true,
        "description": "A proposta declara que NÃO atende?"
      },
      "identificador_modelo": {
        "type": "boolean",
        "nullable": true,
        "description": "O valor é o próprio modelo do produto (a conferência vai para a ficha técnica)?"
      },
      "origem": {
        "description": "Evidência: arquivo, página e trecho."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora da leitura."
      }
    }
  },
  "Depara": {
    "type": "object",
    "description": "De-para. O par requisito x especificação encontrado para cada item ofertado: qual trecho da proposta responde a qual exigência. (tabela depara)",
    "required": [
      "id",
      "pregao_id",
      "requisito_id",
      "item_proposta_id",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do par."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação (sem chave estrangeira)."
      },
      "requisito_id": {
        "type": "string",
        "format": "uuid",
        "description": "Requisito."
      },
      "item_proposta_id": {
        "type": "string",
        "format": "uuid",
        "description": "Item ofertado."
      },
      "especificacao_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Especificação escolhida. Vazio = nada na proposta responde ao requisito."
      },
      "secao_casada": {
        "type": "string",
        "nullable": true,
        "description": "Seção da proposta em que o par foi encontrado."
      },
      "confianca": {
        "type": "number",
        "nullable": true,
        "description": "Confiança do par, de 0 a 1."
      },
      "metodo": {
        "type": "string",
        "nullable": true,
        "description": "Como o par foi encontrado: o método da comparação automática, humano (escolhido na tela) ou sem_especificacoes."
      },
      "validado_por": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Usuário que confirmou o par na tela (sem chave estrangeira). Par confirmado não é refeito."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora."
      }
    }
  },
  "Avaliacao": {
    "type": "object",
    "description": "Avaliação (linha do checklist). O resultado de cada requisito para cada item ofertado: atende, não atende ou precisa de conferência, com justificativa, evidência e a revisão humana. (tabela avaliacoes)",
    "required": [
      "id",
      "pregao_id",
      "requisito_id",
      "item_proposta_id",
      "status",
      "revisao_status",
      "criado_em",
      "faltante"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da linha do checklist."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação (sem chave estrangeira)."
      },
      "requisito_id": {
        "type": "string",
        "format": "uuid",
        "description": "Requisito."
      },
      "item_proposta_id": {
        "type": "string",
        "format": "uuid",
        "description": "Item ofertado (um resultado por par requisito x item, regra de unicidade)."
      },
      "status": {
        "type": "string",
        "description": "ATENDE, NÃO ATENDE, PARCIAL, NÃO COMPROVADO, VAGO, VERIFICAR EXTERNAMENTE, REVISAR ou NÃO OFERTADO."
      },
      "justificativa": {
        "type": "string",
        "nullable": true,
        "description": "Explicação do resultado escrita pela regra ou pela IA. Hoje não é editável (não conformidade da validação)."
      },
      "metodo": {
        "type": "string",
        "nullable": true,
        "description": "regra (comparação direta), ia ou pesquisa_web."
      },
      "aliases": {
        "nullable": true,
        "description": "IAs que julgaram a linha."
      },
      "concordancia_ias": {
        "type": "boolean",
        "nullable": true,
        "description": "As IAs concordaram?"
      },
      "evidencia": {
        "nullable": true,
        "description": "Trechos do edital e da proposta usados no julgamento."
      },
      "revisao_status": {
        "type": "string",
        "description": "pendente, confirmado ou corrigido pela pessoa."
      },
      "revisao_parecer": {
        "type": "string",
        "nullable": true,
        "description": "Parecer escrito na revisão."
      },
      "revisao_usuario": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Quem revisou (sem chave estrangeira)."
      },
      "revisao_em": {
        "type": "string",
        "format": "date-time",
        "nullable": true,
        "description": "Quando revisou."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora do julgamento."
      },
      "faltante": {
        "type": "boolean",
        "description": "A informação simplesmente não estava na proposta?"
      },
      "pesquisa_web": {
        "nullable": true,
        "description": "Resultado da pesquisa na internet (VERIFICAR EXTERNAMENTE): o que achou, fontes e status anterior."
      }
    }
  },
  "Historico": {
    "type": "object",
    "description": "Histórico. Quem fez o quê e quando em cada licitação: documentos, propostas, requisitos, revisões, análise e cancelamentos. Usado em auditoria e recurso. (tabela historico)",
    "required": [
      "id",
      "pregao_id",
      "acao",
      "descricao",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do registro."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "usuario_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Quem fez (sem chave estrangeira). Vazio quando a ação é do próprio sistema."
      },
      "usuario_nome": {
        "type": "string",
        "nullable": true,
        "description": "Nome de quem fez, gravado no momento (\"Sistema\" nas ações automáticas)."
      },
      "acao": {
        "type": "string",
        "description": "Ação em código curto."
      },
      "descricao": {
        "type": "string",
        "description": "Descrição em português."
      },
      "detalhes": {
        "nullable": true,
        "description": "Dados da ação (antes e depois, itens afetados)."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora."
      }
    }
  },
  "Tarefa": {
    "type": "object",
    "description": "Tarefa. A fila de processamento: cada etapa a executar (ler documento, extrair requisitos de um grupo, analisar proposta, pesquisar na internet). (tabela tarefas)",
    "required": [
      "id",
      "pregao_id",
      "tipo",
      "chave",
      "status",
      "tentativas",
      "criado_em",
      "atualizado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da tarefa."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "description": "Licitação."
      },
      "tipo": {
        "type": "string",
        "description": "Etapa: analisar_documento, e3_lote, e3b_capitulo, analisar_proposta, analisar_item_proposta, analisar_habilitacao ou pesquisar_externo."
      },
      "chave": {
        "type": "string",
        "description": "Chave que evita criar a mesma tarefa duas vezes."
      },
      "status": {
        "type": "string",
        "description": "pendente, executando, concluida, erro ou cancelada."
      },
      "tentativas": {
        "type": "integer",
        "description": "Quantas vezes já foi tentada."
      },
      "erro": {
        "type": "string",
        "nullable": true,
        "description": "Mensagem do último erro."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora de criação."
      },
      "atualizado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Última mudança de situação."
      },
      "progresso": {
        "nullable": true,
        "description": "Percentual e mensagem mostrados na janela de progresso."
      }
    }
  },
  "EventoSeguranca": {
    "type": "object",
    "description": "Evento de segurança. Monitor de segurança: logins, tentativas de ataque e acessos negados. (tabela eventos_seguranca)",
    "required": [
      "id",
      "criado_em",
      "tipo",
      "gravidade"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do evento."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora."
      },
      "tipo": {
        "type": "string",
        "description": "login_ok, login_falhou, forca_bruta, injecao, varredura, acesso_indevido, acesso_negado, limite_excedido, ip_bloqueado ou auditoria."
      },
      "gravidade": {
        "type": "string",
        "description": "info, baixa, media ou alta."
      },
      "ip": {
        "type": "string",
        "nullable": true,
        "description": "Endereço de origem."
      },
      "email": {
        "type": "string",
        "nullable": true,
        "description": "E-mail usado na tentativa, quando houver."
      },
      "usuario_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Usuário, quando identificado (sem chave estrangeira)."
      },
      "metodo": {
        "type": "string",
        "nullable": true,
        "description": "Método HTTP."
      },
      "caminho": {
        "type": "string",
        "nullable": true,
        "description": "Endereço acessado."
      },
      "detalhe": {
        "type": "string",
        "nullable": true,
        "description": "Detalhe do evento."
      },
      "navegador": {
        "type": "string",
        "nullable": true,
        "description": "Navegador informado."
      }
    }
  },
  "BloqueioIp": {
    "type": "object",
    "description": "Bloqueio de IP. Endereços bloqueados, automaticamente (força bruta, ataque) ou pelo administrador. (tabela bloqueios_ip)",
    "required": [
      "id",
      "ip",
      "ate",
      "automatico",
      "ativo",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador do bloqueio."
      },
      "ip": {
        "type": "string",
        "description": "Endereço bloqueado."
      },
      "motivo": {
        "type": "string",
        "nullable": true,
        "description": "Motivo."
      },
      "ate": {
        "type": "string",
        "format": "date-time",
        "description": "Até quando vale."
      },
      "automatico": {
        "type": "boolean",
        "description": "Bloqueio automático?"
      },
      "criado_por": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Administrador que bloqueou (sem chave estrangeira)."
      },
      "ativo": {
        "type": "boolean",
        "description": "Está valendo?"
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Quando foi criado."
      }
    }
  },
  "ExecucaoIa": {
    "type": "object",
    "description": "Execução de IA. Registro de cada chamada de IA: qual IA, modelo, tokens, tempo e resultado. Alimenta o painel de IA e o custo estimado por licitação. (tabela execucoes_ia)",
    "required": [
      "id",
      "criado_em"
    ],
    "properties": {
      "id": {
        "type": "string",
        "format": "uuid",
        "description": "Identificador da chamada."
      },
      "pregao_id": {
        "type": "string",
        "format": "uuid",
        "nullable": true,
        "description": "Licitação (sem chave estrangeira; vazio em testes)."
      },
      "tarefa": {
        "type": "string",
        "nullable": true,
        "description": "Tarefa do pipeline que chamou a IA."
      },
      "alias": {
        "type": "string",
        "nullable": true,
        "description": "Apelido usado (ia-leve, ia-media, ia-forte)."
      },
      "modelo": {
        "type": "string",
        "nullable": true,
        "description": "Modelo que de fato respondeu (informado pelo New API)."
      },
      "tokens": {
        "type": "integer",
        "nullable": true,
        "description": "Total de tokens."
      },
      "latencia_ms": {
        "type": "integer",
        "nullable": true,
        "description": "Tempo de resposta, em milissegundos."
      },
      "status": {
        "type": "string",
        "nullable": true,
        "description": "ok, invalido, erro ou pulado."
      },
      "erro": {
        "type": "string",
        "nullable": true,
        "description": "Mensagem de erro ou motivo da recusa."
      },
      "criado_em": {
        "type": "string",
        "format": "date-time",
        "description": "Data e hora."
      },
      "tokens_entrada": {
        "type": "integer",
        "nullable": true,
        "description": "Tokens de entrada."
      },
      "tokens_saida": {
        "type": "integer",
        "nullable": true,
        "description": "Tokens de saída."
      },
      "tokens_raciocinio": {
        "type": "integer",
        "nullable": true,
        "description": "Tokens de raciocínio (cobrados, mas não aparecem na resposta)."
      },
      "tokens_cache": {
        "type": "integer",
        "nullable": true,
        "description": "Tokens de entrada lidos do cache (mais baratos)."
      }
    }
  }
};
