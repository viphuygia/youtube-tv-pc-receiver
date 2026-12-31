# Interactive Windows smoke test. Only target a unique, auto-expiring test message box.
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
$name="TVPC_Test_$([guid]::NewGuid().ToString('N')).exe - Application Error"
  $code="(New-Object -ComObject WScript.Shell).Popup('TV PC test only',20,'$name',0)"
  $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code))
  $p=Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -EncodedCommand $encoded" -PassThru
  Start-Sleep -Seconds 3
  $rows=(.\bin\TvWindowManager.exe windows | ConvertFrom-Json).rows
  $item=$rows | Where-Object title -EQ $name
  if(!$item.dialog -or !$item.key){throw 'test popup missing'}
  $result=.\bin\TvWindowManager.exe close-window $item.key | ConvertFrom-Json
  if(!$result.sent -or !$p.WaitForExit(4000)){throw 'test failed'}
  if((.\bin\TvWindowManager.exe close-window $item.key | ConvertFrom-Json).sent){throw 'stale'}
  'Native test dialog detected and dismissed. Stale target rejected.'
} finally {
  Pop-Location
}
