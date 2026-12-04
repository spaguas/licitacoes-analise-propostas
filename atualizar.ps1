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
    4. reconstrói, uma parte por vez, só o que mudou de verdade (frontend, api, pdf-worker) e sobe os containers;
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
# Só conta como mudança o arquivo que é novo ou diferente do que já está na pasta (o pacote é acumulado e
# traz arquivos que não mudaram). Diferença só de fim de linha (CRLF x LF) não conta.
function MesmoConteudo($novo, $atual) {
  if (-not (Test-Path -LiteralPath $atual)) { return $false }
  if ((Get-FileHash -LiteralPath $novo).Hash -eq (Get-FileHash -LiteralPath $atual).Hash) { return $true }
  if ((Get-Item -LiteralPath $novo).Length -gt 5MB -or (Get-Item -LiteralPath $atual).Length -gt 5MB) { return $false }
  $ta = [IO.File]::ReadAllText($novo) -replace "`r`n", "`n"
  $tb = [IO.File]::ReadAllText($atual) -replace "`r`n", "`n"
  return $ta -eq $tb
}
$mudados = @()
for ($i = 0; $i -lt $arquivos.Count; $i++) {
  if (-not (MesmoConteudo $arquivos[$i].FullName (Join-Path $projeto $relativos[$i]))) { $mudados += $i }
}
$relMudados = @($mudados | ForEach-Object { $relativos[$_] })
$servicos = @()
if ($relMudados | Where-Object { $_ -like 'frontend\*' }) { $servicos += 'frontend' }
if ($relMudados | Where-Object { $_ -like 'backend\*' }) { $servicos += 'api' }
if ($relMudados | Where-Object { $_ -like 'pdf-worker\*' }) { $servicos += 'pdf-worker' }

Ok "$($arquivos.Count) arquivo(s) no pacote, $($mudados.Count) novo(s) ou alterado(s)$(if ($versaoNova) { " · versão $versaoNova" })"
Ok "Vai reconstruir: $(if ($servicos) { $servicos -join ', ' } else { 'nada (só configuração)' })"

if (-not $SemConfirmar) {
  $resp = Read-Host "    Aplicar esta atualização? (S/N)"
  if ($resp -notmatch '^[sS]') { Remove-Item $temp -Recurse -Force; Aviso "Cancelado. Nada foi alterado."; exit 0 }
}

# ------------------------------------------------------------------ 2. Cópia de segurança
Passo "Guardando uma cópia dos arquivos atuais"
$copia = Join-Path $projeto (".atualizacoes\" + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
$guardados = 0
foreach ($rel in $relMudados) {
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
foreach ($i in $mudados) {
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
  # Uma parte por vez e aproveitando o cache: montar tudo junto e do zero derrubava o Docker
  # ("rpc error ... EOF", "Input/output error"). Se cair, espera e tenta mais uma vez.
  foreach ($s in $servicos) {
    Passo "Reconstruindo: $s (leva alguns minutos)"
    docker compose build $s
    if ($LASTEXITCODE -ne 0) {
      Aviso "O build de $s falhou. Tentando de novo em 15 segundos..."
      Start-Sleep -Seconds 15
      docker compose build $s
    }
    if ($LASTEXITCODE -ne 0) {
      Falha ("O build de $s falhou duas vezes. Os arquivos antigos estão em $copia.`n" +
             "    Libere o cache do Docker e monte de novo (não apaga dados): docker builder prune -f; docker compose build $s; docker compose up -d`n" +
             "    Se continuar, feche o Docker Desktop, rode wsl --shutdown, abra o Docker de novo e repita. Mande um print se não resolver.")
    }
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
  Aviso "A API está na versão $noAr, mas o pacote é $versaoNova. Rode de novo: docker compose build api; docker compose up -d"
} else {
  Ok "API no ar na versão $noAr"
}
docker compose logs api --tail 40 2>$null | Select-String -Pattern '\[ia\]|ATENÇÃO|ERRO|Error' | ForEach-Object { Write-Host "    $_" }

$portaWeb = PortaDoEnv 'PORTA_WEB' '8080'
Write-Host ""
Write-Host "Pronto! Abra o sistema (neste computador: http://localhost:$portaWeb) e aperte Ctrl+F5. O rodapé da barra lateral deve mostrar a versão $(if ($versaoNova) { $versaoNova } else { 'nova' })." -ForegroundColor Green
Write-Host "Para desfazer: copie os arquivos de $copia de volta para a pasta do projeto e rode este script com o zip anterior, ou peça ajuda." -ForegroundColor DarkGray
