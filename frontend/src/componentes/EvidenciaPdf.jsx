// "Ver no PDF": a página do edital/TR e a da proposta lado a lado, com o trecho pintado de amarelo.
// A imagem da página é desenhada no servidor (pdf-worker); aqui mostra em tela cheia, troca de página e dá zoom.
// Zoom: botões, Ctrl + rolagem do mouse, duplo clique, teclas + e - (com a página selecionada). Arrastar move a página.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { abrirPdf, paginaEvidencia } from '../api.js';
import { Botao, Icone, SeloStatus } from './Comuns.jsx';

// Zoom em % da largura da área da página (100% = página na largura da área).
export const NIVEIS_ZOOM = [50, 67, 80, 100, 125, 150, 175, 200, 250, 300, 400];
export const proximoZoom = (atual, direcao) => (direcao > 0
  ? NIVEIS_ZOOM.find((n) => n > atual + 0.5) ?? NIVEIS_ZOOM.at(-1)
  : [...NIVEIS_ZOOM].reverse().find((n) => n < atual - 0.5) ?? NIVEIS_ZOOM[0]);
const limitar = (z) => Math.min(NIVEIS_ZOOM.at(-1), Math.max(NIVEIS_ZOOM[0], Math.round(z)));

function LadoPdf({ titulo, documentoId, paginaInicial, trecho, vazio, ampliado = false, aoAmpliar = null }) {
  const inicial = Number(paginaInicial) || 1;
  const [pagina, setPagina] = useState(inicial);
  const [estado, setEstado] = useState({ carregando: Boolean(documentoId), url: null, encontrado: false, total: null, destaque: null, erro: '' });
  const [zoom, setZoom] = useState(100);
  const urlAtual = useRef(null);
  const area = useRef(null);
  const imagem = useRef(null);
  const ancora = useRef(null); // ponto (em frações da página) que deve ficar parado na tela depois do zoom
  const arrasto = useRef(null);
  const [arrastando, setArrastando] = useState(false);

  useEffect(() => {
    if (!documentoId) return undefined;
    let vivo = true;
    setEstado((e) => ({ ...e, carregando: true, erro: '' }));
    // O destaque só faz sentido na página onde o trecho foi achado; nas outras, mostra a página limpa.
    paginaEvidencia(documentoId, pagina, pagina === inicial ? trecho : '')
      .then((r) => {
        if (!vivo) { URL.revokeObjectURL(r.url); return; }
        if (urlAtual.current) URL.revokeObjectURL(urlAtual.current);
        urlAtual.current = r.url;
        setEstado({ carregando: false, url: r.url, encontrado: r.encontrado, total: r.total, destaque: r.destaque, erro: '' });
        if (r.pagina !== pagina) setPagina(r.pagina);
      })
      .catch((e) => vivo && setEstado((s) => ({ ...s, carregando: false, erro: e.message })));
    return () => { vivo = false; };
  }, [documentoId, pagina, trecho, inicial]);
  useEffect(() => () => { if (urlAtual.current) URL.revokeObjectURL(urlAtual.current); }, []);

  const destaqueAqui = pagina === inicial && estado.destaque;
  // Centro do trecho amarelo, ou o centro do que está na tela agora.
  const pontoPadrao = useCallback(() => {
    const el = area.current;
    if (destaqueAqui) {
      const [x0, t, x1, b] = estado.destaque;
      return { fx: (x0 + x1) / 2, fy: (t + b) / 2, px: el.clientWidth / 2, py: el.clientHeight / 2 };
    }
    return { fx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, fy: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight, px: el.clientWidth / 2, py: el.clientHeight / 2 };
  }, [destaqueAqui, estado.destaque]);

  // Rola para que o ponto guardado (frações da página) fique na posição (px, py) da área.
  const aplicarAncora = () => {
    const el = area.current;
    const a = ancora.current;
    const img = imagem.current;
    ancora.current = null;
    if (!el || !a || !img) return;
    el.scrollLeft = img.offsetLeft + a.fx * img.offsetWidth - a.px;
    el.scrollTop = img.offsetTop + a.fy * img.offsetHeight - a.py;
  };

  const mudarZoom = useCallback((novo, ponto = null) => {
    if (!area.current) return;
    ancora.current = ponto || pontoPadrao();
    const alvo = limitar(novo);
    if (alvo === zoom) aplicarAncora(); // mesmo nível: só reposiciona (ex.: "Ir ao trecho")
    else setZoom(alvo);
  }, [pontoPadrao, zoom]);

  // Depois do zoom, rola para que o ponto escolhido continue no mesmo lugar da tela.
  useLayoutEffect(aplicarAncora, [zoom]);

  // Ponto do mouse em frações da página.
  const pontoDoMouse = (e) => {
    const el = area.current;
    const img = imagem.current;
    const caixa = el.getBoundingClientRect();
    const px = e.clientX - caixa.left;
    const py = e.clientY - caixa.top;
    return { fx: (el.scrollLeft + px - img.offsetLeft) / img.offsetWidth, fy: (el.scrollTop + py - img.offsetTop) / img.offsetHeight, px, py };
  };

  // Ctrl + rolagem = zoom no ponto do mouse (o listener precisa ser "não passivo" para impedir o zoom do navegador).
  useEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    const aoRolar = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (!imagem.current) return;
      mudarZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), pontoDoMouse(e));
    };
    el.addEventListener('wheel', aoRolar, { passive: false });
    return () => el.removeEventListener('wheel', aoRolar);
  }, [zoom, mudarZoom, estado.url]);

  // Página inteira: o zoom que faz a altura da página caber na área.
  const ajustarPagina = () => {
    const el = area.current;
    const img = imagem.current;
    if (!el || !img?.naturalWidth) return;
    const estilo = getComputedStyle(el);
    const largura = el.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
    const altura = el.clientHeight - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom);
    mudarZoom(Math.min(100, ((altura * img.naturalWidth) / img.naturalHeight / largura) * 100), { fx: 0.5, fy: 0, px: el.clientWidth / 2, py: 0 });
  };

  // Ao abrir a página do trecho, já rola até ele.
  const aoCarregarImagem = () => {
    if (!destaqueAqui || !area.current || !imagem.current) return;
    ancora.current = pontoPadrao();
    aplicarAncora();
  };

  const teclado = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); mudarZoom(proximoZoom(zoom, 1)); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); mudarZoom(proximoZoom(zoom, -1)); }
    else if (e.key === '0') { e.preventDefault(); mudarZoom(100); }
    else if (e.key === 'PageDown' && estado.total && pagina < estado.total) { e.preventDefault(); setPagina(pagina + 1); }
    else if (e.key === 'PageUp' && pagina > 1) { e.preventDefault(); setPagina(pagina - 1); }
  };

  // Arrastar com o mouse move a página ampliada.
  const inicioArrasto = (e) => {
    const el = area.current;
    if (e.button !== 0 || !el || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)) return;
    arrasto.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    setArrastando(true);
    el.setPointerCapture?.(e.pointerId);
  };
  const moverArrasto = (e) => {
    const a = arrasto.current;
    if (!a) return;
    area.current.scrollLeft = a.l - (e.clientX - a.x);
    area.current.scrollTop = a.t - (e.clientY - a.y);
  };
  const fimArrasto = () => { arrasto.current = null; setArrastando(false); };

  return (
    <section className={`evidencia-lado${documentoId ? '' : ' evidencia-lado-vazio'}`}>
      <header>
        <div className="evidencia-lado-titulo">
          <strong>{titulo}</strong>
          {aoAmpliar && documentoId && (
            <button type="button" className="link" onClick={aoAmpliar} title={ampliado ? 'Voltar a mostrar os dois documentos' : 'Usar a largura toda para este documento'}>
              {ampliado ? 'Mostrar lado a lado' : 'Ampliar este lado'}
            </button>
          )}
        </div>
        {trecho && <p className="trecho evidencia-trecho">“{trecho}”</p>}
      </header>
      {!documentoId ? <p className="ajuda evidencia-vazio">{vazio}</p> : (
        <>
          <div className="evidencia-navegacao">
            <button type="button" className="botao botao-secundario botao-pequeno" disabled={pagina <= 1 || estado.carregando} onClick={() => setPagina(pagina - 1)} aria-label="Página anterior">‹</button>
            <span>Página {pagina}{estado.total ? ` de ${estado.total}` : ''}</span>
            <button type="button" className="botao botao-secundario botao-pequeno" disabled={(estado.total && pagina >= estado.total) || estado.carregando} onClick={() => setPagina(pagina + 1)} aria-label="Próxima página">›</button>
            <span className="evidencia-zoom" role="group" aria-label="Zoom">
              <button type="button" className="botao botao-secundario botao-pequeno" onClick={() => mudarZoom(proximoZoom(zoom, -1))} disabled={zoom <= NIVEIS_ZOOM[0]} aria-label="Diminuir zoom">−</button>
              <select value={NIVEIS_ZOOM.includes(zoom) ? zoom : ''} onChange={(e) => mudarZoom(Number(e.target.value))} aria-label="Nível de zoom">
                {!NIVEIS_ZOOM.includes(zoom) && <option value="">{zoom}%</option>}
                {NIVEIS_ZOOM.map((n) => <option key={n} value={n}>{n}%</option>)}
              </select>
              <button type="button" className="botao botao-secundario botao-pequeno" onClick={() => mudarZoom(proximoZoom(zoom, 1))} disabled={zoom >= NIVEIS_ZOOM.at(-1)} aria-label="Aumentar zoom">+</button>
              <button type="button" className="link" onClick={() => mudarZoom(100)} title="Página na largura da área (tecla 0)">Largura</button>
              <button type="button" className="link" onClick={ajustarPagina} title="Página inteira visível">Página inteira</button>
              {destaqueAqui && <button type="button" className="link" onClick={() => mudarZoom(Math.max(zoom, 175))} title="Aproxima e centraliza no trecho amarelo">Ir ao trecho</button>}
            </span>
            <button type="button" className="link" onClick={() => abrirPdf(documentoId, pagina).catch(() => {})}>Abrir PDF completo</button>
          </div>
          {estado.erro && <p className="texto-erro">{estado.erro}</p>}
          {!estado.erro && trecho && !estado.carregando && pagina === inicial && !estado.encontrado && (
            <p className="ajuda">O trecho não foi localizado automaticamente nesta página (o PDF pode ter o texto em outra ordem ou como imagem). Confira a página inteira.</p>
          )}
          <div ref={area} tabIndex={0} onKeyDown={teclado} aria-label={`${titulo}: página ${pagina}. Use + e - para zoom e arraste para mover.`}
            className={`evidencia-pagina${estado.carregando ? ' carregando' : ''}${arrastando ? ' arrastando' : ''}${zoom < 100 ? ' menor' : ''}`}
            onPointerDown={inicioArrasto} onPointerMove={moverArrasto} onPointerUp={fimArrasto} onPointerCancel={fimArrasto}
            onDoubleClick={(e) => { if (imagem.current) mudarZoom(zoom >= 175 ? 100 : 200, pontoDoMouse(e)); }}>
            {estado.url
              ? <img ref={imagem} src={estado.url} alt={`${titulo}, página ${pagina}`} style={{ width: `${zoom}%` }} draggable={false} onLoad={aoCarregarImagem} />
              : <p className="ajuda">Carregando a página…</p>}
          </div>
          <p className="ajuda evidencia-dica">Zoom: <kbd>Ctrl</kbd> + rolagem do mouse, duplo clique ou <kbd>+</kbd> <kbd>−</kbd>. Arraste para mover a página ampliada.</p>
        </>
      )}
    </section>
  );
}

export function EvidenciaPdf({ linha, aoFechar }) {
  const caixa = useRef(null);
  const [ampliado, setAmpliado] = useState(null); // 'exigido' | 'ofertado' | null
  useEffect(() => { caixa.current?.focus(); }, []);
  const origem = linha.fonte?.sigla || 'Edital/TR';
  const temExigido = Boolean(linha.documento_edital_id);
  const temOfertado = Boolean(!linha.ofertado_campos && linha.documento_proposta_id);
  // Um lado sem PDF fica estreito, para a página do outro usar a tela.
  const layout = ampliado ? `so-${ampliado}` : temExigido && !temOfertado ? 'mais-exigido' : !temExigido && temOfertado ? 'mais-ofertado' : '';
  const alternar = (lado) => () => setAmpliado((a) => (a === lado ? null : lado));
  return (
    <div className="modal-fundo modal-fundo-cheio" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="modal-caixa modal-evidencia modal-tela-cheia" role="dialog" aria-modal="true" aria-labelledby="evidencia-titulo" tabIndex={-1} ref={caixa}
        onKeyDown={(e) => { if (e.key === 'Escape') aoFechar(); }}>
        <div className="evidencia-topo">
          <div>
            <p className="rotulo">EVIDÊNCIA NO PDF · {linha.requisito_codigo}</p>
            <h2 id="evidencia-titulo"><SeloStatus status={linha.status} /> <span className="evidencia-atributo">{linha.atributo ? linha.atributo.replace(/_/g, ' ') : 'Requisito'}</span></h2>
          </div>
          <Botao variante="secundario" icone="x" onClick={aoFechar}>Fechar</Botao>
        </div>
        <div className={`evidencia-colunas ${layout}`}>
          {ampliado !== 'ofertado' && (
            <LadoPdf titulo={`Exigido · ${origem}${linha.pagina_edital ? ` p. ${linha.pagina_edital}` : ''}`} documentoId={linha.documento_edital_id}
              paginaInicial={linha.pagina_edital} trecho={linha.exigido} vazio="Não há página do edital registrada para este requisito."
              ampliado={ampliado === 'exigido'} aoAmpliar={temExigido && temOfertado ? alternar('exigido') : null} />
          )}
          {ampliado !== 'exigido' && (
            <LadoPdf titulo={`Ofertado · ${linha.arquivo_proposta || 'proposta'}${linha.pagina_proposta ? ` p. ${linha.pagina_proposta}` : ''}`}
              documentoId={temOfertado ? linha.documento_proposta_id : null} paginaInicial={linha.pagina_proposta} trecho={linha.ofertado_campos ? '' : linha.ofertado}
              vazio={linha.ofertado_campos ? `Valor vindo dos dados extraídos da proposta: ${linha.ofertado}` : 'A proposta não trouxe trecho para este requisito.'}
              ampliado={ampliado === 'ofertado'} aoAmpliar={temExigido && temOfertado ? alternar('ofertado') : null} />
          )}
        </div>
        {linha.justificativa && <p className="evidencia-justificativa"><Icone nome="info" tamanho={16} /> {linha.justificativa}</p>}
      </div>
    </div>
  );
}
