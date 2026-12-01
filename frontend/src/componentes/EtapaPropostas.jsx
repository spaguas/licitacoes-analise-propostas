import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { AreaEnvio, Aviso, Botao, CabecalhoEtapa, Icone, formatarCnpj, moeda } from './Comuns.jsx';
import { nomeGrupo } from '../grupos.js';
import { EditarProposta } from './EditarProposta.jsx';

// Checklist dos itens que a empresa disputa. Item sozinho é marcado sozinho; grupo (itens que precisam ser
// ofertados juntos) é uma opção só e marca todos os itens dele. Nada marcado = todos os itens encontrados na proposta.
export function SeletorItens({ itens, marcados, aoMudar }) {
  const opcoes = useMemo(() => {
    const porGrupo = new Map();
    for (const i of itens) {
      const chave = i.lote ? `g:${i.lote}` : `i:${i.numero}`;
      if (!porGrupo.has(chave)) porGrupo.set(chave, []);
      porGrupo.get(chave).push(i);
    }
    return [...porGrupo.entries()].map(([chave, lista]) => {
      const ehGrupo = lista.length > 1;
      return {
        chave, numeros: lista.map((i) => i.numero), ehGrupo,
        titulo: ehGrupo ? `${nomeGrupo(lista[0].lote)} · itens ${lista.map((i) => i.numero).join(' e ')}` : `Item ${lista[0].numero}`,
        descricao: lista.map((i) => i.descricao).filter(Boolean).join(' + '),
        primeiro: Math.min(...lista.map((i) => Number(i.numero) || 0)),
      };
    }).sort((a, b) => a.primeiro - b.primeiro);
  }, [itens]);
  const marcada = (o) => o.numeros.every((n) => marcados.includes(n));
  const alternar = (o) => aoMudar(marcada(o) ? marcados.filter((n) => !o.numeros.includes(n)) : [...new Set([...marcados, ...o.numeros])]);
  const resumo = !marcados.length ? 'Todos os encontrados na proposta'
    : `${opcoes.filter(marcada).map((o) => (o.ehGrupo ? nomeGrupo(itens.find((i) => i.numero === o.numeros[0]).lote) : `Item ${o.numeros[0]}`)).join(', ')}`;
  if (!itens.length) return null;
  return (
    <details className="seletor-itens">
      <summary>
        <span className="seletor-itens-rotulo">Itens disputados</span>
        <span className="seletor-itens-resumo">{resumo}</span>
      </summary>
      <div className="seletor-itens-painel">
        <p className="ajuda">Marque os itens que esta empresa disputa. Grupo entra inteiro: quem disputa um grupo precisa ofertar todos os itens dele. Sem marcar nada, valem os itens encontrados na proposta.</p>
        <div className="seletor-itens-acoes">
          <button type="button" className="link" onClick={() => aoMudar(itens.map((i) => i.numero))}>Marcar todos</button>
          <button type="button" className="link" onClick={() => aoMudar([])}>Limpar</button>
        </div>
        <ul>
          {opcoes.map((o) => (
            <li key={o.chave} className={o.ehGrupo ? 'grupo' : ''}>
              <label>
                <input type="checkbox" checked={marcada(o)} onChange={() => alternar(o)} />
                <span><strong>{o.titulo}</strong>{o.descricao && <small>{o.descricao}</small>}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

// Pergunta, em janela, o papel de cada PDF antes de enviar:
//  - empresa nova com vários PDFs: qual é a proposta comercial (os outros entram como complemento);
//  - empresa que já enviou: os PDFs complementam os anteriores ou (um só PDF) substituem um deles.
function DialogoDocumentos({ empresa, arquivos, jaEnviados, aoConfirmar, aoCancelar }) {
  const empresaNova = jaEnviados.length === 0;
  const [escolha, setEscolha] = useState(empresaNova ? 0 : 'complementar');
  const nomes = arquivos.map((a) => a.name);
  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) aoCancelar(); }}>
      <div className="modal-caixa dialogo-documentos" role="dialog" aria-modal="true" aria-labelledby="dialogo-documentos-titulo">
        <p className="rotulo">ENVIO DE DOCUMENTOS · {empresa}</p>
        {empresaNova ? (
          <>
            <h2 id="dialogo-documentos-titulo">Qual destes PDFs é a proposta comercial?</h2>
            <p>Escolha o documento com os preços. Os outros entram como complemento (prospecto, catálogo, ficha técnica) e são analisados junto com ele.</p>
            <div className="destino-documento">
              {nomes.map((nome, i) => (
                <label key={nome + i}>
                  <input type="radio" name="principal" checked={escolha === i} onChange={() => setEscolha(i)} />
                  <span><strong>{nome}</strong></span>
                </label>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 id="dialogo-documentos-titulo">Esta empresa já enviou documento nesta licitação</h2>
            <p>Já enviado{jaEnviados.length > 1 ? 's' : ''}: <strong>{jaEnviados.map((p) => p.documento_nome || 'documento sem nome').join(', ')}</strong>.
              <br />{nomes.length > 1 ? `Os ${nomes.length} PDFs selecionados` : <>O PDF <strong>{nomes[0]}</strong></>}:</p>
            <div className="destino-documento">
              <label>
                <input type="radio" name="destino" checked={escolha === 'complementar'} onChange={() => setEscolha('complementar')} />
                <span><strong>{nomes.length > 1 ? 'Complementam' : 'Complementa'}</strong> os documentos já enviados <small>(prospecto, catálogo, ficha técnica, outra parte da proposta)</small></span>
              </label>
              {nomes.length === 1 && jaEnviados.map((p) => (
                <label key={p.id}>
                  <input type="radio" name="destino" checked={escolha === p.id} onChange={() => setEscolha(p.id)} />
                  <span><strong>Substitui</strong> {p.documento_nome || 'documento sem nome'} <small>(o anterior sai da análise)</small></span>
                </label>
              ))}
            </div>
            {nomes.length > 1 && <p className="ajuda">Para substituir um documento, envie o PDF novo sozinho.</p>}
          </>
        )}
        <div className="modal-acoes">
          <Botao variante="secundario" onClick={aoCancelar}>Cancelar</Botao>
          <Botao icone="envio" onClick={() => aoConfirmar(escolha)}>Enviar {nomes.length > 1 ? `${nomes.length} PDFs` : 'PDF'}</Botao>
        </div>
      </div>
    </div>
  );
}

export function EtapaPropostas({ dados, executar }) {
  const { pregao, propostas, itens = [] } = dados;
  const [disputados, setDisputados] = useState([]); // números de item marcados no checklist
  const [cnpj, setCnpj] = useState('');
  const [razao, setRazao] = useState('');
  const [erro, setErro] = useState('');
  const [aberta, setAberta] = useState(null);
  const [specs, setSpecs] = useState([]);
  const [pendentes, setPendentes] = useState(null); // PDFs esperando a resposta da janela
  const [editando, setEditando] = useState(null); // documentos da empresa em edição

  // Documentos que esta empresa (pelo CNPJ digitado) já enviou neste pregão.
  const cnpjLimpo = cnpj.replace(/\W/g, '').toUpperCase();
  const jaEnviados = cnpjLimpo.length === 14 ? propostas.filter((p) => p.fornecedor?.cnpj === cnpjLimpo) : [];
  const nomeEmpresa = razao.trim() || jaEnviados[0]?.fornecedor?.razao_social || formatarCnpj(cnpjLimpo);
  // Empresa que já enviou: o checklist abre com os itens que ela já tinha marcado.
  const principalDaEmpresa = jaEnviados.find((p) => !p.principal_id) || jaEnviados[0];
  const marcadosSalvos = JSON.stringify(principalDaEmpresa?.itens_disputados || []);
  // Só muda quando a empresa reconhecida muda (digitar um CNPJ novo não apaga o que já foi marcado).
  useEffect(() => { setDisputados(JSON.parse(marcadosSalvos)); }, [principalDaEmpresa?.id, marcadosSalvos]);

  const selecionar = (arquivos) => {
    if (cnpjLimpo.length !== 14) { setErro('Informe o CNPJ da empresa antes de selecionar o PDF.'); return; }
    setErro('');
    // Empresa nova com um PDF só: não há o que perguntar.
    if (!jaEnviados.length && arquivos.length === 1) { mandar(arquivos, 0); return; }
    setPendentes(arquivos);
  };

  // escolha: índice da proposta comercial (empresa nova), 'complementar' ou o id do documento substituído.
  const mandar = (arquivos, escolha) => {
    setPendentes(null);
    let fila;
    if (!jaEnviados.length) {
      const principal = arquivos[escolha] || arquivos[0];
      fila = [{ arquivo: principal, modo: null }, ...arquivos.filter((a) => a !== principal).map((arquivo) => ({ arquivo, modo: 'complementar' }))];
    } else if (escolha === 'complementar') {
      fila = arquivos.map((arquivo) => ({ arquivo, modo: 'complementar' }));
    } else {
      fila = [{ arquivo: arquivos[0], modo: 'substituir', substitui_id: escolha }];
    }
    const aviso = fila.length > 1 ? `${fila.length} PDFs enviados. A leitura começou; quando terminar, rode a análise de novo.`
      : fila[0].modo === 'substituir' ? 'Documento substituído. A leitura começou; quando terminar, rode a análise de novo.'
        : fila[0].modo === 'complementar' ? 'Documento complementar enviado. A leitura começou; quando terminar, rode a análise de novo.'
          : 'Proposta enviada. A leitura começou.';
    executar(async () => {
      // Um de cada vez: o primeiro cria a proposta principal e os seguintes entram como complemento dela.
      for (const item of fila) await api.enviarProposta(pregao.id, { cnpj, razao_social: razao, itens_disputados: disputados, ...item });
      setCnpj(''); setRazao(''); setDisputados([]);
    }, aviso);
  };
  const abrir = async (p) => {
    if (aberta === p.id) { setAberta(null); return; }
    setAberta(p.id); setSpecs(await api.especificacoes(p.id));
  };

  return (
    <section className="etapa">
      <CabecalhoEtapa numero={3} rotulo="PROPOSTAS" titulo="Propostas dos fornecedores" />
      <div className="cartao">
        <div className="formulario-linha">
          <label>CNPJ<input value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder="00.000.000/0000-00" /></label>
          <label className="cresce">Razão social<input value={razao} onChange={(e) => setRazao(e.target.value)} placeholder={jaEnviados[0]?.fornecedor?.razao_social || 'Nome da empresa'} /></label>
          <SeletorItens itens={itens} marcados={disputados} aoMudar={setDisputados} />
        </div>
        {jaEnviados.length > 0 && (
          <p className="ajuda">Esta empresa já enviou {jaEnviados.length === 1 ? 'um documento' : `${jaEnviados.length} documentos`} nesta licitação. Ao selecionar o PDF, o sistema pergunta se ele complementa ou substitui.</p>
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <AreaEnvio titulo="Proposta e catálogos (PDF)" multiplo
          descricao="Pode selecionar vários PDFs da mesma empresa de uma vez. Dados pessoais são mascarados antes de qualquer envio à nuvem; a IA gratuita nunca recebe propostas."
          aoSelecionar={selecionar} />
        {pendentes && (
          <DialogoDocumentos empresa={nomeEmpresa} arquivos={pendentes} jaEnviados={jaEnviados}
            aoConfirmar={(escolha) => mandar(pendentes, escolha)} aoCancelar={() => setPendentes(null)} />
        )}
      </div>

      {propostas.length > 0 && (
        <div className="cartao">
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Fornecedor</th><th>CNPJ</th><th>Documento</th><th>Itens</th><th>Garantia</th><th>Entrega</th><th>Validade</th><th>Situação</th><th /></tr></thead>
              <tbody>
                {propostas.map((p) => (
                  <tr key={p.id}>
                    <td>{p.fornecedor?.razao_social || '—'}</td>
                    <td>{formatarCnpj(p.fornecedor?.cnpj)}</td>
                    <td>
                      {p.documento_nome || '—'}
                      {p.complementa && <><br /><small className="ajuda">complementa {p.complementa}</small></>}
                    </td>
                    <td>
                      {p.itens.map((i) => `Item ${i.item_numero} (${moeda(i.valor_unitario)})`).join(' · ') || '—'}
                      {p.itens_disputados?.length > 0 && <><br /><small className="ajuda">Disputa: item(ns) {p.itens_disputados.join(', ')}</small></>}
                      {(p.lotes || []).map((l) => (l.faltam.length
                        ? <span key={l.lote} className="lote-proposta incompleto"><Icone nome="alerta" tamanho={14} /> {nomeGrupo(l.lote)} incompleto: falta(m) o(s) item(ns) {l.faltam.join(', ')}</span>
                        : <span key={l.lote} className="lote-proposta completo"><Icone nome="check" tamanho={14} /> {nomeGrupo(l.lote)} completo ({l.itens_do_lote.length} itens)</span>))}
                    </td>
                    <td>{p.garantia_meses ? `${p.garantia_meses} meses` : '—'}</td>
                    <td>{p.prazo_entrega_dias ? `${p.prazo_entrega_dias} dias` : '—'}</td>
                    <td>{p.validade_dias ? `${p.validade_dias} dias` : '—'}</td>
                    <td><span className={`situacao situacao-${p.status}`}>{p.status === 'extraida' ? 'Extraída' : p.status === 'cancelada' ? 'Leitura cancelada' : 'Na fila'}</span></td>
                    <td className="acoes-documento">
                      <button type="button" className="link" onClick={() => abrir(p)}>{aberta === p.id ? 'Fechar' : 'Ver extração'}</button>
                      <button type="button" className="link" onClick={() => setEditando(propostas.filter((x) => x.fornecedor_id === p.fornecedor_id))}>Editar</button>
                      <button type="button" className="link link-perigo" onClick={() => {
                        const outros = propostas.filter((x) => x.fornecedor_id === p.fornecedor_id).length - 1;
                        if (window.confirm(`Excluir o documento "${p.documento_nome || 'sem nome'}" de ${p.fornecedor?.razao_social || formatarCnpj(p.fornecedor?.cnpj)}?${outros ? '\n\nOs outros documentos da empresa continuam, mas os resultados dela são apagados até a próxima análise.' : '\n\nEra o único documento da empresa: ela sai da licitação, com os resultados.'}`)) {
                          if (aberta === p.id) setAberta(null);
                          executar(() => api.excluirProposta(p.id), 'Documento excluído.');
                        }
                      }}>Excluir</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {propostas.some((p) => p.referencias_externas?.length) && (
            <Aviso tipo="info">
              Referências externas encontradas (não são o preço ofertado):{' '}
              {propostas.flatMap((p) => p.referencias_externas || []).map((r) => r.descricao || r.trecho).join(' · ')}
            </Aviso>
          )}
        </div>
      )}

      {editando && <EditarProposta documentos={editando} itensPregao={itens} executar={executar} aoFechar={() => setEditando(null)} />}

      {aberta && specs.map((ip) => (
        <div className="cartao" key={ip.id}>
          <h3>Item {ip.item_numero} · {ip.marca || 'marca não informada'} · {ip.modelo || 'modelo não informado'}</h3>
          <p className="ajuda">Fabricante: {ip.fabricante || 'não informado'} · Quantidade: {ip.quantidade ?? '—'} · Valor unitário: {moeda(ip.valor_unitario)}</p>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Seção</th><th>Informação</th><th>Valor</th><th>Trecho da proposta</th><th>Pág.</th><th>Alertas</th></tr></thead>
              <tbody>
                {ip.especificacoes.map((e) => (
                  <tr key={e.id}>
                    <td>{e.secao_declarada}</td><td>{e.atributo_declarado?.replace(/_/g, ' ')}</td>
                    <td>{typeof e.valor === 'boolean' ? (e.valor ? 'Sim' : 'Não') : `${e.valor ?? '—'} ${e.unidade ?? ''}`}</td>
                    <td className="trecho">“{e.origem?.trecho}”</td><td>{e.origem?.pagina ?? '—'}</td>
                    <td><div className="alertas">
                      {e.vago && <span className="selo selo-atencao"><Icone nome="alerta" tamanho={14} />Vago</span>}
                      {e.alternativas && <span className="selo selo-revisar"><Icone nome="revisar" tamanho={14} />Alternativas</span>}
                      {e.contradiz && <span className="selo selo-revisar" title={e.contradiz}><Icone nome="revisar" tamanho={14} />Contradição</span>}
                      {e.negado && <span className="selo selo-erro"><Icone nome="x" tamanho={14} />Negado</span>}
                      {e.identificador_modelo && <span className="selo selo-externo"><Icone nome="lupa" tamanho={14} />Modelo</span>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
