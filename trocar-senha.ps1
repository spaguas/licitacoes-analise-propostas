<#
  Troca a senha de UM usuário (sem apagar ninguém) — para quando ninguém consegue entrar.
  Uso (na pasta do projeto, com o sistema ligado):
    powershell -ExecutionPolicy Bypass -File .\trocar-senha.ps1
  Mostra os usuários cadastrados, pergunta o e-mail e a nova senha (sem aparecer na tela)
  e grava o hash da senha direto no banco. Também libera o bloqueio por tentativas erradas.
#>
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot

Write-Host ""
Write-Host "Usuários cadastrados:" -ForegroundColor Cyan
docker compose exec -T postgres psql -U licitacoes -d licitacoes -c "SELECT email, perfil, ativo FROM usuarios ORDER BY perfil, email;"
if ($LASTEXITCODE -ne 0) { Write-Host "Não consegui ler o banco. O sistema está ligado? Rode: docker compose up -d" -ForegroundColor Red; exit 1 }

$padrao = ((Get-Content .env -Encoding UTF8 | Where-Object { $_ -match '^ADMIN_EMAIL=' }) -replace '^ADMIN_EMAIL=', '').Trim()
$email = Read-Host "E-mail do usuário que vai ter a senha trocada [$padrao]"
if ([string]::IsNullOrWhiteSpace($email)) { $email = $padrao }

# Lê a senha de forma confiável em qualquer versão do PowerShell (o método antigo lia só o 1º caractere em alguns PCs)
function TextoDe($seguro) { return ([System.Net.NetworkCredential]::new('', $seguro)).Password }
$mostrar = (Read-Host "Mostrar a senha enquanto digita? (s/N)") -match '^[sS]'
Write-Host "Regras: 8 caracteres ou mais, com letras e números, sem aspas (`")." -ForegroundColor DarkGray
do {
  if ($mostrar) {
    $a = Read-Host "Nova senha"
    $b = Read-Host "Repita a nova senha"
  } else {
    $a = TextoDe (Read-Host "Nova senha (não aparece na tela)" -AsSecureString)
    $b = TextoDe (Read-Host "Repita a nova senha" -AsSecureString)
  }
  $motivo = if ($a -cne $b) { "As duas senhas digitadas são diferentes." }
    elseif ($a.Length -lt 8) { "A senha tem $($a.Length) caractere(s); precisa de pelo menos 8." }
    elseif ($a -notmatch '[A-Za-z]') { "Falta pelo menos uma letra." }
    elseif ($a -notmatch '\d') { "Falta pelo menos um número." }
    elseif ($a.Contains('"')) { "Não use aspas (`") na senha." }
    else { $null }
  if ($motivo) { Write-Host "$motivo Tente de novo (ou Ctrl+C para sair)." -ForegroundColor Yellow }
} while ($motivo)

# O hash é calculado dentro do container da API (scrypt + sal, igual ao sistema). A senha vai por variável de ambiente.
$js = "const c=require('crypto');const {Client}=require('pg');const sal=c.randomBytes(16).toString('hex');" +
      "const h=sal+':'+c.scryptSync(process.env.NOVA_SENHA,sal,64).toString('hex');" +
      "const db=new Client({connectionString:process.env.DATABASE_URL});" +
      "db.connect().then(()=>db.query('UPDATE usuarios SET senha_hash=`$1, trocar_senha=false, ativo=true WHERE lower(email)=lower(`$2) RETURNING email',[h,process.env.EMAIL_ALVO]))" +
      ".then(r=>{console.log(r.rowCount?'OK: senha trocada para '+r.rows[0].email:'ERRO: e-mail nao encontrado');process.exitCode=r.rowCount?0:2;return db.end();})" +
      ".catch(e=>{console.error('ERRO: '+e.message);process.exitCode=1;});"
docker compose exec -T -e "NOVA_SENHA=$a" -e "EMAIL_ALVO=$email" api node -e $js
$resultado = $LASTEXITCODE
$a = $null; $b = $null

if ($resultado -eq 0) {
  Write-Host "Reiniciando a API para liberar o bloqueio de tentativas..." -ForegroundColor Cyan
  docker compose restart api | Out-Null
  Start-Sleep -Seconds 10
  Write-Host ""
  Write-Host "Pronto. Entre em http://localhost:8080 com $email e a nova senha." -ForegroundColor Green
} elseif ($resultado -eq 2) {
  Write-Host "Esse e-mail não está na lista de usuários acima. Rode de novo e use um dos e-mails listados." -ForegroundColor Yellow
} else {
  Write-Host "Não foi possível trocar a senha. Copie a mensagem acima e me mande." -ForegroundColor Red
}
