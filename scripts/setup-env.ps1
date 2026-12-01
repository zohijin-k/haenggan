# .env를 만든다. 이미 있으면 덮어쓰지 않는다. (Windows PowerShell)
# 사용법: powershell -ExecutionPolicy Bypass -File scripts/setup-env.ps1 [-Https]
param([switch]$Https)
$ErrorActionPreference = "Stop"

Set-Location (Join-Path $PSScriptRoot "..")

if (Test-Path ".env") {
  Write-Error ".env가 이미 있어요. 다시 만들려면 지우고 실행하세요."
  exit 1
}

function New-RandomHex([int]$bytes) {
  $buf = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
  return -join ($buf | ForEach-Object { $_.ToString("x2") })
}

$cookieSecure = if ($Https) { "true" } else { "false" }
$dbPassword = New-RandomHex 24
$dbPort = 5432
$secret = New-RandomHex 32

$lines = @(
  "POSTGRES_USER=haenggan",
  "POSTGRES_PASSWORD=$dbPassword",
  "POSTGRES_DB=haenggan",
  "DATABASE_URL=postgres://haenggan:$dbPassword@localhost:$dbPort/haenggan",
  "SESSION_SECRET=$secret",
  "COOKIE_SECURE=$cookieSecure",
  "WEB_PORT=3000",
  "DB_PORT=$dbPort",
  "UPLOAD_DIR=./data/uploads",
  "TRUST_PROXY=false",
  "SEED_HOST_EMAIL=host@haenggan.test",
  "SEED_HOST_PASSWORD=$(New-RandomHex 8)",
  "SEED_MEMBER_EMAIL=member@haenggan.test",
  "SEED_MEMBER_PASSWORD=$(New-RandomHex 8)"
)
# BOM 없는 UTF-8로 써야 docker compose가 첫 줄을 제대로 읽는다.
[System.IO.File]::WriteAllLines((Join-Path (Get-Location) ".env"), $lines, (New-Object System.Text.UTF8Encoding $false))

Write-Output ".env를 만들었어요 (COOKIE_SECURE=$cookieSecure)."
