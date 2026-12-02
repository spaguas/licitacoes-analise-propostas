// Faixa no topo do pregão: em que pé está o trabalho e qual é o próximo passo.
// Documentos → Requisitos → Propostas → Análise → Revisão. O primeiro passo que não terminou ganha um botão.
import { Botao, Icone } from './Comuns.jsx';

const ICONE = { feito: 'check', andamento: 'atualizar', alerta: 'alerta', atual: 'play', pendente: 'info' };

export function calcularPassos(dados) {
  const ind = dados.indicadores;
  const docs = (dados.documentos || []).filter((d) => ['edital', 'tr', 'anexo'].includes(d.papel));
  const propostas = dados.propostas || [];
  const passos = [];

  const docsLendo = docs.some((d) => d.status === 'recebido');
  const docsProblema = docs.filter((d) => ['erro', 'cancelado'].includes(d.status));
  passos.push({
    chave: 'documentos', nome: 'Documentos',
    estado: !docs.length ? 'pendente' : docsProblema.length ? 'alerta' : docsLendo ? 'andamento' : 'feito',
    texto: !docs.length ? 'Envie o edital e o termo de referência' : docsProblema.length ? `${docsProblema.length} documento(s) com leitura interrompida`
      : docsLendo ? 'Lendo os documentos…' : `${docs.length} documento(s) lido(s)`,
    acao: 'Enviar documentos',
  });

  const conflitos = (dados.conflitos || []).length;
  passos.push({
    chave: 'requisitos', nome: 'Requisitos',
    estado: !ind.requisitos ? (docsLendo ? 'andamento' : 'pendente') : conflitos ? 'alerta' : ind.validados < ind.requisitos ? 'pendente' : 'feito',
    texto: !ind.requisitos ? (docsLendo ? 'Extraindo do edital e do TR…' : 'Aparecem depois da leitura dos documentos')
      : conflitos ? `${conflitos} conflito(s) entre edital e TR para conferir`
        : ind.validados < ind.requisitos ? `${ind.validados} de ${ind.requisitos} validados` : `${ind.requisitos} validados`,
    acao: conflitos ? 'Conferir conflitos' : 'Validar requisitos',
  });

  const lendo = propostas.some((p) => p.status === 'recebida');
  const paradas = propostas.filter((p) => p.status === 'cancelada').length;
  passos.push({
    chave: 'propostas', nome: 'Propostas',
    estado: !propostas.length ? 'pendente' : paradas ? 'alerta' : lendo ? 'andamento' : 'feito',
    texto: !propostas.length ? 'Envie as propostas das empresas' : paradas ? `${paradas} leitura(s) cancelada(s)`
      : lendo ? 'Lendo as propostas…' : `${ind.fornecedores} empresa(s)`,
    acao: 'Enviar proposta',
  });

  passos.push({
    chave: 'analise', nome: 'Análise',
    estado: !ind.avaliadas ? 'pendente' : ind.tarefas_abertas ? 'andamento' : ind.empresas_sem_analise ? 'pendente' : 'feito',
    texto: !ind.avaliadas ? 'Compare as propostas com o edital'
      : ind.tarefas_abertas ? 'Analisando…' : ind.empresas_sem_analise ? `${ind.empresas_sem_analise} empresa(s) nova(s) sem análise` : 'Checklist pronto',
    acao: 'Iniciar análise',
  });

  passos.push({
    chave: 'revisao', nome: 'Revisão',
    estado: !ind.avaliadas ? 'pendente' : ind.a_revisar ? 'pendente' : 'feito',
    texto: !ind.avaliadas ? 'Depois da análise' : ind.a_revisar ? `${ind.a_revisar} linha(s) para conferir` : 'Tudo conferido',
    acao: 'Revisar',
  });

  // O primeiro passo que não terminou (e não está rodando) é o "atual", com botão.
  const atual = passos.find((p) => p.estado !== 'feito');
  if (atual && atual.estado === 'pendente') atual.estado = 'atual';
  return { passos, atual: atual && atual.estado !== 'andamento' ? atual : null, tudoPronto: !atual };
}

export function ProximoPasso({ dados, aoIr, aoRanking, aoAnalise = null }) {
  const { passos, atual, tudoPronto } = calcularPassos(dados);
  return (
    <nav className="proximo-passo cartao" aria-label="Andamento da licitação">
      <ol>
        {passos.map((p, i) => (
          <li key={p.chave} className={`passo passo-${p.estado}`} aria-current={atual?.chave === p.chave ? 'step' : undefined}>
            <button type="button" onClick={() => aoIr(p.chave)} title={`Ir para ${p.nome}`}>
              <span className="passo-marca">{p.estado === 'feito' || p.estado === 'alerta' || p.estado === 'andamento' ? <Icone nome={ICONE[p.estado]} tamanho={14} /> : i + 1}</span>
              <span className="passo-texto"><strong>{p.nome}</strong><small>{p.texto}</small></span>
            </button>
          </li>
        ))}
      </ol>
      <div className="passo-acao">
        {atual ? (
          <>
            <span><small className="ajuda">Próximo passo</small><strong>{atual.texto}</strong></span>
            <Botao icone={atual.chave === 'analise' ? 'play' : atual.chave === 'revisao' ? 'revisar' : 'mais'} onClick={() => aoIr(atual.chave, true)}>{atual.acao}</Botao>
          </>
        ) : tudoPronto ? (
          <>
            <span><small className="ajuda">Tudo pronto</small><strong>Análise e revisão concluídas</strong></span>
            <Botao icone="lista" onClick={aoRanking}>Ver ranking por item</Botao>
            {aoAnalise && <Botao variante="secundario" icone="grafico" onClick={aoAnalise}>Ver análise</Botao>}
          </>
        ) : (
          <span><small className="ajuda">Em andamento</small><strong>Aguarde o processamento terminar</strong></span>
        )}
      </div>
    </nav>
  );
}
