<#
  Instala a POC do catálogo por edital no projeto e guarda os documentos no lugar certo.
  Uso (com os arquivos baixados na pasta Downloads; o script acha a pasta do projeto sozinho):
    powershell -ExecutionPolicy Bypass -File .\instalar-poc.ps1

  O que faz:
    1) confere se está na pasta do projeto;
    2) guarda uma cópia dos arquivos que vai alterar em .atualizacoes\antes-da-poc-<data>;
    3) extrai o POC-catalogo-SP-Aguas.zip (shared, poc, backend\src\catalogo, testes, docs);
    4) acrescenta a POC no backend\package.json e no homologacao\rodar-testes.sh sem apagar o que você mudou neles;
    5) copia o SRS e a Documentação do Projeto (Word) e o relatório da homologação para docs;
    6) se você quiser, roda o homologar.ps1 no final.
  Não envia nada para o GitHub. Depois de conferir, rode o subir-github.ps1.
#>
param(
  [string]$Downloads = "$HOME\Downloads",
  [string]$Projeto = "",
  [switch]$SemHomologar
)
$ErrorActionPreference = 'Stop'
# Pasta do projeto: a informada, a do script, ou a pasta padrão do README (Documentos\licitacoes-spaguas).
$candidatas = @($Projeto, $PSScriptRoot, (Get-Location).Path, "$HOME\Documents\licitacoes-spaguas") | Where-Object { $_ }
$achou = $candidatas | Where-Object { Test-Path (Join-Path $_ 'backend\src\versao.js') } | Select-Object -First 1
if ($achou) { Set-Location -Path $achou }
function Ok($t) { Write-Host $t -ForegroundColor Green }
function Info($t) { Write-Host $t -ForegroundColor Cyan }
function Aviso($t) { Write-Host $t -ForegroundColor Yellow }
function Parar($t) { Write-Host ""; Write-Host $t -ForegroundColor Red; exit 1 }
$utf8SemBom = New-Object System.Text.UTF8Encoding $false

# O arquivo mais novo que combina com o nome (o navegador acrescenta " (1)" quando baixa de novo).
function MaisNovo($padrao) {
  Get-ChildItem -Path $Downloads -Filter $padrao -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
}

# 1) pasta do projeto
if (-not (Test-Path 'backend\src\versao.js') -or -not (Test-Path 'homologar.ps1')) {
  Parar "Não achei a pasta do projeto. Coloque este script na pasta onde estão o homologar.ps1 e a pasta backend, ou use -Projeto 'C:\caminho\do\projeto'."
}
$zip = MaisNovo 'POC-catalogo-SP-Aguas*.zip'
if (-not $zip) { Parar "Não achei o POC-catalogo-SP-Aguas.zip em $Downloads. Baixe o arquivo ou use -Downloads 'C:\outra\pasta'." }
Info "Projeto: $PWD"
Info "Pacote:  $($zip.FullName)"

# 2) cópia de segurança do que vai mudar
$data = Get-Date -Format 'yyyyMMdd-HHmm'
$copia = ".atualizacoes\antes-da-poc-$data"
New-Item -ItemType Directory -Force -Path $copia | Out-Null
foreach ($f in @('backend\package.json', 'homologacao\rodar-testes.sh')) {
  if (Test-Path $f) {
    New-Item -ItemType Directory -Force -Path (Join-Path $copia (Split-Path $f)) | Out-Null
    Copy-Item $f (Join-Path $copia $f) -Force
  }
}
Ok "Cópia de segurança em $copia"

# 3) extrai o pacote numa pasta temporária e copia os arquivos novos
$tmp = Join-Path $env:TEMP "poc-catalogo-$data"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive -Path $zip.FullName -DestinationPath $tmp -Force
if (-not (Test-Path (Join-Path $tmp 'poc-catalogo'))) { Parar "O pacote não tem a pasta poc-catalogo. Baixe o zip de novo." }
$origem = (Get-Item (Join-Path $tmp 'poc-catalogo')).FullName.TrimEnd('\')
$novos = Get-ChildItem -Path $origem -Recurse -File | Where-Object {
  $rel = $_.FullName.Substring($origem.Length + 1)
  $rel -ne 'backend\package.json' -and $rel -ne 'homologacao\rodar-testes.sh'
}
foreach ($a in $novos) {
  $rel = $a.FullName.Substring($origem.Length + 1)
  $destino = Join-Path $PWD $rel
  New-Item -ItemType Directory -Force -Path (Split-Path $destino) | Out-Null
  Copy-Item $a.FullName $destino -Force
}
Ok "$($novos.Count) arquivos da POC copiados (shared, poc, backend\src\catalogo, backend\testes, docs)."

# 4a) package.json: acrescenta os comandos da POC, mantendo o resto
$pj = 'backend\package.json'
$txt = [System.IO.File]::ReadAllText((Resolve-Path $pj), $utf8SemBom)
if ($txt -match 'test:poc') {
  Ok "backend\package.json já tinha os comandos da POC."
} elseif ($txt -match '"test":\s*"node --test"') {
  $txt = $txt -replace '"test":\s*"node --test"', ('"test": "node --test",' + "`n" + '    "test:poc": "node --test testes/catalogo_*.test.js",' + "`n" + '    "homologar:poc": "node ../poc/homologar-poc.js"')
  [System.IO.File]::WriteAllText((Resolve-Path $pj), $txt, $utf8SemBom)
  Ok "backend\package.json: comandos test:poc e homologar:poc incluídos."
} else {
  Aviso "Não achei a linha `"test`": `"node --test`" no backend\package.json. Inclua à mão, dentro de scripts:"
  Aviso '    "test:poc": "node --test testes/catalogo_*.test.js",'
  Aviso '    "homologar:poc": "node ../poc/homologar-poc.js"'
}

# 4b) rodar-testes.sh: inclui a etapa 3 (POC) e o resultado dela no resumo. Mantém quebra de linha LF (roda no Linux).
$rt = 'homologacao\rodar-testes.sh'
$sh = [System.IO.File]::ReadAllText((Resolve-Path $rt), $utf8SemBom) -replace "`r", ''
if ($sh -match 'homologar-poc\.js') {
  Ok "homologacao\rodar-testes.sh já tinha a etapa da POC."
} else {
  $a1 = "PDF=`${PIPESTATUS[0]}`ncd ..`n"
  $a2 = "echo `"PDFs reais do Pregão 54 presentes: `$COM_PDFS`"`nif [ `"`$BACK`" = 0 ] && [ `"`$PDF`" = 0 ]; then"
  if ($sh.Contains($a1) -and $sh.Contains($a2)) {
    $i = $sh.IndexOf($a1) + $a1.Length
    $sh = $sh.Substring(0, $i) + "echo`nnode poc/homologar-poc.js 2>&1 | tee /tmp/poc.txt`nPOC=`${PIPESTATUS[0]}`n" + $sh.Substring($i)
    $sh = $sh.Replace($a2, "echo `"`$(grep -E '^POC:' /tmp/poc.txt | tail -1)`"`necho `"PDFs reais do Pregão 54 presentes: `$COM_PDFS`"`nif [ `"`$BACK`" = 0 ] && [ `"`$PDF`" = 0 ] && [ `"`$POC`" = 0 ]; then")
    [System.IO.File]::WriteAllText((Resolve-Path $rt), $sh, $utf8SemBom)
    Ok "homologacao\rodar-testes.sh: etapa 3 (POC) incluída."
  } else {
    Aviso "O homologacao\rodar-testes.sh está diferente do esperado e não foi alterado."
    Aviso "A POC funciona mesmo assim: rode 'npm run test:poc' e 'npm run homologar:poc' na pasta backend."
  }
}

# 5) documentos
New-Item -ItemType Directory -Force -Path 'docs\homologacao' | Out-Null
$docs = @(
  @{ padrao = 'SRS Analise de Propostas SP Aguas v1.0*.docx'; destino = 'docs\srs-analise-propostas-v1.0.docx' },
  @{ padrao = 'SRS Analise de Propostas SP Aguas v1.0*.pdf'; destino = 'docs\srs-analise-propostas-v1.0.pdf' },
  @{ padrao = 'Documentacao do Projeto SP Aguas v1.0*.docx'; destino = 'docs\documentacao-do-projeto-v1.0.docx' },
  @{ padrao = 'poc-catalogo-*.md'; destino = 'docs\homologacao\' }
)
foreach ($d in $docs) {
  $arq = MaisNovo $d.padrao
  if ($arq) {
    $alvo = if ($d.destino.EndsWith('\')) { Join-Path $d.destino $arq.Name } else { $d.destino }
    Copy-Item $arq.FullName $alvo -Force
    Ok "Copiado: $($arq.Name) -> $alvo"
  } else {
    Aviso "Não achei $($d.padrao) em $Downloads (pulei)."
  }
}
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Ok "POC instalada. O sistema que está no ar não muda: nenhuma tela usa o código novo ainda."

# 6) homologação
if (-not $SemHomologar) {
  $r = Read-Host "Rodar o homologar.ps1 agora? Precisa do Docker Desktop aberto (S/N)"
  if ($r -match '^[sS]') {
    & powershell -ExecutionPolicy Bypass -File .\homologar.ps1
  }
}
Write-Host ""
Info "Próximo passo, depois de conferir:"
Info "  powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -Mensagem `"POC: catálogo por edital, testes, homologação, SRS e documentação`""
