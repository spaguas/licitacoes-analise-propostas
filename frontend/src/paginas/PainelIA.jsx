import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Aviso, Botao } from '../componentes/Comuns.jsx';

// A descrição de cada frente vem do servidor: o modelo que de fato respondeu + a configuração do .env.
const listaPt = (l) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);

// Traduz a mensagem técnica gravada em execucoes_ia.erro para uma explicação em português simples.
// A primeira regra que combinar com a mensagem é usada; a mensagem original continua visível embaixo.
const EXPLICACOES = [
  [/não existe no documento|não existe na proposta/i, 'A IA não copiou o trecho exatamente igual ao documento (pontuação, acento ou palavras trocadas).'],
  [/linhas sem requisito/i, 'Alguma linha do TR ficou sem requisito. Pode ser uma linha que só agrupa outras (ex.: "Características gerais:").'],
  [/requisitos sem (resposta|avaliação)/i, 'A IA deixou de responder alguns requisitos da lista.'],
  [/requisito desconhecido|especificação desconhecida|não pertence a este lote/i, 'A IA citou um código que não estava na lista enviada (inventou ou trocou um id).'],
  [/max_completion_tokens/i, 'O canal no New API acrescenta max_completion_tokens (Parameter Override). A pesquisa na internet não aceita esse parâmetro: apague o Parameter Override do canal.'],
  [/limite de tokens de saída/i, 'A IA gastou todo o limite de tokens antes de terminar o JSON (modelos com raciocínio gastam boa parte pensando). Aumente ou remova o max_completion_tokens no canal do New API. A tarefa foi para a reserva.'],
  [/unexpected end of json|unterminated string|end of data/i, 'A resposta veio cortada pela metade (resposta longa demais para o limite do modelo).'],
  [/resposta sem json|unexpected token|is not valid json|json/i, 'A IA respondeu em texto em vez de JSON, ou com o JSON quebrado.'],
  [/tipo inválido|snake_case|precisa de valor|precisa da lista|status inválido|falta (o|a|justificativa)/i, 'A IA preencheu um campo fora do formato pedido.'],
  [/em pausa após erro/i, 'A tarefa nem chamou esta IA: ela estava em pausa por causa de um erro anterior.'],
  [/cota diária esgotada/i, 'A tarefa nem chamou esta IA: o limite diário configurado no .env acabou.'],
  [/limite por minuto atingido/i, 'A tarefa nem chamou esta IA: o limite por minuto do .env (ex.: LEVE_RPM do Gemini) estava cheio, então ela foi direto para a próxima IA da rota.'],
  [/per.?day|daily/i, 'A cota diária do provedor acabou (comum no Gemini gratuito). Esta IA fica em pausa e as tarefas seguem pela próxima IA da rota.'],
  [/alias sem configuração/i, 'Este nome de IA aparece numa rota do .env, mas não tem limites configurados.'],
  [/no available channel|无可用渠道/i, 'O New API não achou canal para este nome: canal desligado ou fora do grupo do token.'],
  [/http 401|unauthorized|invalid api key|incorrect api key/i, 'Chave ou token recusado. Confira o NEWAPI_TOKEN e a chave do canal no New API.'],
  [/pre-consume|pre_consume|预扣费/i, 'O limite de gasto do New API acabou (do usuário ou do token usado pelo sistema). O saldo no provedor pode estar normal. Aumente o limite no painel do New API.'],
  [/http 402|insufficient|quota|billing|saldo/i, 'Sem saldo ou cota no provedor.'],
  [/http 429|rate limit|too many requests/i, 'Limite de requisições do provedor atingido. O sistema tenta de novo uma vez; se repetir, a IA fica em pausa e a tarefa vai para a próxima da rota.'],
  [/tempo esgotado|timeout/i, 'A IA demorou mais que o tempo limite do .env (TIMEOUT_..._SEGUNDOS).'],
  [/falha de rede/i, 'Não foi possível falar com o New API (container parado ou endereço errado).'],
  [/context length|maximum context|too long|tokens/i, 'O texto enviado é grande demais para este modelo.'],
  [/http 5\d\d/i, 'O provedor ou o New API teve uma falha interna. Normalmente passa sozinho.'],
  [/http 400/i, 'O provedor recusou a requisição. Veja a mensagem original abaixo.'],
];

function explicar(e) {
  if (e.status === 'ok') return null;
  const msg = String(e.erro || '');
  const achada = EXPLICACOES.find(([re]) => re.test(msg));
  return achada ? achada[1] : (msg ? 'Veja a mensagem original abaixo.' : 'Sem mensagem registrada.');
}

const VAZIO = { chamadas: 0, ok: 0, erros: 0, invalidas: 0, puladas: 0, tokens: 0, latencia_media_ms: 0, hoje: 0 };

export function PainelIA() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [soProblemas, setSoProblemas] = useState(false);
  const carregar = () => { setErro(''); return api.painelIA().then(setDados).catch((e) => setErro(e.message)); };
  useEffect(() => { carregar(); }, []);

  const ultimas = (dados?.ultimas || []).filter((e) => !soProblemas || e.status !== 'ok');
  const alertas = (dados?.frentes || []).filter((f) => f.alerta);

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <p className="rotulo">GESTÃO DAS IAS · NEW API</p>
          <h1>Uso das IAs</h1>
          <p className="subtitulo">
            Chamadas, tempo e falhas por frente.{' '}
            {dados?.pagas?.length ? `O custo em dinheiro existe na${dados.pagas.length > 1 ? 's frentes' : ''} ${listaPt(dados.pagas)}` : 'Nenhuma frente paga em uso'}; confira também os logs do New API.
          </p>
        </div>
        <Botao variante="secundario" icone="atualizar" onClick={carregar}>Atualizar</Botao>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {alertas.map((f) => <Aviso tipo="erro" key={f.alias}>{f.alerta}</Aviso>)}
      <div className="indicadores">
        {['ia-leve', 'ia-media', 'ia-forte'].map((alias) => {
          const p = { ...VAZIO, ...(dados?.por_alias.find((x) => x.alias === alias) || {}) };
          const f = dados?.frentes?.find((x) => x.alias === alias);
          return (
            <div className="cartao indicador" key={alias}>
              <span className="indicador-titulo">{alias}</span>
              <strong>{p.chamadas}</strong>
              <span className="indicador-legenda">{f?.descricao || '—'}</span>
              {f?.modelo && <span className="indicador-legenda">Respondendo: <code>{f.modelo}</code>{f.nuvem ? ' · nuvem' : ' · local'}</span>}
              <span className="indicador-legenda">{p.ok} ok · {p.invalidas} inválidas · {p.erros} erros · {p.hoje || 0} hoje</span>
              {p.puladas > 0 && <span className="indicador-legenda">{p.puladas} tarefas puladas (IA em pausa ou sem cota)</span>}
              <span className="indicador-legenda">{p.tokens.toLocaleString('pt-BR')} tokens · {(p.latencia_media_ms / 1000).toFixed(1)} s em média</span>
            </div>
          );
        })}
      </div>
      <div className="cartao">
        <div className="painel-ia-topo">
          <h3>Últimas chamadas</h3>
          <label className="painel-ia-filtro">
            <input type="checkbox" checked={soProblemas} onChange={(ev) => setSoProblemas(ev.target.checked)} />
            Mostrar só as que deram problema
          </label>
        </div>
        <p className="painel-ia-legenda">
          <b>inválido</b>: a IA respondeu, mas a resposta foi reprovada pela conferência do sistema ·{' '}
          <b>erro</b>: o provedor ou o New API recusou a chamada ·{' '}
          <b>pulado</b>: a IA nem foi chamada
        </p>
        <div className="tabela-rolagem">
          <table className="tabela tabela-painel-ia">
            <thead><tr><th>Quando</th><th>Tarefa</th><th>Alias</th><th>Modelo</th><th>Tokens</th><th>Tempo</th><th>Situação</th><th>Motivo</th></tr></thead>
            <tbody>
              {ultimas.length === 0 && (
                <tr><td colSpan={8}>{soProblemas ? 'Nenhum problema nas últimas chamadas.' : 'Nenhuma chamada registrada ainda.'}</td></tr>
              )}
              {ultimas.map((e) => (
                <tr key={e.id}>
                  <td>{new Date(e.criado_em).toLocaleString('pt-BR')}</td><td>{e.tarefa}</td><td>{e.alias}</td><td>{e.modelo || '—'}</td>
                  <td>{e.tokens ?? '—'}</td><td>{e.latencia_ms ? `${(e.latencia_ms / 1000).toFixed(1)} s` : '—'}</td>
                  <td><span className={`situacao situacao-${e.status}`}>{e.status}</span></td>
                  <td className="painel-ia-motivo">
                    {e.status === 'ok' ? '—' : (
                      <>
                        <span>{explicar(e)}</span>
                        {e.erro && <code className="painel-ia-original">{e.erro}</code>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
