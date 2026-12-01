// Janela "Editar proposta" de uma empresa (CNPJ) no pregão:
//  - dados da empresa (CNPJ e nome) e itens disputados;
//  - PDFs enviados: adicionar mais, substituir ou excluir cada um (essas ações valem na hora);
//  - correção da leitura: condições comerciais e itens ofertados (número, marca, modelo, quantidade, valor).
import { useRef, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao, Icone, formatarCnpj } from './Comuns.jsx';
import { SeletorItens } from './EtapaPropostas.jsx';

const txt = (v) => (v == null ? '' : String(v));

export function EditarProposta({ documentos, itensPregao = [], executar, aoFechar }) {
  // documentos: a proposta principal + complementos da mesma empresa.
  const principal = documentos.find((d) => !d.principal_id || !documentos.some((x) => x.id === d.principal_id)) || documentos[0];
  const empresa = principal.fornecedor || {};
  const [cnpj, setCnpj] = useState(formatarCnpj(empresa.cnpj));
  const [razao, setRazao] = useState(txt(empresa.razao_social));
  const [disputados, setDisputados] = useState(principal.itens_disputados || []);
  const [garantia, setGarantia] = useState(txt(principal.garantia_meses));
  const [entrega, setEntrega] = useState(txt(principal.prazo_entrega_dias));
  const [validade, setValidade] = useState(txt(principal.validade_dias));
  const [itens, setItens] = useState(() => documentos.flatMap((d) => (d.itens || []).map((i) => ({
    id: i.id, documento: d.documento_nome, item_numero: txt(i.item_numero), marca: txt(i.marca), fabricante: txt(i.fabricante),
    modelo: txt(i.modelo), quantidade: txt(i.quantidade), valor_unitario: txt(i.valor_unitario),
  }))));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const entradaNovos = useRef(null);
  const entradaSubstituto = useRef(null);
  const [substituindo, setSubstituindo] = useState(null); // documento que o próximo PDF escolhido substitui

  const mudarItem = (id, campo, valor) => setItens((lista) => lista.map((i) => (i.id === id ? { ...i, [campo]: valor } : i)));
  const nome = razao.trim() || empresa.razao_social || formatarCnpj(empresa.cnpj);

  const salvar = async () => {
    setErro(''); setSalvando(true);
    try {
      const r = await api.editarProposta(principal.id, {
        cnpj, razao_social: razao,
        ...(itensPregao.length ? { itens_disputados: disputados } : {}),
        garantia_meses: garantia, prazo_entrega_dias: entrega, validade_dias: validade,
        itens: itens.map(({ documento, ...i }) => i),
      });
      aoFechar();
      executar(async () => {}, r.resultados_apagados
        ? 'Proposta atualizada. Como mudaram os itens analisados, os resultados desta empresa foram apagados: clique em "Iniciar análise" de novo.'
        : 'Proposta atualizada.');
    } catch (e) { setErro(e.message); } finally { setSalvando(false); }
  };

  // Envio de PDF: fecha a janela e usa o fluxo normal da página (abre o pop-up da leitura).
  const enviarPdfs = (arquivos, modo, substituiId) => {
    const lista = [...(arquivos || [])].filter((a) => /\.pdf$/i.test(a.name) || a.type === 'application/pdf');
    if (!lista.length) { setErro('Selecione arquivo(s) PDF.'); return; }
    aoFechar();
    executar(async () => {
      for (const arquivo of lista) {
        await api.enviarProposta(principal.pregao_id, { cnpj: empresa.cnpj, razao_social: '', arquivo, modo, substitui_id: substituiId });
      }
    }, modo === 'substituir'
      ? 'PDF substituído. A leitura começou; quando terminar, rode a análise de novo.'
      : `${lista.length > 1 ? `${lista.length} PDFs adicionados` : 'PDF adicionado'}. A leitura começou; quando terminar, rode a análise de novo.`);
  };

  const excluirDocumento = async (d) => {
    if (!window.confirm(`Excluir o documento "${d.documento_nome || 'sem nome'}" de ${nome}?\n\nOs outros documentos da empresa continuam, mas os resultados dela são apagados até a próxima análise.`)) return;
    setErro('');
    try {
      await api.excluirProposta(d.id);
      aoFechar();
      executar(async () => {}, 'Documento excluído. Rode a análise de novo para atualizar os resultados desta empresa.');
    } catch (e) { setErro(e.message); }
  };

  return (
    <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !salvando) aoFechar(); }}>
      <div className="modal-caixa modal-largo editar-proposta" role="dialog" aria-modal="true" aria-labelledby="editar-proposta-titulo">
        <p className="rotulo">EDITAR PROPOSTA</p>
        <h2 id="editar-proposta-titulo">{nome}</h2>

        <fieldset>
          <legend>Empresa</legend>
          <p className="ajuda">CNPJ e nome valem para todos os PDFs desta empresa nesta licitação.</p>
          <div className="formulario-linha">
            <label>CNPJ<input value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder="00.000.000/0000-00" /></label>
            <label className="cresce">Razão social<input value={razao} onChange={(e) => setRazao(e.target.value)} /></label>
          </div>
          <SeletorItens itens={itensPregao} marcados={disputados} aoMudar={setDisputados} />
        </fieldset>

        <fieldset>
          <legend>PDFs enviados por esta empresa</legend>
          <ul className="lista-documentos-empresa">
            {documentos.map((d) => (
              <li key={d.id}>
                <span><Icone nome="documento" tamanho={16} /> <strong>{d.documento_nome || 'documento sem nome'}</strong>{' '}
                  <small className="ajuda">{d.id === principal.id ? '(proposta principal)' : '(complemento)'}{d.status === 'cancelada' ? ' · leitura cancelada' : d.status !== 'extraida' ? ' · leitura na fila' : ''}</small></span>
                <span className="acoes-pdf">
                  <Botao pequeno variante="secundario" icone="atualizar" onClick={() => { setSubstituindo(d.id); entradaSubstituto.current?.click(); }}>Substituir</Botao>
                  {documentos.length > 1
                    ? <Botao pequeno variante="perigo" icone="lixeira" onClick={() => excluirDocumento(d)}>Excluir</Botao>
                    : <Botao pequeno variante="perigo" icone="lixeira" disabled title="É o único PDF da empresa. Para tirá-la da licitação, use o botão Excluir proposta.">Excluir</Botao>}
                </span>
              </li>
            ))}
          </ul>
          <div>
            <Botao pequeno variante="secundario" icone="mais" onClick={() => entradaNovos.current?.click()}>Adicionar PDF</Botao>
            <small className="ajuda"> Prospecto, catálogo, ficha técnica ou outra parte da proposta: é analisado junto com os outros.</small>
          </div>
          <input ref={entradaNovos} type="file" accept="application/pdf,.pdf" multiple hidden
            onChange={(e) => { enviarPdfs(e.target.files, 'complementar'); e.target.value = ''; }} />
          <input ref={entradaSubstituto} type="file" accept="application/pdf,.pdf" hidden
            onChange={(e) => { enviarPdfs(e.target.files, 'substituir', substituindo); e.target.value = ''; }} />
          <p className="ajuda">Adicionar, substituir e excluir PDF acontecem na hora (o que você digitou nos outros campos e ainda não salvou é descartado). Os resultados desta empresa são refeitos na próxima análise.</p>
        </fieldset>

        <details className="corrigir-leitura">
          <summary>Corrigir o que a leitura extraiu <small className="ajuda">condições da proposta e itens ofertados</small></summary>
        <fieldset>
          <legend>Condições da proposta</legend>
          <div className="formulario-linha campos-curtos">
            <label>Garantia (meses)<input inputMode="numeric" value={garantia} onChange={(e) => setGarantia(e.target.value)} /></label>
            <label>Prazo de entrega (dias)<input inputMode="numeric" value={entrega} onChange={(e) => setEntrega(e.target.value)} /></label>
            <label>Validade (dias)<input inputMode="numeric" value={validade} onChange={(e) => setValidade(e.target.value)} /></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Itens ofertados</legend>
          {itens.length ? (
            <div className="tabela-rolagem">
              <table className="tabela tabela-edicao">
                <thead><tr><th>Item</th><th>Marca</th><th>Fabricante</th><th>Modelo</th><th>Qtd.</th><th>Valor unit. (R$)</th></tr></thead>
                <tbody>
                  {itens.map((i) => (
                    <tr key={i.id}>
                      <td><input className="campo-item" aria-label="Número do item" value={i.item_numero} onChange={(e) => mudarItem(i.id, 'item_numero', e.target.value)} />
                        {documentos.length > 1 && <small className="ajuda">{i.documento}</small>}</td>
                      <td><input aria-label="Marca" value={i.marca} onChange={(e) => mudarItem(i.id, 'marca', e.target.value)} /></td>
                      <td><input aria-label="Fabricante" value={i.fabricante} onChange={(e) => mudarItem(i.id, 'fabricante', e.target.value)} /></td>
                      <td><input aria-label="Modelo" value={i.modelo} onChange={(e) => mudarItem(i.id, 'modelo', e.target.value)} /></td>
                      <td><input className="campo-numero" inputMode="decimal" aria-label="Quantidade" value={i.quantidade} onChange={(e) => mudarItem(i.id, 'quantidade', e.target.value)} /></td>
                      <td><input className="campo-numero" inputMode="decimal" aria-label="Valor unitário" value={i.valor_unitario} onChange={(e) => mudarItem(i.id, 'valor_unitario', e.target.value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="ajuda">A leitura ainda não encontrou itens nesta proposta.</p>}
          <p className="ajuda">Mudar o número de um item ou os itens disputados apaga os resultados desta empresa: depois de salvar, rode a análise de novo. As especificações técnicas lidas do PDF não são editadas aqui; se a leitura errou, use Substituir no PDF.</p>
        </fieldset>
        </details>

        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <div className="modal-acoes">
          <Botao variante="secundario" onClick={aoFechar} disabled={salvando}>Cancelar</Botao>
          <Botao icone="check" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar alterações'}</Botao>
        </div>
      </div>
    </div>
  );
}
