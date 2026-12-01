<#
  Homologação: roda TODOS os testes automáticos (backend e leitor de PDF) dentro do Docker e salva um relatório.
  Não precisa de Node nem de Python instalados no Windows. Não chama IAs reais (respostas gravadas) e não gasta tokens.
  Uso (na pasta do projeto, com o Docker Desktop aberto):
    powershell -ExecutionPolicy Bypass -File .\homologar.ps1
  Para a homologação completa, coloque os 3 PDFs do Pregão 54/2026 em docs\pdfs-de-teste (eles nunca vão para o Git).
#>
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
$data = Get-Date -Format "yyyyMMdd-HHmm"
New-Item -ItemType Directory -Force -Path "docs\homologacao" | Out-Null
$relatorio = "docs\homologacao\relatorio-homologacao-$data.txt"

Write-Host "Preparando o ambiente de testes (a primeira vez demora alguns minutos)..." -ForegroundColor Cyan
docker build -q -f homologacao/Dockerfile -t licit-homologacao . | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "Não consegui preparar o ambiente. O Docker Desktop está aberto?" -ForegroundColor Red; exit 1 }

$versao = if (Get-Command git -ErrorAction SilentlyContinue) { (git rev-parse --short HEAD 2>$null) } else { $null }
$pdfs = @(Get-ChildItem "docs\pdfs-de-teste\*.pdf" -ErrorAction SilentlyContinue).Count
@(
  "RELATÓRIO DE HOMOLOGAÇÃO — Sistema de Análise de Propostas (SP Águas)"
  "Data: $(Get-Date -Format 'dd/MM/yyyy HH:mm')   Computador: $env:COMPUTERNAME   Responsável: $env:USERNAME"
  "Versão (commit Git): $(if ($versao) { $versao } else { 'não versionado' })   PDFs reais em docs\pdfs-de-teste: $pdfs"
  "Testes automáticos: sem IAs reais (respostas gravadas), sem gastar tokens."
  ""
) | Set-Content -Path $relatorio -Encoding UTF8

Write-Host "Rodando os testes..." -ForegroundColor Cyan
docker run --rm -v "${PWD}:/projeto" -v licit-homologacao-node:/projeto/backend/node_modules licit-homologacao bash /projeto/homologacao/rodar-testes.sh 2>&1 |
  Tee-Object -Variable saida | Out-Host
$resultado = $LASTEXITCODE
$saida | Out-String | Add-Content -Path $relatorio -Encoding UTF8

Write-Host ""
if ($resultado -eq 0) {
  Write-Host "Testes aprovados. Relatório salvo em: $relatorio" -ForegroundColor Green
  if ($pdfs -lt 3) { Write-Host "Para homologar com os documentos reais, coloque os 3 PDFs do Pregão 54/2026 em docs\pdfs-de-teste e rode de novo." -ForegroundColor Yellow }
} else {
  Write-Host "Há teste com falha. Veja o relatório: $relatorio" -ForegroundColor Red
}
exit $resultado
