#!/usr/bin/env bash
# Roda todos os testes (backend + leitor de PDF) e escreve o resumo no fim. Usado pelo homologar.ps1.
set -u
cd /projeto
PDFS="${PDFS_DIR:-/projeto/docs/pdfs-de-teste}"
if ls "$PDFS"/*.pdf >/dev/null 2>&1; then export PDFS_DIR="$PDFS"; COM_PDFS="sim"; else unset PDFS_DIR; COM_PDFS="não"; fi

echo "== Ambiente: node $(node --version) · $(python3 --version) · PDFs reais do Pregão 54: $COM_PDFS"
echo
echo "== 1) Backend (regras, roteador de IAs, segurança, monitor, e-mail, lote, ponta a ponta)"
cd backend
npm install --no-audit --no-fund --loglevel=error >/dev/null 2>&1 || npm install --no-audit --no-fund
node --test --test-reporter=spec 2>&1 | tee /tmp/backend.txt
BACK=${PIPESTATUS[0]}
cd ..
echo
echo "== 2) Leitor de PDF (pdf-worker)"
cd pdf-worker
python3 -m unittest discover -s testes -v 2>&1 | tee /tmp/pdf.txt
PDF=${PIPESTATUS[0]}
cd ..
echo
node poc/homologar-poc.js 2>&1 | tee /tmp/poc.txt
POC=${PIPESTATUS[0]}

# Resumo
bp=$(grep -Eo '^ℹ pass [0-9]+' /tmp/backend.txt | grep -Eo '[0-9]+' | tail -1)
bf=$(grep -Eo '^ℹ fail [0-9]+' /tmp/backend.txt | grep -Eo '[0-9]+' | tail -1)
bs=$(grep -Eo '^ℹ skipped [0-9]+' /tmp/backend.txt | grep -Eo '[0-9]+' | tail -1)
pr=$(grep -Eo '^Ran [0-9]+' /tmp/pdf.txt | grep -Eo '[0-9]+' | tail -1)
ps=$(grep -Eo 'skipped=[0-9]+' /tmp/pdf.txt | grep -Eo '[0-9]+' | tail -1)
echo
echo "=================== RESUMO ==================="
echo "Backend:       ${bp:-?} passaram · ${bf:-?} falharam · ${bs:-0} pulados"
echo "Leitor de PDF: ${pr:-?} executados · $([ "$PDF" = 0 ] && echo 0 || echo '1+') com falha · ${ps:-0} pulados"
echo "$(grep -E '^POC:' /tmp/poc.txt | tail -1)"
echo "PDFs reais do Pregão 54 presentes: $COM_PDFS"
if [ "$BACK" = 0 ] && [ "$PDF" = 0 ] && [ "$POC" = 0 ]; then
  if [ "$COM_PDFS" = "sim" ]; then echo "RESULTADO: HOMOLOGADO (todos os testes passaram, inclusive com os documentos reais)";
  else echo "RESULTADO: APROVADO SEM OS DOCUMENTOS REAIS (coloque os PDFs em docs/pdfs-de-teste para a homologação completa)"; fi
  exit 0
else
  echo "RESULTADO: REPROVADO (há teste com falha; veja os detalhes acima)"
  exit 1
fi
