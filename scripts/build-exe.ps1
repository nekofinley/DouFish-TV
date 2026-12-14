$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

Write-Host "[1/3] Building frontend bundle..."
pnpm run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }

$WebDist = Join-Path $Root "desktop\webdist"
if (Test-Path $WebDist) {
  Remove-Item $WebDist -Recurse -Force
}
Copy-Item -Path (Join-Path $Root "dist") -Destination $WebDist -Recurse -Force

$ReleaseDir = Join-Path $Root "release"
if (-not (Test-Path $ReleaseDir)) {
  New-Item -ItemType Directory -Path $ReleaseDir | Out-Null
}
$OutExe = Join-Path $ReleaseDir "DouFish.exe"

Write-Host "[2/3] Tidying Go dependencies..."
$env:GOPROXY = "https://goproxy.cn,direct"
Push-Location (Join-Path $Root "desktop")
try {
  go mod tidy
  if ($LASTEXITCODE -ne 0) { throw "go mod tidy failed" }

  Write-Host "[3/3] Compiling standalone DouFish.exe..."
  go build -ldflags="-H windowsgui -s -w" -o $OutExe .
  if ($LASTEXITCODE -ne 0) { throw "go build failed" }
} finally {
  Pop-Location
}

$SizeMB = [math]::Round((Get-Item $OutExe).Length / 1MB, 2)
Write-Host "Built successfully: $OutExe ($SizeMB MB)"
