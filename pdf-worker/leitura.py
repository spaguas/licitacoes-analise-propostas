"""Leitura de PDFs de licitação.

Único trecho da aplicação em Python: as bibliotecas que funcionaram nos testes com documentos
reais (MarkItDown, pdfplumber e Tesseract) são de Python. Nada aqui usa IA.
"""
import hashlib
import io
import re
import unicodedata

import pdfplumber

try:
    from markitdown import MarkItDown
    _markitdown = MarkItDown()
except Exception:  # MarkItDown é opcional: sem ele, o texto vem do pdfplumber
    _markitdown = None

RODAPE = re.compile(r"^\s*(\d+\s+de\s+\d+|.*\bpg\.\s*\d+\s*)$", re.I)


def normalizar(texto):
    """Normaliza para comparação: sem acento, maiúsculo e com espaços simples."""
    t = unicodedata.normalize("NFKD", texto or "")
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = t.replace("“", '"').replace("”", '"').replace("’", "'")
    return re.sub(r"\s+", " ", t).strip().upper()


# ---------------------------------------------------------------- conversão
# extract_tables é a parte mais lenta da leitura e era feita 3 vezes por página (conversão, tabela de itens
# e anexos de especificação). Agora é feita uma vez e reaproveitada. Guarda só os últimos documentos.
_CACHE_TABELAS = {}


def _tabelas_por_pagina(pdf_bytes, pdf=None):
    chave = hashlib.sha1(pdf_bytes).hexdigest()
    if chave in _CACHE_TABELAS:
        return _CACHE_TABELAS[chave]
    if pdf is None:
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as doc:
            tabelas = [pg.extract_tables() for pg in doc.pages]
    else:
        tabelas = [pg.extract_tables() for pg in pdf.pages]
    while len(_CACHE_TABELAS) >= 4:
        _CACHE_TABELAS.pop(next(iter(_CACHE_TABELAS)))
    _CACHE_TABELAS[chave] = tabelas
    return tabelas


def converter(pdf_bytes):
    """Texto por página, células de tabelas, Markdown e páginas sem texto (candidatas a OCR)."""
    paginas, celulas, sem_texto = [], [], []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        tabelas_doc = _tabelas_por_pagina(pdf_bytes, pdf)
        for i, p in enumerate(pdf.pages, start=1):
            texto = p.extract_text() or ""
            paginas.append({"pagina": i, "texto": texto, "imagens": len(p.images)})
            if len(texto.strip()) < 40:
                sem_texto.append(i)
            for tabela in tabelas_doc[i - 1]:
                for linha in tabela:
                    for c in linha:
                        if c and c.strip():
                            celulas.append({"pagina": i, "texto": c})
    markdown = ""
    if _markitdown is not None:
        try:
            markdown = _markitdown.convert_stream(io.BytesIO(pdf_bytes), file_extension=".pdf").text_content
        except Exception:
            markdown = ""
    if not markdown:
        markdown = "\n\n".join(p["texto"] for p in paginas)
    return {"paginas": paginas, "celulas": celulas, "markdown": markdown, "paginas_sem_texto": sem_texto}


def ocr(pdf_bytes, paginas, idioma="por"):
    """OCR só nas páginas pedidas (PDF escaneado)."""
    import pytesseract
    saida = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for n in paginas:
            img = pdf.pages[n - 1].to_image(resolution=200).original
            saida.append({"pagina": n, "texto": pytesseract.image_to_string(img, lang=idioma)})
    return saida


# ---------------------------------------------------------------- linhas com layout
def _linhas(pdf_bytes):
    """Cada linha com página, recuo, negrito e nível de marcador de lista.

    Nos PDFs testados, os marcadores de lista são desenhos (curves/rects), não texto.
    """
    out = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for pi, p in enumerate(pdf.pages, start=1):
            marcadores = [(o["x0"], o["top"]) for o in (p.curves + p.rects)
                          if o["x0"] < 120 and (o["x1"] - o["x0"]) < 8 and (o["bottom"] - o["top"]) < 8]
            for l in p.extract_text_lines(return_chars=True):
                t = l["text"].strip()
                if not t or RODAPE.match(t):
                    continue
                m = [bx for bx, bt in marcadores if abs(bt - l["top"]) < 6 and bx < l["x0"]]
                letras = [c for c in l["chars"] if c["text"].strip()]
                out.append({
                    "pagina": pi,
                    "x0": round(l["x0"]),
                    "marcador_x": round(min(m)) if m else None,
                    "negrito": bool(letras) and all("Bold" in c["fontname"] for c in letras),
                    "texto": t,
                })
    return out


# ---------------------------------------------------------------- partes do edital
TIPOS_PARTE = [
    ("termo_referencia", r"TERMO DE REFER"),
    ("estudo_tecnico", r"ESTUDO TECNICO"),
    ("minuta_contrato", r"CONTRATO"),
    ("norma_interna", r"PORTARIA|CODIGO DE CONDUTA"),
    ("modelo_proposta", r"PROPOSTA"),
    ("modelo_declaracao", r"DECLARA"),
    ("planilha_orcamentaria", r"PLANILHA|ORCAMENT"),
]
GERA_REQUISITOS = {"termo_referencia"}


def partes(pdf_bytes, linhas=None):
    """Detecta os anexos ('ANEXO II' + título na linha seguinte) e se geram requisitos."""
    linhas = linhas or _linhas(pdf_bytes)
    achados = []
    for i, l in enumerate(linhas):
        texto = l["texto"].strip()
        if re.fullmatch(r"ANEXO\s+[IVXLC]+(\.\d+)?", texto):
            titulo = linhas[i + 1]["texto"] if i + 1 < len(linhas) else ""
            tipo = next((t for t, p in TIPOS_PARTE if re.search(p, normalizar(titulo))), "outro")
            achados.append({"titulo": texto, "nome": titulo.strip(), "tipo": tipo,
                            "pagina_inicio": l["pagina"], "gera_requisitos": tipo in GERA_REQUISITOS})
            continue
        m = TITULO_ANEXO.match(texto)
        if m:
            # "10. Anexo I - Adaptador HDMI para VGA": anexo com título na mesma linha. Se as linhas seguintes
            # dizem "ESPECIFICAÇÃO TÉCNICA", é a especificação de um objeto e gera requisitos técnicos.
            seguintes = " ".join(normalizar(x["texto"]) for x in linhas[i + 1:i + 4])
            nome = m.group(2).strip()
            if "ESPECIFICACAO TECNICA" in seguintes:
                tipo = "especificacao_tecnica"
            else:
                tipo = next((t for t, p in TIPOS_PARTE if re.search(p, normalizar(nome))), "outro")
            achados.append({"titulo": f"ANEXO {m.group(1).upper()}", "nome": nome, "tipo": tipo, "pagina_inicio": l["pagina"],
                            "gera_requisitos": tipo in GERA_REQUISITOS or tipo == "especificacao_tecnica"})
    return achados


# ---------------------------------------------------------------- tabelas de itens
def _brl(v):
    if not v:
        return None
    m = re.search(r"[\d.]+,\d{2}", v)
    return float(m.group(0).replace(".", "").replace(",", ".")) if m else None


def _num(v):
    m = re.search(r"\d+", v or "")
    return int(m.group(0)) if m else None


def _coluna(cab, *padroes):
    for i, c in enumerate(cab):
        if any(re.search(p, c) for p in padroes):
            return i
    return None


def _cabecalho(tb):
    """Cabeçalho da tabela, juntando a segunda linha quando o título da coluna quebra em duas
    ("VALOR" + "UNITÁRIO", "CATMAT" + "BEC"/"COMPRAS"). Devolve (cabeçalho, índice da 1ª linha de dados)."""
    cab = [normalizar(c) for c in tb[0]]
    if len(tb) > 2 and not re.fullmatch(r"\d+", (tb[1][0] or "").strip()):
        segunda = [normalizar(c) for c in tb[1]]
        if any(segunda):
            return [f"{a} {b}".strip() for a, b in zip(cab, segunda)], 2
    return cab, 1


def _mapa_colunas(cab):
    ci = _coluna(cab, r"^ITEM$")
    cd = _coluna(cab, r"ESPECIFICA|DESCRI")
    # Quantidade: "QUANT"/"QTD" ou, como no TR da SP Águas, uma coluna só "TOTAL" (o valor total é "VALOR TOTAL").
    cq = _coluna(cab, r"QUANT|QTD")
    if cq is None:
        cq = _coluna(cab, r"^TOTAL$")
    if ci is None or cq is None or cd is None:
        return None
    return {
        "item": ci, "quantidade": cq, "descricao": cd,
        "lote": _coluna(cab, r"^LOTE$"), "unidade": _coluna(cab, r"UNIDADE"),
        "unitario": _coluna(cab, r"UNITARIO"), "total": _coluna(cab, r"VALOR\s*TOTAL"),
        "anexo": _coluna(cab, r"^ANEXO"),
        "codigos": [(i, c) for i, c in enumerate(cab) if re.search(r"CATMAT|CATSER|PMC|CODIGO|BEC|COMPRAS", c)],
    }


def tabelas_de_itens(pdf_bytes):
    """Toda tabela com colunas de item + quantidade + especificação/descrição.

    Tabela que continua na página seguinte sem repetir o cabeçalho é emendada na anterior,
    desde que tenha o mesmo número de colunas e comece com número de item."""
    encontradas, anterior = [], None  # anterior = (mapa de colunas, nº de colunas, tabela em montagem)
    for pi, tabelas_pagina in enumerate(_tabelas_por_pagina(pdf_bytes), start=1):
        for tb in tabelas_pagina:
            if not tb or len(tb) < 2:
                continue
            cab, inicio = _cabecalho(tb)
            mapa = _mapa_colunas(cab)
            continuacao = False
            if mapa is None:
                linhas_com_item = [r for r in tb if re.fullmatch(r"\d+", (r[0] or "").strip())]
                if anterior and len(tb[0]) == anterior[1] and linhas_com_item:
                    mapa, inicio, continuacao = anterior[0], 0, True
                else:
                    anterior = None
                    continue
            itens = []
            for row in tb[inicio:]:
                row = [(c or "").replace("\n", " ").strip() for c in row]
                if not re.fullmatch(r"\d+", row[mapa["item"]] or ""):
                    continue
                pega = lambda chave: row[mapa[chave]] if mapa[chave] is not None else None
                itens.append({
                    "item": str(int(row[mapa["item"]])),
                    "lote": pega("lote"),
                    "descricao": row[mapa["descricao"]],
                    "anexo": (pega("anexo") or "").upper() or None,
                    "codigos_catalogo": [{"tipo": nome, "codigo": row[i]} for i, nome in mapa["codigos"] if row[i]],
                    "unidade": pega("unidade"),
                    "quantidade": _num(row[mapa["quantidade"]]),
                    "valor_unitario_estimado": _brl(pega("unitario")),
                    "valor_total_estimado": _brl(pega("total")),
                })
            if not itens:
                continue
            if continuacao:
                anterior[2]["itens"].extend(itens)
            else:
                tabela = {"pagina": pi, "itens": itens}
                encontradas.append(tabela)
                anterior = (mapa, len(tb[0]), tabela)
    return encontradas


# ---------------------------------------------------------------- anexos de especificação técnica por item
# "10. Anexo I - Adaptador HDMI para VGA", "ANEXO X – FONTE DE ALIMENTAÇÃO", "Anexo XIX: Processador"
TITULO_ANEXO = re.compile(r"^(?:\d+(?:\.\d+)*\.?\s+)?ANEXO\s+([IVXLC]+)\s*[-–—:]\s*(.+)$", re.I)
CODIGO_LINHA = re.compile(r"^\d+(?:\.\d+)*$")


def _juntar_valor(partes_texto):
    """Junta as linhas de uma célula de valor: lista ("No mínimo 2 x CPU", "No mínimo 4 x SATA") vira "; ";
    frase quebrada no meio continua com espaço; palavra hifenizada no fim da linha emenda sem espaço."""
    saida = ""
    for t in (x.strip() for x in partes_texto):
        if not t:
            continue
        if not saida:
            saida = t
        elif saida.endswith("-") or saida.endswith("/") or t.startswith("/"):
            saida += t
        elif (t[0].isupper() or t[0].isdigit()) and not re.search(r"[,(;:=+x]$|\b(de|da|do|das|dos|e|ou|com|a|o|em|por|para|até|no|na|mínimo|máximo)$", saida, re.I):
            saida += "; " + t
        else:
            saida += " " + t
    return saida


def especificacoes_dos_anexos(pdf_bytes, linhas=None):
    """Anexos de especificação técnica (um por objeto): título do anexo + tabela "ITEM | CARACTERÍSTICAS".

    Cada linha com código de 3 níveis (2.1.2 POTÊNCIA | No mínimo 800W) vira uma exigência do objeto.
    A linha de QUANTIDADE e os títulos de grupo (2 CONFIGURAÇÃO BÁSICA, 2.1 ESPECIFICAÇÕES) não viram exigência:
    o título de grupo vira a seção. Linha sem código continua o valor da anterior (lista de conectores, proteções).
    Quem decide a qual item do edital o anexo pertence é o backend (pela tabela de itens)."""
    linhas = linhas or _linhas(pdf_bytes)
    titulos_por_pagina = {}
    for l in linhas:
        m = TITULO_ANEXO.match(l["texto"].strip())
        if m:
            titulos_por_pagina.setdefault(l["pagina"], []).append({"romano": m.group(1).upper(), "titulo": l["texto"].strip(), "nome": m.group(2).strip()})
    anexos, atual = [], None
    for pi, tabelas_pagina in enumerate(_tabelas_por_pagina(pdf_bytes), start=1):
        novos = titulos_por_pagina.get(pi, [])
        tabelas = [tb for tb in tabelas_pagina if any(CODIGO_LINHA.fullmatch((r[0] or "").strip()) for r in tb if r)]
        for k, tb in enumerate(tabelas):
            if k < len(novos):  # cada título de anexo da página abre a tabela seguinte
                atual = {**novos[k], "pagina": pi, "objeto": None, "quantidade": None, "linhas": []}
                anexos.append(atual)
                secao = None
            elif atual is None:
                continue
            else:
                secao = atual["linhas"][-1]["secao"] if atual["linhas"] else None
            for r in tb:
                r = [(c or "") for c in r] + ["", ""]
                codigo, rotulo, valor = r[0].strip(), re.sub(r"\s+", " ", r[1]).strip(), r[2]
                if not codigo and not rotulo and not valor.strip():
                    continue
                if not codigo:
                    # Linha sem código: continuação do valor da exigência anterior (lista de conectores etc.).
                    if not rotulo and valor.strip() and atual["linhas"]:
                        ult = atual["linhas"][-1]
                        ult["valor"] = _juntar_valor([ult["valor"], *valor.split("\n")])
                        ult["texto"] = f"{ult['rotulo']}: {ult['valor']}"
                    continue
                if not CODIGO_LINHA.fullmatch(codigo):
                    # Cabeçalhos do anexo; a primeira linha solta que não é cabeçalho é o nome do objeto.
                    if normalizar(codigo) not in ("ESPECIFICACAO TECNICA", "CODIGOS", "ITEM") and atual["objeto"] is None and not rotulo:
                        atual["objeto"] = re.sub(r"\s+", " ", codigo)
                    continue
                nivel = codigo.count(".") + 1
                if not rotulo and not valor.strip():
                    continue  # linha numerada vazia na tabela do TR (ex.: "2.1.9" sem nada): não é exigência
                if normalizar(rotulo).startswith("QUANTIDADE"):
                    atual["quantidade"] = _num(valor)
                    continue
                if nivel < 3 and not valor.strip():
                    secao = rotulo  # "CONFIGURAÇÃO BÁSICA (MÍNIMAS)", "ESPECIFICAÇÕES"
                    continue
                texto_valor = _juntar_valor(valor.split("\n"))
                atual["linhas"].append({
                    "codigo": codigo, "secao": secao, "rotulo": rotulo, "valor": texto_valor, "pagina": pi,
                    "texto": f"{rotulo}: {texto_valor}" if texto_valor else rotulo,
                })
    return [a for a in anexos if a["linhas"]]


# ---------------------------------------------------------------- metadados
# Modalidades da Lei 14.133 (art. 28). Vale a que aparece primeiro com número ("PREGÃO ELETRÔNICO Nº 90071/2026",
# "CONCORRÊNCIA ELETRÔNICA SRP Nº 12/2026"): é o título do edital. Menções no corpo do texto vêm depois.
_MODALIDADES = [
    ("dialogo_competitivo", r"DI[ÁA]LOGO\s+COMPETITIVO"),
    ("concorrencia", r"CONCORR[ÊE]NCIA"),
    ("pregao", r"PREG[ÃA]O"),
    ("concurso", r"CONCURSO"),
    ("leilao", r"LEIL[ÃA]O"),
]
_FORMA = r"(?:\s+(ELETR[ÔO]NIC[OA]|PRESENCIAL))?"
_NUMERO = r"[^\n\d]{0,30}?(?:N[º°o.]*\s*)?(\d+/\d{4})(?![\d/])"


def modalidade(markdown):
    achados = []
    for chave, nome in _MODALIDADES:
        m = re.search(r"\b" + nome + _FORMA + _NUMERO, markdown, re.I)
        if m:
            achados.append((m.start(), chave, m.group(1), m.group(2)))
    if not achados:
        return {"modalidade": None, "forma": None, "numero": None}
    _, chave, forma, numero = min(achados)
    forma = None if not forma else ("presencial" if forma.upper().startswith("P") else "eletronica")
    return {"modalidade": chave, "forma": forma, "numero": numero}


def metadados(markdown):
    def acha(p):
        m = re.search(p, markdown, re.S | re.I)
        return re.sub(r"\s+", " ", m.group(1)).strip() if m else None
    mod = modalidade(markdown)
    return {
        "numero": mod["numero"] or acha(r"PREG[ÃA]O\s+ELETR[ÔO]NICO\s*(?:N[º°.]*\s*)?(\d+/\d{4})"),
        "modalidade": mod["modalidade"],
        "forma": mod["forma"],
        "processo": acha(r"N[º°]\s*do\s*Processo:\s*([\d./-]+)") or acha(r"Processo\s+Administrativo\s*n?[º°]?\s*([\d./-]+)"),
        "uasg": acha(r"\((\d{6})\)\s*[–-]") or acha(r"UASG\s*:?\s*(\d{6})"),
        "orgao": acha(r"\(\d{6}\)\s*[–-]\s*([^\n]+)"),
        "criterio_julgamento": acha(r"CRIT[ÉE]RIO DE JULGAMENTO:?\s*\n+\s*([^\n]+)"),
        "valor_total": _brl(acha(r"VALOR TOTAL DA CONTRATA[ÇC][ÃA]O\s*\n+\s*(R\$\s?[\d.,]+)") or ""),
        "validade_minima_proposta_dias": _num(acha(r"validade da proposta n[ãa]o ser[áa] inferior a\s*(\d+)") or ""),
    }


# ---------------------------------------------------------------- esqueleto do TR
PADROES_ITEM = [
    re.compile(r"especifica\w*.*?\bitem\s*0*(\d+)\s*[:\-–]\s*(.+)", re.I),
    re.compile(r"^item\s*0*(\d+)\s*[:\-–]\s*(.+)", re.I),
]
# Títulos de lote/grupo: "Lote 1 – Mobiliário", "GRUPO 02: ...", "Especificações técnicas do Lote 1"
PADROES_LOTE = [
    re.compile(r"especifica\w*.*?\b(?:lote|grupo)\s*0*(\d+)\s*(?:[:\-–]\s*(.*))?$", re.I),
    re.compile(r"^(?:lote|grupo)\s*0*(\d+)\s*(?:[:\-–]\s*(.*))?$", re.I),
]
PADRAO_GERAIS = re.compile(r"requisitos\s+gerais", re.I)
PADRAO_CAPITULO = re.compile(r"^\d+\.\s+[A-ZÇÃÕÉÍÓÚÂÊ ,/-]{5,}$")
# Título de capítulo em negrito com maiúsculas e minúsculas: "4. Requisitos da contratação" (curto, sem ponto final).
PADRAO_CAPITULO_MISTO = re.compile(r"^\d{1,2}\.\s+[A-ZÀ-Ú][^.:;]{3,90}$")


def esqueleto(pdf_bytes, linhas=None):
    """Seções (negrito na margem), requisitos (linha com marcador) e sub-requisitos (marcador recuado).

    Sem marcadores detectáveis, devolve 'sem_marcadores' para o backend usar a extração por IA.
    """
    linhas = linhas or _linhas(pdf_bytes)
    if not any(l["marcador_x"] is not None for l in linhas):
        return {"sem_marcadores": True, "blocos": {}}
    margem_marcador = min(l["marcador_x"] for l in linhas if l["marcador_x"] is not None)
    blocos, atual, secao, lote_atual = {}, None, None, None
    for l in linhas:
        t = l["texto"]
        sem_marcador_negrito = l["negrito"] and l["marcador_x"] is None
        achou_lote = next((p.search(t) for p in PADROES_LOTE if p.search(t)), None) if sem_marcador_negrito else None
        if achou_lote:
            # Começa um lote: o que vier antes do primeiro item é "comum ao lote".
            lote_atual = str(int(achou_lote.group(1)))
            atual, secao = f"lote_{lote_atual}", None
            blocos[atual] = {"item": None, "lote": lote_atual, "descricao": (achou_lote.group(2) or "").strip() or f"Lote {lote_atual}", "linhas": []}
            continue
        achou_item = next((p.search(t) for p in PADROES_ITEM if p.search(t)), None) if l["negrito"] else None
        if achou_item:
            atual = f"item_{int(achou_item.group(1))}"
            secao = None
            blocos[atual] = {"item": str(int(achou_item.group(1))), "lote": lote_atual, "descricao": achou_item.group(2).strip(), "linhas": []}
            continue
        if l["negrito"] and PADRAO_GERAIS.search(t) and l["marcador_x"] is None and not lote_atual:
            atual, secao = "geral", t.rstrip(":").strip()
            blocos[atual] = {"item": None, "lote": None, "descricao": t.strip(), "linhas": []}
            continue
        if PADRAO_CAPITULO.match(t):
            atual, lote_atual = None, None
        if not atual:
            continue
        lst = blocos[atual]["linhas"]
        if l["marcador_x"] is None:
            if l["negrito"] and l["x0"] <= margem_marcador:
                secao = t.rstrip(":").strip()
            elif lst:
                lst[-1]["texto"] = re.sub(r"\s+", " ", lst[-1]["texto"] + " " + t)
            continue
        nivel = 1 if l["marcador_x"] <= margem_marcador + 10 else 2
        reg = {"id": f"{atual}-L{len(lst) + 1:03d}", "secao": secao, "nivel": nivel, "texto": t, "pagina": l["pagina"]}
        if nivel == 2:
            pais = [r for r in lst if r["nivel"] == 1]
            if pais:
                reg["pai"] = pais[-1]["id"]
        lst.append(reg)
    for b in blocos.values():
        pais = {r.get("pai") for r in b["linhas"] if r.get("pai")}
        for r in b["linhas"]:
            r["so_agrupa"] = r["id"] in pais
    return {"sem_marcadores": False, "blocos": blocos}


def capitulos(pdf_bytes, linhas=None):
    """Capítulos numerados de texto corrido ('4. REQUISITOS DA CONTRATAÇÃO'), com o texto de cada um.

    Títulos repetidos (ex.: o sumário do edital) são unidos, ficando o trecho com mais texto.
    """
    linhas = linhas or _linhas(pdf_bytes)
    caps, atual = [], None
    for l in linhas:
        if PADRAO_CAPITULO.match(l["texto"]) or (l["negrito"] and PADRAO_CAPITULO_MISTO.match(l["texto"].strip())):
            atual = {"titulo": l["texto"], "pagina": l["pagina"], "texto": ""}
            caps.append(atual)
        elif atual:
            atual["texto"] += l["texto"] + "\n"
    unicos = {}
    for c in caps:  # "9. Estimativas..." e "9. ESTIMATIVAS..." são o mesmo capítulo
        chave = normalizar(c["titulo"])
        if chave not in unicos or len(c["texto"]) > len(unicos[chave]["texto"]):
            unicos[chave] = c
    return [c for c in unicos.values() if c["texto"].strip()]


# ---------------------------------------------------------------- LGPD
PADROES_LGPD = {
    "CPF": r"(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)",
    "RG": r"(?<![\d/])\d{2}\.\d{3}\.\d{3}-[\dXx](?![\d/])",
    "TELEFONE": r"\(\d{2}\)\s?9?\d{4}-?\d{4}",
    "EMAIL": r"[\w.+-]+@[\w-]+\.[\w.]+",
    "DADOS_BANCARIOS": r"(?i)(?:ag[eê]ncia|ag\.)\s*:?\s*[\d-]+|\b(?:CC|C/C|[Cc]onta\s*n?[ºª°]?)\s*:?\s*[\d.-]+",
}


def mascarar(texto):
    """Mascara dados pessoais e bancários; o CNPJ (dado da empresa) é mantido."""
    contagem = {}
    for nome, padrao in PADROES_LGPD.items():
        contagem[nome] = len(re.findall(padrao, texto))
        texto = re.sub(padrao, f"[{nome}]", texto)
    return texto, contagem


# ---------------------------------------------------------------- evidência (página com o trecho destacado)
def _padrao_trecho(palavras):
    """Regex que acha as palavras em sequência mesmo com quebra de linha ou espaços diferentes no PDF."""
    return r"\s+".join(re.escape(p) for p in palavras)


def pagina_destacada(pdf_bytes, numero, trecho="", resolucao=170):
    """PNG da página `numero` (1 = primeira) com o trecho pintado de amarelo.
    170 DPI: nítido com zoom de até 200% na tela. `destaque` = área do trecho em frações da página
    (x0, topo, x1, base), para a tela centralizar o zoom nele.
    Procura o trecho inteiro; se o PDF quebrou diferente, tenta pedaços cada vez menores (começo, meio)."""
    trecho = re.sub(r"\(cid:\d+\)", " ", str(trecho or ""))
    palavras = [p for p in re.split(r"\s+", trecho.strip()) if p][:40]
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        total = len(pdf.pages)
        numero = max(1, min(int(numero or 1), total))
        pagina = pdf.pages[numero - 1]
        achados = []
        if palavras:
            tentativas = [palavras, palavras[:12], palavras[:8], palavras[len(palavras) // 2:][:8], palavras[:5]]
            for pedaco in tentativas:
                if len(pedaco) < 2 and len(palavras) > 1:
                    continue
                try:
                    achados = pagina.search(_padrao_trecho(pedaco), regex=True, case=False)
                except Exception:
                    achados = []
                if achados:
                    break
        imagem = pagina.to_image(resolution=resolucao)
        destaque = None
        if achados:
            caixas = []
            for a in achados[:3]:
                # Um achado pode ocupar várias linhas: pinta cada pedaço (chars) para não cobrir colunas vizinhas.
                linhas = {}
                for c in a.get("chars") or []:
                    chave = round(c["top"])
                    x0, x1, t, b = linhas.get(chave, (c["x0"], c["x1"], c["top"], c["bottom"]))
                    linhas[chave] = (min(x0, c["x0"]), max(x1, c["x1"]), min(t, c["top"]), max(b, c["bottom"]))
                caixas += [(x0 - 2, t - 2, x1 + 2, b + 2) for x0, x1, t, b in linhas.values()] or [(a["x0"], a["top"], a["x1"], a["bottom"])]
            imagem.draw_rects(caixas, stroke=(214, 158, 0), fill=(255, 221, 0, 80), stroke_width=1)
            largura, altura = float(pagina.width) or 1.0, float(pagina.height) or 1.0
            destaque = [
                round(max(0.0, min(c[0] for c in caixas) / largura), 4), round(max(0.0, min(c[1] for c in caixas) / altura), 4),
                round(min(1.0, max(c[2] for c in caixas) / largura), 4), round(min(1.0, max(c[3] for c in caixas) / altura), 4),
            ]
        saida = io.BytesIO()
        imagem.save(saida, format="PNG")
        return {"png": saida.getvalue(), "encontrado": bool(achados), "pagina": numero, "total": total, "destaque": destaque}
