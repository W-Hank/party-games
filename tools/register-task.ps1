$ErrorActionPreference = 'Stop'
$name = 'OpenClaw-PartyGames-TunnelWatch'
$vbs = 'C:\Users\hank_\.openclaw\workspace\main\projects\party-games\tools\run-watch-hidden.vbs'

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $vbs + '"')
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 10) `
  -RepetitionDuration ((New-TimeSpan -Days 3650))

$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
}

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Party games tunnel watchdog (hidden)' | Out-Null

$t = Get-ScheduledTask -TaskName $name
"registered: " + $t.TaskName + " / " + $t.State
(Get-ScheduledTaskInfo -TaskName $name).NextRunTime
