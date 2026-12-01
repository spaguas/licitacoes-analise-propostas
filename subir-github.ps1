﻿<#
  Envia o projeto para o GitHub (primeira vez e atualizações).
  Uso (na pasta do projeto):
    powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -Repositorio "https://github.com/ORGANIZACAO/REPOSITORIO.git"
    powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -Mensagem "v15: evidência em tela cheia"
    powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -TrazerDoGitHub     (deixa a pasta igual ao GitHub)

  - Antes de enviar, confere que nenhum arquivo com senha (.env), backup do banco ou PDF real vai junto.
  - Se o repositório já existe no GitHub e esta pasta não tem o histórico do Git (veio dos pacotes .zip),
    compara as versões (backend/src/versao.js): se a pasta estiver mais nova, envia por cima, mantendo o
    histórico do GitHub; se o GitHub estiver mais novo, para sem enviar nada.
  - Nunca usa envio forçado (push --force).
#>
param(
  [string]$Mensagem = "",
  [string]$Repositorio = "",
  [switch]$TrazerDoGitHub,
  [switch]$SemConfirmar
)
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot

function Parar($texto) { Write-Host ""; Write-Host $texto -ForegroundColor Red; exit 1 }
function Ok($texto) { Write-Host $texto -ForegroundColor Green }
function Info($texto) { Write-Host $texto -ForegroundColor Cyan }
function Confirmar($pergunta) {
  if ($SemConfirmar) { return $true }
  $r = Read-Host "$pergunta (S/N)"
  return ($r -match '^[sS]')
}

# Arquivos que nunca podem ir para o GitHub: senhas, backups do banco, pacotes, PDFs reais, uploads.
function Perigoso($caminho) {
  return ($caminho -match '(^|/)\.env($|\.bak)' -or $caminho -match '^docs/pdfs-de-teste/' -or $caminho -match '^backups/' -or
          $caminho -match '\.dump$' -or $caminho -match '^[^/]+\.sql$' -or $caminho -match '(^|/)backup-[^/]*\.sql$' -or
          $caminho -match '\.zip$' -or $caminho -match '^\.atualizacoes/' -or $caminho -match '^(backend/)?dados/')
}

# Versão gravada em backend/src/versao.js (ex.: 2026-12-01-v15).
function LerVersao($texto) {
  if ("$texto" -match "VERSAO\s*=\s*'(\d{4}-\d{2}-\d{2})-v(\d+)'") {
    return [pscustomobject]@{ Data = $matches[1]; N = [int]$matches[2]; Texto = "$($matches[1])-v$($matches[2])" }
  }
  return $null
}
# 1 = a mais nova; -1 = b mais nova; 0 = iguais. Sem versão conta como mais antiga.
function CompararVersao($a, $b) {
  if (-not $a -and -not $b) { return 0 }
  if (-not $a) { return -1 }
  if (-not $b) { return 1 }
  $c = [string]::CompareOrdinal($a.Data, $b.Data)
  if ($c -ne 0) { return [Math]::Sign($c) }
  return [Math]::Sign($a.N - $b.N)
}

# ------------------------------------------------------------------ 1. Git instalado e identidade
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Parar "O Git não está instalado. Rode: winget install Git.Git`nDepois feche e abra o PowerShell e rode este script de novo."
}
if (-not (git config --global user.name)) {
  $nome = Read-Host "Seu nome (aparece no histórico do GitHub)"
  git config --global user.name $nome
}
if (-not (git config --global user.email)) {
  $email = Read-Host "O e-mail da sua conta do GitHub"
  git config --global user.email $email
}

# Cópias antigas do .env (têm senhas) não ficam na pasta
Get-ChildItem -Path . -Filter ".env.bak-*" -ErrorAction SilentlyContinue | Remove-Item -Force

# ------------------------------------------------------------------ 2. Repositório local e endereço do GitHub
if (-not (Test-Path .git)) {
  Info "Esta pasta ainda não tem o histórico do Git: preparando..."
  git init | Out-Null
  git symbolic-ref HEAD refs/heads/main
}
$temOrigin = (git remote 2>$null) -contains "origin"
if ([string]::IsNullOrWhiteSpace($Repositorio)) {
  if ($temOrigin) { $Repositorio = (git remote get-url origin).Trim() }
  else { $Repositorio = (Read-Host "Endereço do repositório no GitHub (ex.: https://github.com/spaguas/nome.git)").Trim() }
}
if ([string]::IsNullOrWhiteSpace($Repositorio)) { Parar "Informe o endereço do repositório com -Repositorio." }
if ($temOrigin) { git remote set-url origin $Repositorio } else { git remote add origin $Repositorio }
Info "Repositório: $Repositorio"

# ------------------------------------------------------------------ 3. O que existe no GitHub
Info "Consultando o GitHub (na primeira vez o navegador pode pedir login)..."
$cabeca = git ls-remote --symref origin HEAD 2>&1
if ($LASTEXITCODE -ne 0) {
  $texto = ($cabeca | Out-String)
  if ($texto -match '403|denied|not found|Repository not found') { Parar "Sem acesso ao repositório. Confira o endereço e peça acesso de escrita ao administrador da organização." }
  Parar "Não consegui falar com o GitHub:`n$texto"
}
$ramo = $null
foreach ($l in $cabeca) { if ("$l" -match '^ref: refs/heads/(\S+)\s+HEAD') { $ramo = $matches[1] } }
$githubVazio = -not $ramo
if ($githubVazio) { $ramo = 'main' } else {
  git fetch origin $ramo 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { Parar "Não consegui baixar o histórico do GitHub (git fetch). Copie a mensagem acima e me mande." }
}
$atualAqui = (git rev-parse --abbrev-ref HEAD 2>$null)
if ($atualAqui -ne $ramo) {
  $temCommit = git rev-parse --verify HEAD 2>$null
  if (-not $temCommit) { git symbolic-ref HEAD "refs/heads/$ramo" } else { git branch -M $ramo }
}

$versaoAqui = LerVersao (Get-Content backend/src/versao.js -Raw -ErrorAction SilentlyContinue)
$versaoGithub = $null
if (-not $githubVazio) { $versaoGithub = LerVersao ((git show "origin/${ramo}:backend/src/versao.js" 2>$null) -join "`n") }
$textoAqui = if ($versaoAqui) { $versaoAqui.Texto } else { "sem versão" }
$textoGithub = if ($githubVazio) { "repositório vazio" } elseif ($versaoGithub) { $versaoGithub.Texto } else { "sem versão registrada (antiga)" }
Write-Host "Versão neste computador: $textoAqui" -ForegroundColor White
Write-Host "Versão no GitHub:        $textoGithub" -ForegroundColor White

if (-not $githubVazio) {
  # Avisa se o GitHub já guarda algum arquivo com senha ou dados (mesmo apagado depois, fica no histórico).
  $noGithub = git ls-tree -r --name-only "origin/$ramo"
  $jaExpostos = @($noGithub | Where-Object { Perigoso $_ })
  if ($jaExpostos.Count) {
    Write-Host ""
    Write-Host "ATENÇÃO: o GitHub já tem arquivos que não deveriam estar lá:" -ForegroundColor Yellow
    $jaExpostos | Select-Object -First 15 | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
    Write-Host "Eles saem da versão nova, mas continuam no histórico. Se algum tiver senha (.env), troque as senhas e avise a TI." -ForegroundColor Yellow
  }
}

$semHistoricoLocal = -not (git rev-parse --verify HEAD 2>$null)
$comparacao = CompararVersao $versaoAqui $versaoGithub

# ------------------------------------------------------------------ 4a. Trazer do GitHub (deixar a pasta igual)
if ($TrazerDoGitHub) {
  if ($githubVazio) { Parar "O repositório do GitHub está vazio: não há o que trazer." }
  $pendentes = @(git status --porcelain 2>$null | Where-Object { $_ })
  if (-not $semHistoricoLocal -and $pendentes.Count) {
    Parar "Há mudanças nesta pasta que ainda não foram enviadas. Envie primeiro (sem -TrazerDoGitHub) ou me chame."
  }
  if (-not (Confirmar "Deixar esta pasta igual ao GitHub ($textoGithub)? Os arquivos trocados ficam guardados numa cópia")) { Parar "Nada foi alterado." }
  git reset --mixed "origin/$ramo" | Out-Null
  $trocados = @(git diff --name-only | Where-Object { $_ })
  $copia = Join-Path ".atualizacoes" ("antes-do-github-" + (Get-Date -Format "yyyyMMdd-HHmm"))
  foreach ($f in $trocados) {
    $origem = Join-Path $PSScriptRoot $f
    if (Test-Path -LiteralPath $origem) {
      $destino = Join-Path $copia $f
      New-Item -ItemType Directory -Path (Split-Path $destino) -Force | Out-Null
      Copy-Item -LiteralPath $origem -Destination $destino -Force
    }
  }
  git checkout -- . 2>&1 | Out-Null
  Ok "Pasta igual ao GitHub ($textoGithub). $($trocados.Count) arquivo(s) trocado(s); cópia dos anteriores em $copia."
  Write-Host "O .env e os dados do sistema não foram tocados. Para o sistema usar os arquivos novos:" -ForegroundColor White
  Write-Host "  docker compose build --no-cache api frontend pdf-worker; docker compose up -d" -ForegroundColor White
  exit 0
}

# ------------------------------------------------------------------ 4b. Pasta sem histórico e GitHub com conteúdo
if ($semHistoricoLocal -and -not $githubVazio) {
  if ($comparacao -lt 0) {
    Parar ("O GitHub está MAIS NOVO ($textoGithub) do que este computador ($textoAqui). Não enviei nada.`n" +
           "Para deixar esta pasta igual ao GitHub (com cópia de segurança dos arquivos trocados), rode:`n" +
           "  powershell -ExecutionPolicy Bypass -File .\subir-github.ps1 -TrazerDoGitHub")
  }
  # A versão do GitHub vira a anterior da nova: o histórico de lá é mantido e o envio é normal (sem forçar).
  git reset --mixed "origin/$ramo" | Out-Null
}

# ------------------------------------------------------------------ 5. Separa os arquivos e confere
git add -A 2>&1 | Out-Null
$linhas = @(git diff --cached --name-status | Where-Object { $_ })
$mudancas = foreach ($l in $linhas) { $p = "$l" -split "`t"; [pscustomobject]@{ Tipo = $p[0].Substring(0, 1); Arquivo = $p[-1] } }
$perigosos = @($mudancas | Where-Object { $_.Tipo -ne 'D' -and (Perigoso $_.Arquivo) } | ForEach-Object { $_.Arquivo })
if ($perigosos.Count) {
  git reset | Out-Null
  Parar ("PAREI: estes arquivos têm senhas, backups ou dados pessoais e não podem ir para o GitHub:`n  " + ($perigosos -join "`n  ") +
         "`nTire-os da pasta (ou confira o .gitignore) e rode de novo.")
}
$novos = @($mudancas | Where-Object { $_.Tipo -eq 'A' }).Count
$alterados = @($mudancas | Where-Object { $_.Tipo -eq 'M' -or $_.Tipo -eq 'R' }).Count
$apagados = @($mudancas | Where-Object { $_.Tipo -eq 'D' })

$aFrente = $false
if (-not $githubVazio -and -not $semHistoricoLocal) {
  $aFrente = [int](git rev-list --count "origin/$ramo..HEAD" 2>$null) -gt 0
}
if (-not $mudancas -and -not $aFrente) { Ok "Nada mudou em relação ao GitHub. Nada a enviar."; exit 0 }

if ($mudancas) {
  Write-Host ""
  Write-Host "Em relação ao GitHub: $novos novo(s), $alterados alterado(s), $($apagados.Count) apagado(s). Conferido: nenhuma senha, backup ou PDF real na lista." -ForegroundColor Green
  if ($apagados.Count) {
    Write-Host "Vão sair do GitHub (existem lá, mas não nesta pasta):" -ForegroundColor Yellow
    $apagados | Select-Object -First 20 | ForEach-Object { Write-Host "  $($_.Arquivo)" -ForegroundColor Yellow }
    if ($apagados.Count -gt 20) { Write-Host "  ... e mais $($apagados.Count - 20)" -ForegroundColor Yellow }
  }
  if ($semHistoricoLocal -and -not $githubVazio -and -not (Confirmar "Enviar esta pasta como a versão nova ($textoAqui)?")) {
    git reset | Out-Null
    Parar "Nada foi enviado."
  }
  if ([string]::IsNullOrWhiteSpace($Mensagem)) {
    if ($githubVazio) { $Mensagem = "Sistema de Análise de Propostas: versão inicial ($textoAqui)" }
    else {
      $Mensagem = Read-Host "Descreva em poucas palavras o que mudou (Enter = `"Atualização para a versão $textoAqui`")"
      if ([string]::IsNullOrWhiteSpace($Mensagem)) { $Mensagem = "Atualização para a versão $textoAqui" }
    }
  }
  git commit -m $Mensagem 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { Parar "Não consegui registrar as mudanças (git commit). Copie a mensagem acima e me mande." }
}

# ------------------------------------------------------------------ 6. Envia (sem forçar)
if (-not $githubVazio -and -not $semHistoricoLocal) {
  git merge-base --is-ancestor "origin/$ramo" HEAD 2>$null
  if ($LASTEXITCODE -ne 0) {
    Info "O GitHub tem mudanças que não estão aqui. Juntando..."
    git pull --no-rebase --no-edit origin $ramo 2>&1 | Tee-Object -Variable saidaPull | Out-Host
    if ($LASTEXITCODE -ne 0) {
      git merge --abort 2>$null
      Parar ("O Git não conseguiu juntar as mudanças do GitHub com as desta pasta sozinho. Nada foi enviado.`n" +
             "Copie a mensagem acima e me mande.")
    }
  }
}
Info "Enviando para o GitHub..."
git push -u origin $ramo 2>&1 | Tee-Object -Variable saida | Out-Host
if ($LASTEXITCODE -ne 0) {
  $texto = ($saida | Out-String)
  if ($texto -match '403|denied|not found') { Parar "Sem permissão para enviar. Peça ao administrador da organização acesso de escrita ao repositório." }
  if ($texto -match 'rejected|fetch first') { Parar "O GitHub recebeu outra mudança enquanto isso. Rode este script de novo." }
  Parar "O envio falhou. Copie a mensagem acima e me mande."
}
Write-Host ""
Ok "Pronto! Versão $textoAqui no GitHub: $($Repositorio -replace '\.git$','')"
