<#
  Atualiza o sistema com um pacote .zip (licitacoes-spaguas-AAAA-MM-DD-vN.zip).
  Uso (na pasta do projeto):
      powershell -ExecutionPolicy Bypass -File .\atualizar.ps1                 # usa o zip mais novo da pasta Downloads
      powershell -ExecutionPolicy Bypass -File .\atualizar.ps1 -Zip C:\caminho\pacote.zip
      powershell -ExecutionPolicy Bypass -File .\atualizar.ps1 -SemConfirmar   # não pergunta antes de aplicar

  O que faz:
    1. acha o pacote e mostra qual vai usar;
    2. guarda uma cópia dos arquivos que vão ser trocados em .atualizacoes\<data> (para desfazer, se precisar);
    3. copia os arquivos novos por cima do projeto (o .env nunca é tocado);
    4. reconstrói só o que mudou (frontend, api, pdf-worker) e sobe os containers;
    5. confere a versão que ficou no ar.
#>
param([string]$Zip, [switch]$SemConfirmar)

# 'Continue': no PowerShell 5.1, avisos do Docker no canal de erro derrubariam o script com 'Stop'.
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
$projeto = (Get-Location).Path

function Passo([string]$texto) { Write-Host ""; Write-Host "==> $texto" -ForegroundColor Cyan }
function Ok([string]$texto) { Write-Host "    $texto" -ForegroundColor Green }
function Aviso([string]$texto) { Write-Host "    $texto" -ForegroundColor Yellow }
function Falha([string]$texto) { Write-Host ""; Write-Host "    ERRO: $texto" -ForegroundColor Red; exit 1 }
function PortaDoEnv([string]$chave, [string]$padrao) {
  if (-not (Test-Path .env)) { return $padrao }
  $l = Get-Content .env -Encoding UTF8 | Where-Object { $_ -match "^$chave=\s*\d+" } | Select-Object -Last 1
  if ($l) { return (($l -replace "^$chave=", '') -replace '\s*#.*$', '').Trim() } else { return $padrao }
}

# ------------------------------------------------------------------ 1. Pacote
Passo "Procurando o pacote de atualização"
if ($Zip) {
  if (-not (Test-Path $Zip)) { Falha "Arquivo não encontrado: $Zip" }
  $pacote = Get-Item $Zip
} else {
  $pacote = Get-ChildItem -Path "$HOME\Downloads" -Filter 'licitacoes-spaguas-*.zip' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $pacote) { Falha "Nenhum licitacoes-spaguas-*.zip na pasta Downloads. Use -Zip C:\caminho\do\pacote.zip" }
}
Ok "Pacote: $($pacote.Name)  (baixado em $($pacote.LastWriteTime.ToString('dd/MM/yyyy HH:mm')))"

$temp = Join-Path $env:TEMP ("licit-atualizacao-" + (Get-Date -Format 'yyyyMMddHHmmss'))
Expand-Archive -Path $pacote.FullName -DestinationPath $temp -Force
$raiz = Join-Path $temp 'licitacoes-spaguas'
if (-not (Test-Path $raiz)) { $raiz = $temp } # pacote sem a pasta de cima
# Mesmo formato de caminho para a base e para os arquivos (o TEMP pode vir abreviado, ex.: RENATA~1).
$raiz = (Get-Item -LiteralPath $raiz).FullName
# @(...): com um arquivo só, o PowerShell devolveria um item solto em vez de uma lista.
$arquivos = @(Get-ChildItem -LiteralPath $raiz -Recurse -File | Where-Object { $_.Name -ne '.env' })
if (-not $arquivos.Count) { Remove-Item $temp -Recurse -Force; Falha "O pacote está vazio." }
$relativos = @($arquivos | ForEach-Object { $_.FullName.Substring($raiz.Length).TrimStart('\', '/') })

$versaoNova = $null
$arqVersao = Join-Path $raiz 'backend\src\versao.js'
if (Test-Path $arqVersao) {
  $m = Select-String -Path $arqVersao -Pattern "VERSAO = '([^']+)'" | Select-Object -First 1
  if ($m) { $versaoNova = $m.Matches[0].Groups[1].Value }
}
$servicos = @()
if ($relativos | Where-Object { $_ -like 'frontend\*' }) { $servicos += 'frontend' }
if ($relativos | Where-Object { $_ -like 'backend\*' }) { $servicos += 'api' }
if ($relativos | Where-Object { $_ -like 'pdf-worker\*' }) { $servicos += 'pdf-worker' }

Ok "$($arquivos.Count) arquivo(s)$(if ($versaoNova) { " · versão $versaoNova" })"
Ok "Vai reconstruir: $(if ($servicos) { $servicos -join ', ' } else { 'nada (só configuração)' })"

if (-not $SemConfirmar) {
  $resp = Read-Host "    Aplicar esta atualização? (S/N)"
  if ($resp -notmatch '^[sS]') { Remove-Item $temp -Recurse -Force; Aviso "Cancelado. Nada foi alterado."; exit 0 }
}

# ------------------------------------------------------------------ 2. Cópia de segurança
Passo "Guardando uma cópia dos arquivos atuais"
$copia = Join-Path $projeto (".atualizacoes\" + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
$guardados = 0
foreach ($rel in $relativos) {
  $atual = Join-Path $projeto $rel
  if (Test-Path $atual) {
    $destino = Join-Path $copia $rel
    New-Item -ItemType Directory -Path (Split-Path $destino) -Force | Out-Null
    Copy-Item -Path $atual -Destination $destino -Force
    $guardados++
  }
}
Ok "$guardados arquivo(s) guardados em $copia"

# ------------------------------------------------------------------ 3. Arquivos novos
Passo "Copiando os arquivos novos"
for ($i = 0; $i -lt $arquivos.Count; $i++) {
  $destino = Join-Path $projeto $relativos[$i]
  New-Item -ItemType Directory -Path (Split-Path $destino) -Force | Out-Null
  Copy-Item -Path $arquivos[$i].FullName -Destination $destino -Force
}
Remove-Item $temp -Recurse -Force
Ok "Arquivos atualizados (o .env não foi tocado)."

# ------------------------------------------------------------------ 4. Reconstruir e subir
docker info *> $null
if ($LASTEXITCODE -ne 0) { Falha "O Docker não está rodando. Abra o Docker Desktop, espere ele ficar verde e rode este script de novo (os arquivos já foram copiados)." }
if ($servicos) {
  Passo "Reconstruindo: $($servicos -join ', ') (leva alguns minutos)"
  docker compose build --no-cache @servicos
  if ($LASTEXITCODE -ne 0) {
    Falha "O build falhou. Os arquivos antigos estão em $copia. Mande um print das últimas linhas acima para o suporte."
  }
}
Passo "Subindo os containers"
docker compose up -d
if ($LASTEXITCODE -ne 0) { Falha "Não foi possível subir os containers. Veja as mensagens acima." }

# ------------------------------------------------------------------ 5. Conferência
Passo "Conferindo a versão no ar"
$portaApi = PortaDoEnv 'PORTA_API' '3001'
$noAr = $null
for ($t = 0; $t -lt 30 -and -not $noAr; $t++) {
  Start-Sleep -Seconds 2
  try { $noAr = (Invoke-RestMethod -Uri "http://127.0.0.1:$portaApi/api/versao" -TimeoutSec 3).versao } catch { }
}
if (-not $noAr) {
  Aviso "A API ainda não respondeu. Veja o log: docker compose logs api --tail 40"
} elseif ($versaoNova -and $noAr -ne $versaoNova) {
  Aviso "A API está na versão $noAr, mas o pacote é $versaoNova. Rode de novo: docker compose build --no-cache api; docker compose up -d"
} else {
  Ok "API no ar na versão $noAr"
}
docker compose logs api --tail 40 2>$null | Select-String -Pattern '\[ia\]|ATENÇÃO|ERRO|Error' | ForEach-Object { Write-Host "    $_" }

$portaWeb = PortaDoEnv 'PORTA_WEB' '8080'
Write-Host ""
Write-Host "Pronto! Abra o sistema (neste computador: http://localhost:$portaWeb) e aperte Ctrl+F5. O rodapé da barra lateral deve mostrar a versão $(if ($versaoNova) { $versaoNova } else { 'nova' })." -ForegroundColor Green
Write-Host "Para desfazer: copie os arquivos de $copia de volta para a pasta do projeto e rode este script com o zip anterior, ou peça ajuda." -ForegroundColor DarkGray
