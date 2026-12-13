$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if (-not (Test-Path "$Root\node_modules")) {
  Write-Host "Installing dependencies..."
  pnpm install
}

if (-not (Test-Path "$Root\dist\index.html")) {
  Write-Host "Building frontend bundle..."
  pnpm run build
}

$Port = 3456
$BaseUrl = "http://127.0.0.1:$Port"

# Start backend server in background if port is not already listening
$Listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
$ServerProc = $null
if (-not $Listening) {
  Write-Host "Starting DouFish server on $BaseUrl ..."
  $ServerProc = Start-Process -FilePath "npx.cmd" -ArgumentList "tsx", "server/index.ts" -WorkingDirectory $Root -WindowStyle Hidden -PassThru
  $Ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    try {
      $resp = Invoke-WebRequest -Uri "$BaseUrl/api/categories" -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) {
        $Ready = $true
        break
      }
    } catch {}
  }
  if (-not $Ready) {
    Write-Warning "Server did not respond in time, opening URL anyway."
  }
}

$BrowserCandidates = @(
  "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$Browser = $BrowserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($Browser) {
  Write-Host "Launching DouFish desktop window..."
  Start-Process -FilePath $Browser -ArgumentList "--app=$BaseUrl", "--window-size=1360,840" -Wait
  if ($ServerProc -and -not $ServerProc.HasExited) {
    Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
  }
} else {
  Start-Process $BaseUrl
}
