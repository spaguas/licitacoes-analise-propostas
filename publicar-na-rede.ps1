<#
  Deixa o sistema acessível pelo IP deste computador, numa porta escolhida (nunca 8080, 5432, 5433, 3000 ou 3001).
  Uso (na pasta do projeto, com o Docker Desktop aberto):
    powershell -ExecutionPolicy Bypass -File .\publicar-na-rede.ps1            # abre para a rede
    powershell -ExecutionPolicy Bypass -File .\publicar-na-rede.ps1 -SoLocal   # volta a abrir só neste computador
  A API, o New API e o banco continuam acessíveis SÓ por este computador; só as telas (que falam com a API por dentro) vão para a rede.
#>
param([switch]$SoLocal, [int]$Porta = 0)
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
if (-not (Test-Path .env)) { Write-Host "Não encontrei o .env. Rode antes o instalar.ps1." -ForegroundColor Red; exit 1 }

function Gravar($valores) {
  $linhas = [System.Collections.Generic.List[string]](Get-Content .env -Encoding UTF8)
  foreach ($chave in $valores.Keys) {
    $nova = "$chave=$($valores[$chave])"
    $i = $linhas.FindIndex({ param($l) $l -match "^$chave=" })
    if ($i -ge 0) { $linhas[$i] = $nova } else { $linhas.Add($nova) }
  }
  [System.IO.File]::WriteAllLines((Join-Path $PSScriptRoot '.env'), [string[]]$linhas, (New-Object System.Text.UTF8Encoding $false))
}
function Valor($chave, $padrao) {
  $l = Get-Content .env -Encoding UTF8 | Where-Object { $_ -match "^$chave=" } | Select-Object -Last 1
  if ($l) { return ($l -replace "^$chave=", '').Trim() } else { return $padrao }
}

if ($SoLocal) {
  $p = Valor 'PORTA_WEB' '8080'
  Gravar ([ordered]@{ ENDERECO_WEB = '127.0.0.1'; APP_URL_PUBLICA = "http://localhost:$p" })
  docker compose up -d --force-recreate frontend api | Out-Null
  Write-Host "Pronto: o sistema voltou a abrir só neste computador, em http://localhost:$p" -ForegroundColor Green
  exit 0
}

# 1) IP deste computador na rede (ignora as redes internas do Docker/WSL e endereços automáticos 169.254)
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
  $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware|Hyper-V'
} | Sort-Object -Property @{ Expression = { if ($_.InterfaceAlias -match 'Ethernet') { 0 } else { 1 } } }
$ip = ($ips | Select-Object -First 1).IPAddress
Write-Host ""
Write-Host "IPs encontrados: $(($ips | ForEach-Object { "$($_.IPAddress) ($($_.InterfaceAlias))" }) -join ', ')" -ForegroundColor DarkGray
$r = Read-Host "IP deste computador na rede [$ip]"
if ($r) { $ip = $r.Trim() }
if (-not $ip) { Write-Host "Não encontrei um IP de rede. Este computador está conectado?" -ForegroundColor Red; exit 1 }

# 2) Porta: proíbe as já usadas pelo sistema e pelo banco; confere se está livre
$proibidas = 8080, 5432, 5433, 3000, 3001, 11434, 8001
$atual = [int](Valor 'PORTA_WEB' '0')
do {
  if ($Porta -eq 0) {
    $sugestao = if ($atual -and $proibidas -notcontains $atual) { $atual } else { 8090 }
    $r = Read-Host "Porta para as telas (1024 a 65535; não use $($proibidas -join ', ')) [$sugestao]"
    $Porta = if ($r) { [int]$r } else { $sugestao }
  }
  $motivo = $null
  if ($Porta -lt 1024 -or $Porta -gt 65535) { $motivo = "Use uma porta entre 1024 e 65535." }
  elseif ($proibidas -contains $Porta) { $motivo = "A porta $Porta já é usada pelo sistema ou pelo banco. Escolha outra." }
  else {
    $ocupada = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue
    $nossa = (docker ps --filter "name=licit-frontend" --format "{{.Ports}}") -match ":$Porta->"
    if ($ocupada -and -not $nossa) { $motivo = "A porta $Porta já está em uso por outro programa. Escolha outra." }
  }
  if ($motivo) { Write-Host $motivo -ForegroundColor Yellow; $Porta = 0 }
} while ($motivo)

# 3) .env: telas para a rede, endereços dos e-mails e origem permitida
$url = "http://${ip}:$Porta"
Gravar ([ordered]@{ ENDERECO_WEB = '0.0.0.0'; PORTA_WEB = "$Porta"; APP_URL_PUBLICA = $url; APP_ORIGENS_PERMITIDAS = "$url,http://localhost:5173" })
Write-Host "Configuração gravada no .env (porta $Porta, endereço $url)." -ForegroundColor Green

# 4) Firewall do Windows (precisa de administrador)
$regra = "Licitacoes SP Aguas - porta $Porta"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (Get-NetFirewallRule -DisplayName $regra -ErrorAction SilentlyContinue) {
  Write-Host "Firewall: a porta $Porta já está liberada." -ForegroundColor Green
} elseif ($admin) {
  New-NetFirewallRule -DisplayName $regra -Direction Inbound -Protocol TCP -LocalPort $Porta -Action Allow -Profile Domain,Private | Out-Null
  Write-Host "Firewall: porta $Porta liberada para a rede da empresa (perfis Domínio e Privado)." -ForegroundColor Green
} else {
  Write-Host "Firewall: para outros computadores acessarem, abra o PowerShell COMO ADMINISTRADOR e rode:" -ForegroundColor Yellow
  Write-Host "  New-NetFirewallRule -DisplayName '$regra' -Direction Inbound -Protocol TCP -LocalPort $Porta -Action Allow -Profile Domain,Private" -ForegroundColor Yellow
}

# 5) Sobe as telas na porta nova e a API com os endereços novos
Write-Host "Aplicando..." -ForegroundColor Cyan
docker compose up -d --force-recreate frontend api | Out-Null
Start-Sleep -Seconds 12

# 6) Teste pelo IP
try {
  $resp = Invoke-WebRequest -Uri "$url/api/saude" -UseBasicParsing -TimeoutSec 10
  $ok = $resp.StatusCode -eq 200
} catch { $ok = $false }
Write-Host ""
if ($ok) {
  Write-Host "Pronto! O sistema responde em: $url" -ForegroundColor Green
  Write-Host "Outros computadores da rede da SP Águas acessam por esse endereço (com o firewall liberado)." -ForegroundColor Green
} else {
  Write-Host "O sistema não respondeu em $url. Veja: docker compose ps  e  docker compose logs frontend --tail 20" -ForegroundColor Yellow
}
Write-Host "Atenção: o IP pode mudar se o computador pegar outro endereço na rede. Peça à TI um IP fixo (reserva) para este computador." -ForegroundColor DarkGray
