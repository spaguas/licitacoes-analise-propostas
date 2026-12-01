<#
  Mapa de portas do Sistema de Análise de Propostas.
  Para cada serviço mostra: container, porta no Windows, porta dentro do container, quem pode acessar,
  se o container está ligado, se a porta está ouvindo no Windows e se o serviço responde.
  Também aponta porta ocupada por outro programa, diferença entre o .env e o que está rodando
  e a regra do firewall das telas.
  Uso (na pasta do projeto, com o Docker Desktop aberto):
    powershell -ExecutionPolicy Bypass -File .\mapear-portas.ps1           # mostra na tela
    powershell -ExecutionPolicy Bypass -File .\mapear-portas.ps1 -Salvar   # também grava docs\mapa-de-portas.txt
  Também mostra qual token do New API a aplicação usa (só o final dele) e quanto ainda dá para gastar.
  Só lê: não muda o .env, o Docker nem o firewall.
#>
param([switch]$Salvar)
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Valor($chave, $padrao) {
  if (-not (Test-Path .env)) { return $padrao }
  $l = Get-Content .env -Encoding UTF8 | Where-Object { $_ -match "^$chave=" } | Select-Object -Last 1
  if ($l) {
    $v = (($l -replace "^$chave=", '') -replace '\s+#.*$', '').Trim()
    if ($v) { return $v }
  }
  return $padrao
}

# Responde = qualquer resposta HTTP (até 401 ou 404 mostram que o serviço está de pé)
function Responde($url) {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
    return "sim (HTTP $([int]$r.StatusCode))"
  } catch {
    if ($_.Exception.Response) { return "sim (HTTP $([int]$_.Exception.Response.StatusCode))" }
    return 'não'
  }
}

# Quem está ouvindo na porta do Windows: o Docker ou outro programa?
function QuemOuve([int]$porta) {
  $con = Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue
  if (-not $con) { return @{ Ouvindo = 'não'; Conflito = $null } }
  $nomes = @($con | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
    $p = Get-Process -Id $_ -ErrorAction SilentlyContinue
    if ($p) { $p.ProcessName } else { "PID $_" }
  })
  $outros = @($nomes | Where-Object { $_ -notmatch 'docker|wslrelay|vpnkit|^wsl' })
  $enderecos = (@($con | ForEach-Object { $_.LocalAddress }) | Sort-Object -Unique) -join ', '
  if ($outros.Count) { return @{ Ouvindo = "sim ($enderecos)"; Conflito = "a porta $porta está com: $($outros -join ', ')" } }
  return @{ Ouvindo = "sim ($enderecos)"; Conflito = $null }
}

$avisos = New-Object System.Collections.Generic.List[string]
$linhasTexto = New-Object System.Collections.Generic.List[string]
function Escrever([string]$texto, [string]$cor = 'Gray') { Write-Host $texto -ForegroundColor $cor; $linhasTexto.Add($texto) }

# ------------------------------------------------------------------ Docker
docker ps *> $null
$dockerOk = ($LASTEXITCODE -eq 0)
$containers = @{}
if ($dockerOk) {
  foreach ($l in (docker ps -a --format "{{.Names}}|{{.State}}|{{.Ports}}")) {
    $c = $l.Split('|')
    $containers[$c[0]] = @{ Estado = $c[1]; Portas = $(if ($c.Count -gt 2) { $c[2] } else { '' }) }
  }
} else {
  $avisos.Add('O Docker Desktop está fechado (ou ainda iniciando): abra-o e rode este script de novo.')
}
function Estado($nome) {
  if (-not $dockerOk) { return '?' }
  if ($containers.ContainsKey($nome)) { if ($containers[$nome].Estado -eq 'running') { return 'ligado' } else { return $containers[$nome].Estado } }
  return 'não existe'
}
# Porta publicada de verdade no Windows (lida do Docker), por exemplo "0.0.0.0:8090->80/tcp"
function Publicada($nome, [int]$interna) {
  if (-not $containers.ContainsKey($nome)) { return $null }
  $m = [regex]::Matches($containers[$nome].Portas, '([\d\.]+|\[::\]):(\d+)->(\d+)/tcp')
  foreach ($x in $m) { if ([int]$x.Groups[3].Value -eq $interna -and $x.Groups[1].Value -ne '[::]') { return @{ Endereco = $x.Groups[1].Value; Porta = [int]$x.Groups[2].Value } } }
  return $null
}

# ------------------------------------------------------------------ IP deste computador na rede
$ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
  $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware|Hyper-V'
} | Sort-Object -Property @{ Expression = { if ($_.InterfaceAlias -match 'Ethernet') { 0 } else { 1 } } })
$ip = $null; if ($ips.Count) { $ip = $ips[0].IPAddress }

# ------------------------------------------------------------------ Serviços do sistema
$portaWeb = [int](Valor 'PORTA_WEB' '8080')
$enderecoWeb = Valor 'ENDERECO_WEB' '127.0.0.1'
$servicos = @(
  @{ Servico = 'Telas (frontend)';  Container = 'licit-frontend';   Interna = 80;   Windows = $portaWeb;                         Endereco = $enderecoWeb; Teste = '/api/saude' },
  @{ Servico = 'API (backend)';     Container = 'licit-api';        Interna = 3001; Windows = [int](Valor 'PORTA_API' '3001');    Endereco = '127.0.0.1';  Teste = '/api/saude' },
  @{ Servico = 'New API (IAs)';     Container = 'licit-new-api';    Interna = 3000; Windows = [int](Valor 'PORTA_NEWAPI' '3000'); Endereco = '127.0.0.1';  Teste = '/api/status' },
  @{ Servico = 'Leitor de PDF';     Container = 'licit-pdf-worker'; Interna = 8001; Windows = $null },
  @{ Servico = 'IA local (Ollama)'; Container = 'licit-ollama';     Interna = 11434; Windows = $null },
  @{ Servico = 'Banco do sistema';  Container = 'licit-postgres';   Interna = 5432; Windows = $null },
  @{ Servico = 'Banco do New API';  Container = 'licit-newapi-db';  Interna = 5432; Windows = $null }
)

$tabela = foreach ($s in $servicos) {
  $estado = Estado $s.Container
  if ($s.Windows) {
    $real = Publicada $s.Container $s.Interna
    $porta = $s.Windows; $endereco = $s.Endereco
    if ($real) {
      if ($real.Porta -ne $s.Windows -or $real.Endereco -ne $s.Endereco) {
        $avisos.Add("$($s.Servico): o .env pede $($s.Endereco):$($s.Windows), mas o container está em $($real.Endereco):$($real.Porta). Rode: docker compose up -d")
      }
      $porta = $real.Porta; $endereco = $real.Endereco
    }
    $para = if ($endereco -eq '0.0.0.0') { 'rede (todos)' } else { 'só este computador' }
    $ouve = QuemOuve $porta
    if ($ouve.Conflito) { $avisos.Add("$($s.Servico): $($ouve.Conflito). Feche o programa ou troque a porta no .env.") }
    $resp = if ($estado -eq 'ligado') { Responde "http://localhost:$porta$($s.Teste)" } else { '-' }
    [pscustomobject][ordered]@{
      'Serviço' = $s.Servico; 'Container' = $s.Container; 'Porta Windows' = $porta; 'Porta container' = $s.Interna
      'Aberto para' = $para; 'Container ligado' = $estado; 'Ouvindo' = $ouve.Ouvindo; 'Responde' = $resp
    }
  } else {
    $vazou = $null
    if ($containers.ContainsKey($s.Container) -and $containers[$s.Container].Portas -match '\d+->') { $vazou = $containers[$s.Container].Portas }
    if ($vazou) { $avisos.Add("$($s.Servico) está com porta aberta no Windows ($vazou). Ele deveria ser só interno.") }
    [pscustomobject][ordered]@{
      'Serviço' = $s.Servico; 'Container' = $s.Container; 'Porta Windows' = '-'; 'Porta container' = $s.Interna
      'Aberto para' = 'só containers'; 'Container ligado' = $estado; 'Ouvindo' = '-'; 'Responde' = '-'
    }
  }
}

# ------------------------------------------------------------------ Relatório
Escrever ''
Escrever '==================================================================' 'Cyan'
Escrever " Mapa de portas: Sistema de Análise de Propostas ($(Get-Date -Format 'dd/MM/yyyy HH:mm'))" 'Cyan'
Escrever '==================================================================' 'Cyan'
$texto = ($tabela | Format-Table -AutoSize -Wrap | Out-String -Width 220).TrimEnd()
foreach ($l in ($texto -split "`r?`n")) { Escrever $l 'White' }

Escrever ''
Escrever ' Endereços' 'Cyan'
Escrever "   Telas neste computador:   http://localhost:$portaWeb"
if ($enderecoWeb -eq '0.0.0.0' -and $ip) {
  Escrever "   Telas para a rede:        http://${ip}:$portaWeb   (o endereço para os usuários)" 'Green'
  $viaIp = Responde "http://${ip}:$portaWeb/api/saude"
  Escrever "   Responde pelo IP:         $viaIp"
  if ($viaIp -eq 'não') { $avisos.Add("As telas não responderam pelo IP $ip. Confira o firewall e o publicar-na-rede.ps1.") }
} else {
  Escrever '   Telas para a rede:        fechado (só neste computador). Para abrir: .\publicar-na-rede.ps1'
}
Escrever "   Painel das IAs (New API): http://localhost:$(Valor 'PORTA_NEWAPI' '3000')   (só neste computador)"
if ($ips.Count) { Escrever "   IPs deste computador:     $(($ips | ForEach-Object { "$($_.IPAddress) ($($_.InterfaceAlias))" }) -join ', ')" 'DarkGray' }

Escrever ''
Escrever ' Caminho interno (rede do Docker, sem porta no Windows)' 'Cyan'
$urlNewApi = $null
if ($dockerOk -and (Estado 'licit-api') -ne 'não existe') {
  # lê SÓ esta variável do container (as outras têm senhas e não são mostradas)
  $urlNewApi = (docker inspect -f "{{range .Config.Env}}{{println .}}{{end}}" licit-api 2>$null | Where-Object { $_ -match '^NEWAPI_BASE_URL=' } | Select-Object -First 1) -replace '^NEWAPI_BASE_URL=', ''
}
if (-not $urlNewApi) { $urlNewApi = 'http://new-api:3000/v1' }
Escrever "   telas  -> API ............ http://api:3001 (o nginx repassa /api)"
Escrever "   API    -> New API ........ $urlNewApi   (o mesmo painel de http://localhost:$(Valor 'PORTA_NEWAPI' '3000'))"
Escrever '   API    -> leitor de PDF .. http://pdf-worker:8001'
Escrever '   API    -> banco .......... postgres:5432'
Escrever '   API    -> Ollama ......... http://ollama:11434 (rede neural do de-para, bge-m3)'
Escrever '   New API -> Ollama ........ http://ollama:11434 (canal da ia-media, quando for o Qwen local)'
Escrever '   New API -> banco dele .... newapi-db:5432'

# ------------------------------------------------------------------ Token e saldo do New API
# Confere QUAL token a API está usando de verdade (o do container, não só o do .env)
# e pergunta ao New API quanto ainda dá para gastar com ele. Mostra só o fim do token.
Escrever ''
Escrever ' Token do New API (o que a aplicação usa para chamar as IAs)' 'Cyan'
function Fim($t) { if (-not $t) { return '(vazio)' } if ($t.Length -le 8) { return '****' } return '...' + $t.Substring($t.Length - 6) }
$tokenEnv = Valor 'NEWAPI_TOKEN' ''
$tokenContainer = $null
if ($dockerOk -and (Estado 'licit-api') -eq 'ligado') {
  $tokenContainer = (docker inspect -f "{{range .Config.Env}}{{println .}}{{end}}" licit-api 2>$null | Where-Object { $_ -match '^NEWAPI_TOKEN=' } | Select-Object -First 1) -replace '^NEWAPI_TOKEN=', ''
}
Escrever "   No .env:                 $(Fim $tokenEnv)"
Escrever "   No container licit-api:  $(Fim $tokenContainer)"
if ($tokenContainer -and $tokenEnv -and ($tokenContainer.Trim() -ne $tokenEnv.Trim())) {
  $avisos.Add('O token do .env é diferente do que o container licit-api está usando. Rode: docker compose up -d api   (só "restart" não lê o .env de novo)')
}
$tokenTeste = if ($tokenContainer) { $tokenContainer.Trim() } else { $tokenEnv.Trim() }
$portaNA = Valor 'PORTA_NEWAPI' '3000'
if ($tokenTeste -and (Estado 'licit-new-api') -eq 'ligado') {
  $cab = @{ Authorization = "Bearer $tokenTeste" }
  try {
    $sub = Invoke-RestMethod -Uri "http://localhost:$portaNA/v1/dashboard/billing/subscription" -Headers $cab -TimeoutSec 8 -ErrorAction Stop
    $uso = Invoke-RestMethod -Uri "http://localhost:$portaNA/v1/dashboard/billing/usage" -Headers $cab -TimeoutSec 8 -ErrorAction Stop
    $limite = [double]$sub.hard_limit_usd
    $usado = [double]$uso.total_usage / 100
    $resta = $limite - $usado
    Escrever ("   Limite deste token:      US$ {0:N4}" -f $limite)
    Escrever ("   Já usado:                US$ {0:N4}" -f $usado)
    $cor = if ($resta -lt 0.5) { 'Yellow' } else { 'Green' }
    Escrever ("   Disponível (aprox.):     US$ {0:N4}" -f $resta) $cor
    if ($resta -lt 0.5) {
      $avisos.Add('Pouco saldo no New API para este token. No painel (http://localhost:' + $portaNA + '): Tokens > editar o token que termina em ' + (Fim $tokenTeste) + ' > Cota ilimitada; e Usuários > seu usuário > aumentar a Cota.')
    }
  } catch {
    $codigo = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'sem resposta' }
    Escrever "   Não consegui consultar o saldo (HTTP $codigo)." 'Yellow'
    if ($codigo -eq 401) { $avisos.Add('O New API recusou o token (HTTP 401): ele não existe, foi apagado ou está desativado. Crie outro em Tokens e coloque no NEWAPI_TOKEN do .env; depois: docker compose up -d api') }
  }
} elseif (-not $tokenTeste) {
  $avisos.Add('NEWAPI_TOKEN está vazio no .env.')
}

# Firewall da porta das telas (só importa quando está aberta para a rede)
if ($enderecoWeb -eq '0.0.0.0') {
  $regra = Get-NetFirewallRule -DisplayName "Licitacoes SP Aguas - porta $portaWeb" -ErrorAction SilentlyContinue
  if ($regra -and ($regra | Where-Object { $_.Enabled -eq 'True' })) { Escrever "   Firewall: porta $portaWeb liberada (regra 'Licitacoes SP Aguas - porta $portaWeb')." 'Green' }
  else { $avisos.Add("Firewall: não achei a regra da porta $portaWeb. Rode o publicar-na-rede.ps1 como administrador.") }
}

Escrever ''
if ($avisos.Count) {
  Escrever ' Atenção' 'Yellow'
  foreach ($a in $avisos) { Escrever "   - $a" 'Yellow' }
} else {
  Escrever ' Tudo certo: nenhuma porta em conflito e todos os serviços responderam.' 'Green'
}

if ($Salvar) {
  New-Item -ItemType Directory -Force -Path docs | Out-Null
  $arquivo = Join-Path $PSScriptRoot 'docs\mapa-de-portas.txt'
  [System.IO.File]::WriteAllLines($arquivo, [string[]]$linhasTexto, (New-Object System.Text.UTF8Encoding $true))
  Write-Host ""
  Write-Host "Mapa salvo em $arquivo" -ForegroundColor Green
}
