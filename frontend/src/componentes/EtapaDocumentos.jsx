import { api } from '../api.js';
import { AreaEnvio, Botao, CabecalhoEtapa, Icone, moeda } from './Comuns.jsx';
import { EstruturaLicitacao } from './EstruturaLicitacao.jsx';

const NOME_PARTE = {
  termo_referencia: 'Termo de referência', especificacao_tecnica: 'Especificação técnica de item', minuta_contrato: 'Minuta de contrato', norma_interna: 'Norma interna / código de conduta',
  modelo_proposta: 'Modelo de proposta', modelo_declaracao: 'Modelo de declaração', planilha_orcamentaria: 'Planilha orçamentária',
  estudo_tecnico: 'Estudo técnico preliminar', outro: 'Outro',
};
const SITUACAO = { recebido: 'Na fila', analisado: 'Lido', erro: 'Erro', cancelado: 'Leitura cancelada' };

export function EtapaDocumentos({ dados, executar }) {
  const { pregao, documentos, partes, itens, conflitos, estrutura } = dados;
  const publicos = documentos.filter((d) => d.publico);
  const NOME_PAPEL = { edital: 'edital', tr: 'termo de referência', anexo: 'anexo' };
  const AVISO_RECOMECO = 'Os itens, os requisitos (inclusive os já validados) e os resultados da análise das propostas serão apagados e refeitos do zero. As propostas enviadas continuam.';

  // Já existe edital/TR: o novo PDF entra no lugar do anterior e a fase preparatória recomeça.
  const enviar = (papel) => (arquivos) => {
    const anterior = publicos.find((d) => d.papel === papel);
    if (anterior && papel !== 'anexo') {
      if (!window.confirm(`Já existe um ${NOME_PAPEL[papel]} nesta licitação: "${anterior.nome_arquivo}".\n\nO novo PDF "${arquivos[0]?.name}" vai entrar no lugar dele e a fase preparatória recomeça.\n${AVISO_RECOMECO}\n\nContinuar?`)) return;
      executar(() => api.enviarDocumentos(pregao.id, papel, arquivos), `${NOME_PAPEL[papel].charAt(0).toUpperCase() + NOME_PAPEL[papel].slice(1)} substituído. A leitura recomeçou do zero.`);
      return;
    }
    executar(() => api.enviarDocumentos(pregao.id, papel, arquivos), `${arquivos.length} arquivo(s) enviado(s). A leitura começou.`);
  };

  const excluir = (d) => {
    const outros = publicos.filter((x) => x.id !== d.id);
    const resto = outros.length ? `\n\nDepois, ${outros.map((x) => `"${x.nome_arquivo}"`).join(' e ')} será lido de novo.` : '';
    if (!window.confirm(`Excluir o ${NOME_PAPEL[d.papel] || 'documento'} "${d.nome_arquivo}"?\n\n${AVISO_RECOMECO}${resto}\n\nEm seguida, envie o documento certo.`)) return;
    executar(() => api.excluirDocumento(d.id), `"${d.nome_arquivo}" excluído. A fase preparatória recomeçou; envie o documento certo.`);
  };

  return (
    <section className="etapa">
      <CabecalhoEtapa numero={1} rotulo="DOCUMENTOS" titulo="Base da avaliação" acoes={<span className="dica"><Icone nome="info" tamanho={16} /> PDF até 25 MB</span>} />
      <div className="cartao">
        <div className="duas-colunas">
          <AreaEnvio titulo="Edital (com anexos)" descricao="O sistema separa os anexos e lê os dados da licitação (modalidade, número, processo SEI)." aoSelecionar={enviar('edital')} />
          <AreaEnvio titulo="Termo de referência" descricao="Itens e especificações técnicas são lidos daqui." aoSelecionar={enviar('tr')} />
        </div>
        {publicos.length > 0 && (
          <ul className="lista-arquivos">
            {publicos.map((d) => (
              <li key={d.id}>
                <Icone nome="documento" />
                <span className="cresce">{d.nome_arquivo}</span>
                <span className="etiqueta">{d.papel === 'tr' ? 'TR' : d.papel === 'edital' ? 'Edital' : 'Anexo'}</span>
                <span className={`situacao situacao-${d.status}`}>{SITUACAO[d.status] || d.status}{d.paginas ? ` · ${d.paginas} págs.` : ''}</span>
                <Botao pequeno variante="perigo" icone="lixeira" title="Excluir este documento (enviado por engano)" onClick={() => excluir(d)}>Excluir</Botao>
              </li>
            ))}
          </ul>
        )}
      </div>

      {partes.length > 0 && (
        <div className="cartao">
          <h3>Partes encontradas no edital</h3>
          <p className="ajuda">Só o termo de referência gera requisitos técnicos. Contrato, normas internas e modelos ficam de fora.</p>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Anexo</th><th>Título</th><th>Tipo</th><th>Página</th><th>Gera requisitos?</th></tr></thead>
              <tbody>
                {partes.map((p) => (
                  <tr key={p.id}><td>{p.titulo}</td><td>{p.nome}</td><td>{NOME_PARTE[p.tipo] || p.tipo}</td><td>{p.pagina_inicio}</td><td>{p.gera_requisitos ? 'Sim' : 'Não'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {estrutura && itens.length > 0 && <EstruturaLicitacao pregaoId={pregao.id} estrutura={estrutura} executar={executar} />}

      {conflitos.length > 0 && (
        <div className="cartao cartao-conflito">
          <h3><Icone nome="alerta" /> Conflitos entre documentos</h3>
          <p className="ajuda">O sistema não escolhe um lado: confira as fontes e decida.</p>
          <ul className="conflitos">
            {conflitos.map((c) => (
              <li key={c.id}><strong>{c.campo}</strong>{c.valores.map((v, i) => <span key={i}>{typeof v.valor === 'number' ? moeda(v.valor) : v.valor} <small>({v.fonte})</small></span>)}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
