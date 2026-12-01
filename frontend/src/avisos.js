// Aviso quando o processamento termina: som, notificação do sistema operacional e o título da aba piscando.
// Notificação só existe em "contexto seguro" (https ou localhost). Pelo endereço da rede (http://10.x.x.x),
// o navegador não permite: aí ficam o som e o título da aba.
const CHAVE = 'licit_avisar_fim';
let audio = null;
let tituloBase = null;
let pisca = null;

const temJanela = () => typeof window !== 'undefined' && typeof document !== 'undefined';
export const notificacaoDisponivel = () => temJanela() && 'Notification' in window && window.isSecureContext;
export function avisoLigado() {
  try { return localStorage.getItem(CHAVE) !== 'nao'; } catch { return true; }
}

// Chamado num clique (o navegador só libera som e pedido de permissão depois de um gesto do usuário).
export function prepararAviso({ pedirPermissao = false } = {}) {
  if (!temJanela()) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx && !audio) audio = new Ctx();
    audio?.resume?.();
  } catch { /* sem som */ }
  if (pedirPermissao && notificacaoDisponivel() && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

export function ligarAviso(sim) {
  try { localStorage.setItem(CHAVE, sim ? 'sim' : 'nao'); } catch { /* fica só nesta visita */ }
  if (sim) prepararAviso({ pedirPermissao: true });
}

function bip(ok) {
  if (!audio) return;
  try {
    // Duas notas: subindo quando deu certo, descendo quando terminou com erro.
    const notas = ok ? [660, 880] : [520, 390];
    notas.forEach((f, i) => {
      const osc = audio.createOscillator();
      const vol = audio.createGain();
      const t = audio.currentTime + i * 0.22;
      osc.frequency.value = f;
      vol.gain.setValueAtTime(0.0001, t);
      vol.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(vol).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.21);
    });
  } catch { /* sem som */ }
}

const base = () => { if (tituloBase == null && temJanela()) tituloBase = document.title; return tituloBase || ''; };

export function tituloProgresso(percentual) {
  if (!temJanela()) return;
  pararPisca();
  document.title = `(${Math.round(percentual)}%) ${base()}`;
}

export function restaurarTitulo() {
  if (!temJanela()) return;
  pararPisca();
  document.title = base();
}

function pararPisca() {
  if (pisca) { clearInterval(pisca); pisca = null; }
}

function piscarTitulo(texto) {
  if (!temJanela()) return;
  pararPisca();
  if (!document.hidden) { document.title = base(); return; }
  let alterna = false;
  pisca = setInterval(() => { alterna = !alterna; document.title = alterna ? texto : base(); }, 1000);
  const voltar = () => { if (!document.hidden) { restaurarTitulo(); document.removeEventListener('visibilitychange', voltar); } };
  document.addEventListener('visibilitychange', voltar);
}

export function avisarFim({ titulo, texto, ok = true }) {
  if (!temJanela()) return;
  if (!avisoLigado()) { restaurarTitulo(); return; }
  bip(ok);
  if (notificacaoDisponivel() && Notification.permission === 'granted' && document.hidden) {
    try {
      const n = new Notification(titulo, { body: texto, icon: '/logo-spaguas-cor.png', tag: 'licit-fim' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch { /* alguns navegadores só permitem notificação pelo service worker */ }
  }
  piscarTitulo(`${ok ? '✓' : '⚠'} ${titulo}`);
}
