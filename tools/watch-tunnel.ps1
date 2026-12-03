# 看住同桌（party-games）的临时隧道：挂了就重启，并把新地址写到 tmp\tunnel-url.txt
# 参考 steam-price 的写法：只管理自己这条隧道（记 PID），服务端口没在听就直接退出。
$ErrorActionPreference = 'SilentlyContinue'
$root = 'C:\Users\hank_\.openclaw\workspace\main\projects\party-games'
$stateFile = Join-Path $root 'tmp\tunnel-url.txt'
$logFile = Join-Path $root 'tmp\cf-auto.log'
$pidFile = Join-Path $root 'tmp\cf-auto.pid'
$cf = 'C:\Users\hank_\bin\cloudflared.exe'
$port = 3200

function Test-Url($u) {
  if (-not $u) { return $false }
  try {
    $r = Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 15
    return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
  } catch { return $false }
}

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) { Write-Output "skip: port $port not listening"; exit 0 }

$url = if (Test-Path $stateFile) { (Get-Content $stateFile -Raw).Trim() } else { '' }
if (Test-Url $url) { Write-Output "ok: $url"; exit 0 }

if (Test-Path $pidFile) {
  $oldPid = (Get-Content $pidFile -Raw).Trim()
  if ($oldPid) {
    $proc = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -eq 'cloudflared') { Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2
Remove-Item $logFile -Force -ErrorAction SilentlyContinue

$proc = Start-Process -FilePath $cf -ArgumentList 'tunnel','--url',("http://127.0.0.1:$port"),'--no-autoupdate','--logfile',$logFile,'--loglevel','info' -WindowStyle Hidden -PassThru
if ($proc) { Set-Content -Path $pidFile -Value $proc.Id -Encoding UTF8 }

$newUrl = ''
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  if (Test-Path $logFile) {
    $m = Select-String -Path $logFile -Pattern 'https://[a-z0-9\-]+\.trycloudflare\.com' | Select-Object -Last 1
    if ($m) {
      $newUrl = [regex]::Match($m.Line, 'https://[a-z0-9\-]+\.trycloudflare\.com').Value
      if (Test-Url $newUrl) { break }
    }
  }
}
if ($newUrl -and (Test-Url $newUrl)) {
  Set-Content -Path $stateFile -Value $newUrl -Encoding UTF8
  Write-Output "restarted: $newUrl"
} else {
  Write-Output "failed to restart"
  exit 1
}
