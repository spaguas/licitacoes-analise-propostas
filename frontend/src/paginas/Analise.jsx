// Análise da licitação: como as empresas se saíram no conjunto, onde falharam em comum, itens em risco,
// preços e o histórico de cada empresa nas outras licitações do sistema. Cálculo no backend (nucleo/analise.js).
// Gráficos em HTML/CSS: cor de status só onde a cor significa estado (sempre com legenda e rótulo),
// um tom só (petróleo) para magnitude, dica ao passar o mouse e tabela com os números.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone, formatarCnpj, moeda } from '../componentes/Comuns.jsx';
import { condutor, rotuloCurto } from '../modalidades.js';

const num = (v, casas = 1) => (v == null ? '-' : Number(v).toFixed(casas).replace(/\.0$/, '').replace('.', ','));
const pct = (v) => (v == null ? '-' : `${num(v)}%`);
const nomeEmpresa = (e) => e?.razao_social || formatarCnpj(e?.cnpj) || 'Empresa';
const rotuloAtributo = (a) => (a ? a.charAt(0).toUpperCase() + a.slice(1) : '');
const dinheiro = (v) => (v == null ? '-' : moeda(v));

const CLASSE = {
  atende: { texto: 'Atende a tudo', icone: 'check' },
  pendencias: { texto: 'Com pendências', icone: 'alerta' },
  nao_atende: { texto: 'Não atende obrigatório', icone: 'x' },
  aguardando: { texto: 'Sem análise', icone: 'info' },
};
// Partes do resultado (mesma ordem em todos os gráficos e na legenda).
export const PARTES = [
  { chave: 'atende', nome: 'Atende', classe: 'st-atende' },
  { chave: 'pendentes', nome: 'Pendência (verificar, revisar, parcial)', curto: 'Pendência', classe: 'st-pendencia' },
  { chave: 'falta_info', nome: 'Não comprovado (falta informação)', curto: 'Não comprovado', classe: 'st-nc' },
  { chave: 'nao_atende', nome: 'Não atende', classe: 'st-na' },
];
const RISCO = {
  sem_proposta: { texto: 'Sem proposta', icone: 'x', dica: 'Nenhuma empresa ofertou: risco de item deserto.' },
  ninguem_atende: { texto: 'Ninguém atende', icone: 'x', dica: 'Todas as propostas não atendem algum requisito obrigatório: risco de item fracassado.' },
  uma_proposta: { texto: 'Só uma proposta', icone: 'alerta', dica: 'Pouca concorrência: confira o preço com cuidado.' },
};
// Escala de um tom só (petróleo SP Águas), do claro (0%) ao escuro (100%), para o mapa de calor.
const ESCALA = ['#eef6f9', '#cfe6ef', '#a6d1e0', '#79b8cf', '#4a9cba', '#24809f', '#136f8f', '#0d5672'];
const corEscala = (v) => ESCALA[Math.min(ESCALA.length - 1, Math.floor((v / 100) * ESCALA.length))];

// ------------------------------------------------------------------ dica flutuante (hover e foco)
function useDica() {
  const [dica, setDica] = useState(null);
  const props = (texto) => ({
    tabIndex: 0, 'aria-label': texto.replace(/\n/g, '. '),
    onPointerMove: (e) => setDica({ texto, x: e.clientX, y: e.clientY }),
    onPointerLeave: () => setDica(null),
    onFocus: (e) => { const r = e.currentTarget.getBoundingClientRect(); setDica({ texto, x: r.left + r.width / 2, y: r.top }); },
    onBlur: () => setDica(null),
  });
  const elemento = dica && (
    <div className="analise-dica" role="tooltip" style={{ left: dica.x, top: dica.y }}>
      {dica.texto.split('\n').map((l, i) => (i === 0 ? <strong key={i}>{l}</strong> : <span key={i}>{l}</span>))}
    </div>
  );
  return [props, elemento];
}

function Legenda({ partes = PARTES }) {
  return (
    <ul className="analise-legenda" aria-label="Legenda">
      {partes.map((p) => <li key={p.chave}><i className={p.classe} aria-hidden="true" />{p.nome}</li>)}
    </ul>
  );
}
const PARTES_FALHA = [
  { chave: 'na', nome: 'Não atende', classe: 'st-na' },
  { chave: 'nc', nome: 'Não comprovado (falta informação)', classe: 'st-nc' },
  { chave: 'ok', nome: 'Demais empresas avaliadas', classe: 'st-resto' },
];

function VerTabela({ titulo, cabecalho, linhas }) {
  return (
    <details className="analise-tabela">
      <summary>Ver em tabela</summary>
      <div className="tabela-rolagem">
        <table className="tabela">
          <caption className="sr-only">{titulo}</caption>
          <thead><tr>{cabecalho.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{linhas.map((l, i) => <tr key={i}>{l.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

// ------------------------------------------------------------------ seções
function Indicadores({ r }) {
  const cartoes = [
    { rotulo: 'Empresas participantes', valor: r.empresas, extra: `${r.itens} item(ns) na licitação` },
    { rotulo: 'Aderência média', valor: pct(r.aderencia_media), extra: r.aderencia_mediana != null ? `mediana ${pct(r.aderencia_mediana)}` : 'sem análise' },
    { rotulo: 'Atendem a tudo', valor: `${r.atendem_tudo} de ${r.empresas}`, extra: `${r.nao_atendem_obrigatorio} não atende(m) algum obrigatório` },
    { rotulo: 'Itens em risco', valor: r.itens_em_risco, extra: 'sem proposta, ninguém atende ou só uma proposta', alerta: r.itens_em_risco > 0 },
    { rotulo: 'Exigências a conferir', valor: r.requisitos_restritivos, extra: 'a maioria das empresas não atendeu', alerta: r.requisitos_restritivos > 0 },
    { rotulo: 'Revisão humana', valor: pct(r.revisao.pct_revisado), extra: r.revisao.revisadas ? `${pct(r.revisao.pct_corrigido)} das revisões corrigiram a IA` : 'nenhuma linha revisada ainda' },
  ];
  return (
    <section className="analise-indicadores" aria-label="Resumo">
      {cartoes.map((c) => (
        <div key={c.rotulo} className={`cartao analise-indicador${c.alerta ? ' com-alerta' : ''}`}>
          <span className="rotulo-indicador">{c.alerta && <Icone nome="alerta" tamanho={14} />} {c.rotulo}</span>
          <strong>{c.valor}</strong>
          <small className="ajuda">{c.extra}</small>
        </div>
      ))}
    </section>
  );
}

function GraficoAderencia({ empresas, dicaProps }) {
  const marcas = [0, 50, 100];
  return (
    <section className="cartao analise-secao">
      <h2>Aderência ao edital por empresa</h2>
      <p className="ajuda">Todos os requisitos avaliados de cada empresa (gerais, itens que ofertou e habilitação), com os pesos do ranking: atende = 1, pendência = 0,5, não comprovado = 0,25, não atende = 0.</p>
      <div className="grafico-barras aderencia" role="list">
        <div className="grafico-eixo" aria-hidden="true">
          <span />
          <div className="grafico-escala">{marcas.map((m) => <span key={m} style={{ left: `${m}%` }}>{m}%</span>)}</div>
          <span />
        </div>
        {empresas.map((e) => {
          const c = CLASSE[e.classe] || CLASSE.aguardando;
          const k = e.contagem;
          const texto = `${nomeEmpresa(e.empresa)}: ${pct(e.aderencia)}\n${k.total} requisito(s) avaliado(s)\nAtende ${k.atende} · Pendência ${k.pendentes} · Não comprovado ${k.falta_info} · Não atende ${k.nao_atende}`;
          return (
            <div key={e.proposta_id} className="grafico-linha" role="listitem">
              <span className="grafico-nome">
                <span title={nomeEmpresa(e.empresa)}>{nomeEmpresa(e.empresa)}</span>
                <small className={`classe-curta classe-${e.classe}`}><Icone nome={c.icone} tamanho={12} /> {c.texto}</small>
              </span>
              <div className="grafico-trilho" {...dicaProps(texto)}>
                <i className="grafico-grade" style={{ left: '50%' }} aria-hidden="true" />
                {e.aderencia != null && <span className="grafico-barra" style={{ width: `${Math.max(e.aderencia, 0.5)}%` }} />}
              </div>
              <strong className="grafico-total">{pct(e.aderencia)}</strong>
            </div>
          );
        })}
      </div>
      <VerTabela titulo="Aderência por empresa" cabecalho={['Empresa', 'CNPJ', 'Aderência', 'Situação', 'Requisitos avaliados']}
        linhas={empresas.map((e) => [nomeEmpresa(e.empresa), formatarCnpj(e.empresa.cnpj), pct(e.aderencia), (CLASSE[e.classe] || CLASSE.aguardando).texto, e.contagem.total])} />
    </section>
  );
}

function GraficoResultado({ empresas, dicaProps }) {
  return (
    <section className="cartao analise-secao">
      <h2>Resultado dos requisitos por empresa</h2>
      <p className="ajuda">Como os requisitos avaliados de cada empresa se dividem. A largura de cada parte é a fração dos requisitos.</p>
      <Legenda />
      <div className="grafico-barras fim-curto" role="list">
        {empresas.map((e) => {
          const k = e.contagem;
          const soma = PARTES.reduce((s, p) => s + (k[p.chave] || 0), 0);
          return (
            <div key={e.proposta_id} className="grafico-linha grafico-linha-segmentos" role="listitem">
              <span className="grafico-nome" title={nomeEmpresa(e.empresa)}>{nomeEmpresa(e.empresa)}</span>
              <div className="barra-segmentada" aria-label={`${nomeEmpresa(e.empresa)}: ${PARTES.map((p) => `${p.curto || p.nome} ${k[p.chave] || 0}`).join(', ')}`}>
                {!soma && <span className="ajuda">sem análise</span>}
                {soma > 0 && PARTES.map((p) => {
                  const n = k[p.chave] || 0;
                  if (!n) return null;
                  const fracao = (n / soma) * 100;
                  return (
                    <span key={p.chave} className={`segmento ${p.classe}`} style={{ flexGrow: n }}
                      {...dicaProps(`${n} de ${soma} (${num(fracao)}%)\n${p.nome}\n${nomeEmpresa(e.empresa)}`)}>
                      {fracao >= 12 && <b>{num(fracao, 0)}%</b>}
                    </span>
                  );
                })}
              </div>
              <span className="grafico-total">{soma} req.</span>
            </div>
          );
        })}
      </div>
      <VerTabela titulo="Resultado dos requisitos por empresa" cabecalho={['Empresa', ...PARTES.map((p) => p.curto || p.nome), 'Total']}
        linhas={empresas.map((e) => [nomeEmpresa(e.empresa), ...PARTES.map((p) => e.contagem[p.chave] || 0), e.contagem.total])} />
    </section>
  );
}

function FalhasComuns({ falhas, temas, totalEmpresas, limite, dicaProps }) {
  return (
    <section className="cartao analise-secao">
      <h2>Onde as empresas mais falharam em comum</h2>
      <p className="ajuda">Requisitos que duas ou mais empresas não atenderam ou não comprovaram. Uma falha que se repete em várias empresas costuma apontar para uma exigência pouco clara, difícil de comprovar ou que restringe a competição.</p>
      {!falhas.length ? <p className="ajuda">Nenhum requisito reprovado por mais de uma empresa.</p> : (
        <>
          <Legenda partes={PARTES_FALHA} />
          <ol className="lista-falhas">
            {falhas.map((f) => (
              <li key={f.requisito_id} className={f.possivel_restritiva ? 'falha-restritiva' : undefined}>
                <div className="falha-cabecalho">
                  <span><small className="codigo">{f.codigo}</small> <small className="ajuda">{f.grupo_nome}{f.obrigatorio ? '' : ' · não obrigatório'}</small></span>
                  <strong>{f.falhas} de {f.avaliadas} empresa(s) · {pct(f.pct_falha)}</strong>
                </div>
                <p className="falha-exigido">{f.exigido || f.atributo}</p>
                <div className="barra-segmentada fina" {...dicaProps(`${f.falhas} de ${f.avaliadas} empresa(s) reprovada(s)\nNão atende ${f.nao_atende} · Não comprovado ${f.nao_comprovado}\n${f.empresas.map((e) => e.nome).join(', ')}`)}>
                  {f.nao_atende > 0 && <span className="segmento st-na" style={{ flexGrow: f.nao_atende }} />}
                  {f.nao_comprovado > 0 && <span className="segmento st-nc" style={{ flexGrow: f.nao_comprovado }} />}
                  {f.avaliadas - f.falhas > 0 && <span className="segmento st-resto" style={{ flexGrow: f.avaliadas - f.falhas }} />}
                </div>
                <small className="ajuda">{f.empresas.map((e) => `${e.nome} (${e.status === 'NÃO ATENDE' ? 'não atende' : 'não comprovou'})`).join(' · ')}</small>
                {f.possivel_restritiva && (
                  <p className="aviso-restritiva"><Icone nome="alerta" tamanho={15} /> <span><strong>Exigência a conferir.</strong> A maioria das empresas avaliadas não atendeu. Vale verificar se o texto está claro e se a exigência não restringe a competição (Lei 14.133/2021, art. 9º, I, "a"), inclusive para as próximas licitações.</span></p>
                )}
              </li>
            ))}
          </ol>
          <small className="ajuda">"Exigência a conferir" aparece quando pelo menos {num(limite.fracao * 100, 0)}% de {limite.minimoEmpresas} ou mais empresas avaliadas falharam no requisito.{totalEmpresas < 2 ? ' Com uma empresa só, não há comparação.' : ''}</small>
        </>
      )}
      {temas.length > 0 && (
        <>
          <h3>Tipos de exigência com mais falhas</h3>
          <p className="ajuda">Requisitos agrupados pelo assunto (o atributo identificado na leitura do edital).</p>
          <div className="grafico-barras compacto fim-curto" role="list">
            {temas.map((t) => (
              <div key={t.atributo} className="grafico-linha" role="listitem">
                <span className="grafico-nome" title={t.atributo}>{rotuloAtributo(t.atributo)}</span>
                <div className="grafico-trilho" {...dicaProps(`${t.empresas} empresa(s) com falha\n${t.atributo}\n${t.falhas} falha(s) em ${t.requisitos} requisito(s) · ${pct(t.pct_falha)} das avaliações`)}>
                  <span className="grafico-barra" style={{ width: `${(t.empresas / Math.max(totalEmpresas, 1)) * 100}%` }} />
                  <span className={`grafico-valor${t.empresas / Math.max(totalEmpresas, 1) > 0.8 ? ' dentro' : ''}`} style={{ left: `${(t.empresas / Math.max(totalEmpresas, 1)) * 100}%` }}>{t.empresas} de {totalEmpresas}</span>
                </div>
                <span className="grafico-total">{pct(t.pct_falha)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function MapaPartes({ empresas, dicaProps }) {
  const tipos = [['gerais', 'Gerais e comuns do lote'], ['itens', 'Especificações dos itens'], ['habilitacao', 'Habilitação']];
  return (
    <section className="cartao analise-secao">
      <h2>Aderência por parte do edital</h2>
      <p className="ajuda">Mostra em que parte cada empresa perde pontos. Quanto mais escura a célula, maior a aderência.</p>
      <div className="tabela-rolagem">
        <table className="mapa-calor">
          <thead><tr><th>Empresa</th>{tipos.map(([k, n]) => <th key={k}>{n}</th>)}</tr></thead>
          <tbody>
            {empresas.map((e) => (
              <tr key={e.proposta_id}>
                <th scope="row">{nomeEmpresa(e.empresa)}</th>
                {tipos.map(([k, n]) => {
                  const t = e.por_tipo[k];
                  if (!t?.total) return <td key={k} className="mapa-vazio">-</td>;
                  const fundo = corEscala(t.aderencia);
                  const escuro = ESCALA.indexOf(fundo) >= 5;
                  return (
                    <td key={k} style={{ background: fundo, color: escuro ? '#ffffff' : 'var(--texto)' }}
                      {...dicaProps(`${pct(t.aderencia)}\n${n}\n${nomeEmpresa(e.empresa)} · ${t.total} requisito(s)`)}>{pct(t.aderencia)}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="escala-legenda" aria-hidden="true"><span>0%</span>{ESCALA.map((c) => <i key={c} style={{ background: c }} />)}<span>100%</span></div>
    </section>
  );
}

function Itens({ itens }) {
  return (
    <section className="cartao analise-secao">
      <h2>Itens: concorrência e preço</h2>
      <p className="ajuda">O menor preço considera só as empresas que não têm "não atende" em requisito obrigatório.</p>
      <div className="tabela-rolagem">
        <table className="tabela">
          <thead><tr><th>Item</th><th>Propostas</th><th>Resultado das propostas</th><th>Melhor aderência</th><th>Menor preço aceitável</th><th>Estimado</th><th>Situação</th></tr></thead>
          <tbody>
            {itens.map((i) => {
              const r = RISCO[i.risco];
              return (
                <tr key={i.numero}>
                  <td><strong>{i.numero}</strong>{i.descricao && <small className="ajuda">{i.descricao}</small>}</td>
                  <td>{i.propostas}</td>
                  <td>{i.propostas ? <small className="resultado-item">{i.atendem} atende(m) · {i.com_pendencias} com pendências · {i.nao_atendem} não atende(m)</small> : '-'}</td>
                  <td>{pct(i.melhor_aderencia)}</td>
                  <td>{dinheiro(i.menor_preco_aceitavel)}
                    {i.diferenca_pct != null && <small className={i.diferenca_pct > 0 ? 'texto-erro' : 'ajuda'}>{i.diferenca_pct > 0 ? `${num(i.diferenca_pct)}% acima do estimado` : `${num(Math.abs(i.diferenca_pct))}% abaixo do estimado`}</small>}
                  </td>
                  <td>{dinheiro(i.valor_estimado)}</td>
                  <td>{r ? <span className={`selo-risco risco-${i.risco}`} title={r.dica}><Icone nome={r.icone} tamanho={13} /> {r.texto}</span> : <span className="ajuda">Concorrência normal</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Historico({ empresas }) {
  const algum = empresas.some((e) => e.historico.outras_licitacoes > 0);
  return (
    <section className="cartao analise-secao">
      <h2>Histórico das empresas em outras licitações</h2>
      <p className="ajuda">Outras licitações cadastradas neste sistema em que a empresa (mesmo CNPJ) enviou proposta. Ajuda a ver quem costuma atender ao edital e quais exigências a empresa costuma deixar de cumprir.</p>
      {!algum ? <p className="ajuda">Nenhuma destas empresas participou de outra licitação cadastrada no sistema.</p> : (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead><tr><th>Empresa</th><th>Outras licitações</th><th>Aderência média nelas</th><th>Nesta</th><th>Mais recentes</th><th>Falhas que se repetem</th></tr></thead>
            <tbody>
              {empresas.map((e) => {
                const h = e.historico;
                return (
                  <tr key={e.proposta_id}>
                    <td><strong>{nomeEmpresa(e.empresa)}</strong><small className="ajuda">{formatarCnpj(e.empresa.cnpj)}</small></td>
                    <td>{h.outras_licitacoes || 'primeira participação'}</td>
                    <td>{pct(h.aderencia_media)}</td>
                    <td>{pct(e.aderencia)}</td>
                    <td>{h.licitacoes.length ? h.licitacoes.map((l) => (
                      <a key={l.pregao_id} className="historico-licitacao" href={`#/pregoes/${l.pregao_id}`}>{l.nome} ({pct(l.aderencia)})</a>
                    )) : '-'}</td>
                    <td>{h.falhas_recorrentes.length ? h.falhas_recorrentes.map((f) => <span key={f.atributo} className="etiqueta-falha">{rotuloAtributo(f.atributo)} ({f.vezes}x)</span>) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function exportarCsv(dados) {
  const linhas = [
    ['EMPRESAS'], ['Empresa', 'CNPJ', 'Aderência (%)', 'Situação', 'Atende', 'Pendência', 'Não comprovado', 'Não atende', 'Gerais (%)', 'Itens (%)', 'Habilitação (%)', 'Preço vs estimado (%)', 'Outras licitações', 'Aderência média nelas (%)', 'Falhas que se repetem'],
    ...dados.empresas.map((e) => [nomeEmpresa(e.empresa), formatarCnpj(e.empresa.cnpj), num(e.aderencia), (CLASSE[e.classe] || CLASSE.aguardando).texto,
      e.contagem.atende, e.contagem.pendentes, e.contagem.falta_info, e.contagem.nao_atende,
      num(e.por_tipo.gerais.aderencia), num(e.por_tipo.itens.aderencia), num(e.por_tipo.habilitacao.aderencia),
      num(e.preco_vs_estimado?.media_pct), e.historico.outras_licitacoes, num(e.historico.aderencia_media),
      e.historico.falhas_recorrentes.map((f) => `${f.atributo} (${f.vezes}x)`).join('; ')]),
    [], ['FALHAS EM COMUM'], ['Requisito', 'Grupo', 'Exigido', 'Empresas avaliadas', 'Não atende', 'Não comprovado', 'Falha (%)', 'Exigência a conferir', 'Empresas'],
    ...dados.falhas_comuns.map((f) => [f.codigo, f.grupo_nome, f.exigido, f.avaliadas, f.nao_atende, f.nao_comprovado, num(f.pct_falha), f.possivel_restritiva ? 'sim' : 'não', f.empresas.map((e) => e.nome).join('; ')]),
    [], ['ITENS'], ['Item', 'Descrição', 'Propostas', 'Atendem', 'Com pendências', 'Não atendem', 'Melhor aderência (%)', 'Menor preço aceitável', 'Estimado', 'Diferença (%)', 'Situação'],
    ...dados.itens.map((i) => [i.numero, i.descricao, i.propostas, i.atendem, i.com_pendencias, i.nao_atendem, num(i.melhor_aderencia),
      i.menor_preco_aceitavel != null ? String(i.menor_preco_aceitavel).replace('.', ',') : '', i.valor_estimado != null ? String(i.valor_estimado).replace('.', ',') : '',
      num(i.diferenca_pct), RISCO[i.risco]?.texto || 'Concorrência normal']),
  ];
  const csv = linhas.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `analise-${rotuloCurto(dados.pregao) || 'licitacao'}.csv`.replace(/[\\/:*?"<>|\s]+/g, '-') }).click();
  URL.revokeObjectURL(url);
}

// Conteúdo da página (separado para ser testado sem chamar a API).
export function ConteudoAnalise({ dados }) {
  const [dicaProps, dica] = useDica();
  if (!dados.analisado) {
    return <Aviso tipo="info">As propostas ainda não foram analisadas. Volte à licitação e clique em "Iniciar análise"; esta página usa o resultado do checklist.</Aviso>;
  }
  return (
    <div className="analise">
      <Indicadores r={dados.resumo} />
      <div className="analise-colunas">
        <GraficoAderencia empresas={dados.empresas} dicaProps={dicaProps} />
        <GraficoResultado empresas={dados.empresas} dicaProps={dicaProps} />
      </div>
      <FalhasComuns falhas={dados.falhas_comuns} temas={dados.temas} totalEmpresas={dados.resumo.empresas} limite={dados.limite_restritiva} dicaProps={dicaProps} />
      <MapaPartes empresas={dados.empresas} dicaProps={dicaProps} />
      <Itens itens={dados.itens} />
      <Historico empresas={dados.empresas} />
      <p className="ajuda analise-rodape">Os números são um apoio. A decisão sobre cada proposta continua sendo {condutor(dados.pregao).do}.</p>
      {dica}
    </div>
  );
}

export function Analise({ id, voltar }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const carregar = () => { setErro(''); return api.analise(id).then(setDados).catch((e) => setErro(e.message)); };
  useEffect(() => { carregar(); }, [id]);
  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">ANÁLISE DA LICITAÇÃO{dados?.pregao ? ` · ${rotuloCurto(dados.pregao)}` : ''}</p>
          <h1>Como as empresas se saíram</h1>
          <p className="subtitulo">Aderência de cada empresa ao edital, onde falharam em comum, itens em risco, preços e o histórico delas em outras licitações.</p>
        </div>
        <div className="acoes-cabecalho">
          <Botao variante="secundario" icone="sair" onClick={voltar}>Voltar à licitação</Botao>
          <Botao variante="secundario" icone="lista" onClick={() => { window.location.hash = `/pregoes/${id}/ranking`; }}>Ranking por item</Botao>
          <Botao variante="secundario" icone="atualizar" onClick={carregar}>Atualizar</Botao>
          {dados?.analisado && <Botao variante="secundario" icone="baixar" onClick={() => exportarCsv(dados)}>Exportar (CSV)</Botao>}
        </div>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {!dados && !erro && <p className="ajuda">Carregando a análise…</p>}
      {dados && <ConteudoAnalise dados={dados} />}
    </>
  );
}
