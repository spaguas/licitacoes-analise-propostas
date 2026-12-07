import { useEffect, useMemo, useRef, useState } from 'react';
import { api, tokenAtual } from '../api.js';
import { Aviso, Botao } from '../componentes/Comuns.jsx';

// Menu API (Swagger), só para administrador (fica com Uso das IAs, Usuários e Segurança): a documentação da API dentro do sistema.
// O documento vem de GET /api/openapi.json (gerado na hora pela API, então sempre corresponde à versão no ar).
// O Swagger UI (pacote swagger-ui-dist) só é baixado quando esta página abre, e fica dentro de um Shadow DOM:
// assim o estilo do sistema não deforma o Swagger, e o do Swagger não vaza para o resto da tela.
// Se o Swagger não abrir (pacote ausente ou bloqueado), a página mostra a lista simples das rotas.

const CORES_METODO = { GET: 'get', POST: 'post', PATCH: 'patch', PUT: 'put', DELETE: 'delete' };

async function abrirSwagger(destino, doc) {
  const [mod, css] = await Promise.all([
    import('swagger-ui-dist/swagger-ui-bundle.js'),
    import('swagger-ui-dist/swagger-ui.css?inline'),
  ]);
  const SwaggerUIBundle = mod.default || mod.SwaggerUIBundle || mod;
  if (typeof SwaggerUIBundle !== 'function') throw new Error('Swagger UI não carregou.');

  const raiz = destino.shadowRoot || destino.attachShadow({ mode: 'open' });
  raiz.innerHTML = '';
  const estilo = document.createElement('style');
  // Ajustes: fundo transparente, sem a faixa de "servidores" (é sempre este) e fonte do sistema.
  estilo.textContent = `${css.default}
    :host { display: block; }
    .swagger-ui, .swagger-ui .info .title, .swagger-ui .opblock-tag, .swagger-ui .opblock .opblock-summary-description { font-family: 'Source Sans 3', 'Segoe UI', system-ui, sans-serif; }
    .swagger-ui .wrapper { padding: 0; max-width: none; }
    .swagger-ui .information-container .info { margin: 8px 0 20px; }
    .swagger-ui .scheme-container { display: none; }
    .swagger-ui .info .markdown p, .swagger-ui .renderedMarkdown p { font-size: 15px; line-height: 1.5; }`;
  const alvo = document.createElement('div');
  raiz.append(estilo, alvo);

  // Token usado nas chamadas: o da sessão do sistema, ou o de um POST /api/login feito aqui mesmo.
  let tokenDaPagina = null;
  SwaggerUIBundle({
    domNode: alvo,
    spec: doc,
    deepLinking: false, // o sistema já usa o # do endereço para navegar
    docExpansion: 'none',
    defaultModelsExpandDepth: -1,
    displayRequestDuration: true,
    filter: true,
    validatorUrl: null, // não manda o documento para validator.swagger.io
    tryItOutEnabled: false,
    persistAuthorization: false,
    presets: [SwaggerUIBundle.presets.apis],
    layout: 'BaseLayout',
    requestInterceptor: (req) => {
      const token = tokenDaPagina || tokenAtual();
      if (token && !req.headers.Authorization) req.headers.Authorization = `Bearer ${token}`;
      return req;
    },
    responseInterceptor: (res) => {
      if (res.ok && /\/api\/login$/.test(res.url) && res.body?.token) tokenDaPagina = res.body.token;
      return res;
    },
  });
  // Confere se a página do Swagger apareceu de fato.
  for (let i = 0; i < 60; i += 1) {
    if (alvo.querySelector('.information-container, .info')) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('O Swagger não apareceu na tela.');
}

// Lista simples, sem o Swagger: rotas por assunto, com método, endereço, resumo e acesso.
function ListaSimples({ doc }) {
  const grupos = useMemo(() => {
    const porTag = new Map((doc.tags || []).map((t) => [t.name, { ...t, rotas: [] }]));
    for (const [caminho, ops] of Object.entries(doc.paths || {})) {
      for (const [metodo, op] of Object.entries(ops)) {
        const tag = op.tags?.[0] || 'Outras';
        if (!porTag.has(tag)) porTag.set(tag, { name: tag, rotas: [] });
        porTag.get(tag).rotas.push({ metodo: metodo.toUpperCase(), caminho, op });
      }
    }
    return [...porTag.values()].filter((g) => g.rotas.length);
  }, [doc]);
  return (
    <div className="doc-api-lista">
      {grupos.map((g) => (
        <section key={g.name} className="cartao">
          <h2>{g.name}</h2>
          {g.description && <p className="ajuda">{g.description}</p>}
          {g.rotas.map(({ metodo, caminho, op }) => (
            <details key={`${metodo} ${caminho}`} className="doc-api-rota">
              <summary>
                <span className={`doc-api-metodo doc-api-${CORES_METODO[metodo] || 'get'}`}>{metodo}</span>
                <code>{caminho}</code>
                <span className="doc-api-resumo">{op.summary}</span>
              </summary>
              <div className="doc-api-detalhe">
                {(op.description || '').split('\n\n').map((par, i) => (
                  <p key={i}>{par.replace(/\*\*/g, '').replace(/\*/g, '')}</p>
                ))}
                {op.parameters?.length > 0 && (
                  <p><strong>Parâmetros:</strong> {op.parameters.map((p) => `${p.name} (${p.in === 'path' ? 'no endereço' : 'na consulta'})`).join(', ')}</p>
                )}
                <p><strong>Respostas:</strong> {Object.keys(op.responses || {}).join(', ')}</p>
              </div>
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}

export function DocumentacaoApi() {
  const [doc, setDoc] = useState(null);
  const [erro, setErro] = useState('');
  const [modo, setModo] = useState('swagger'); // swagger | lista
  const [falhaSwagger, setFalhaSwagger] = useState('');
  const caixa = useRef(null);

  useEffect(() => { api.openapi().then(setDoc).catch((e) => setErro(e.message)); }, []);

  useEffect(() => {
    if (!doc || modo !== 'swagger' || !caixa.current) return undefined;
    let ativo = true;
    setFalhaSwagger('');
    abrirSwagger(caixa.current, doc).catch((e) => {
      if (!ativo) return;
      console.error('[swagger]', e);
      setFalhaSwagger(e.message || 'O Swagger não abriu.');
      setModo('lista');
    });
    return () => { ativo = false; };
  }, [doc, modo]);

  const baixarJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `openapi-${doc.info?.version || 'api'}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const total = doc ? Object.values(doc.paths || {}).reduce((n, ops) => n + Object.keys(ops).length, 0) : 0;
  return (
    <div className="doc-api">
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">ADMINISTRAÇÃO</p>
          <h1>Documentação da API</h1>
          <p className="subtitulo">
            Rotas da API no padrão OpenAPI (Swagger){doc ? `: ${total} rotas, versão ${doc.info?.version}` : ''}. Mostra o que cada rota
            recebe e devolve, e permite testar. Para quem mantém o sistema ou vai integrar outro sistema a ele.
          </p>
        </div>
        {doc && (
          <div className="acoes-cabecalho doc-api-acoes">
            <Botao variante="secundario" icone={modo === 'swagger' ? 'lista' : 'codigo'} onClick={() => setModo(modo === 'swagger' ? 'lista' : 'swagger')}>
              {modo === 'swagger' ? 'Ver lista simples' : 'Ver no Swagger'}
            </Botao>
            <Botao variante="secundario" icone="baixar" onClick={baixarJson}>Baixar openapi.json</Botao>
          </div>
        )}
      </div>

      <Aviso tipo="atencao">
        As chamadas feitas nesta página usam a sua sessão e <strong>mexem nos dados de verdade</strong>: excluir aqui é excluir no sistema.
        Executar <code>POST /api/sair</code> encerra a sua sessão.
      </Aviso>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {!doc && !erro && <p className="carregando" role="status">Carregando a documentação…</p>}
      {falhaSwagger && (
        <Aviso tipo="info">
          O Swagger não abriu ({falhaSwagger}). Abaixo está a lista simples das rotas. Para usar o Swagger, reconstrua o frontend
          (<code>docker compose up -d --build frontend</code>).
        </Aviso>
      )}
      {doc && modo === 'swagger' && <div ref={caixa} className="cartao doc-api-swagger" />}
      {doc && modo === 'lista' && <ListaSimples doc={doc} />}
    </div>
  );
}
