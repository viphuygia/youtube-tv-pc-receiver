# Windows PowerShell. Inspect the compiled input events without sending any keys.
$ErrorActionPreference='Stop'
$path=(Resolve-Path "$PSScriptRoot\..\bin\TVScreen.exe").Path
$type=[Reflection.Assembly]::LoadFile($path).GetType('TVScreen')
$method=$type.GetMethod('KeyEvents',[Reflection.BindingFlags]'NonPublic,Static')
$sample='Vi'+[char]0x1ec7+'t '+[char]::ConvertFromUtf32(0x1f33f)
$encoded=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($sample))
$events=$method.Invoke($null,@("text $encoded"))
if($events.Length -ne 2*$sample.Length){throw 'Incorrect Unicode event count'}
if([Runtime.InteropServices.Marshal]::SizeOf($events[0]) -ne 40){throw 'Incorrect x64 INPUT layout'}
for($i=0;$i -lt $events.Length;$i++){
  $key=$events[$i].data.key
  if($events[$i].type -ne 1 -or $key.vk -ne 0 -or $key.scan -ne [int]$sample[$i -shr 1] -or $key.flags -ne (4+2*($i%2))){throw "Unicode event $i"}
}
$codes=@{Left=37;Right=39;Up=38;Down=40;Escape=27;Tab=9;Space=32;Backspace=8;Enter=13}
foreach($name in $codes.Keys){
  $pair=$method.Invoke($null,@("key $name"))
  $flag=[int]($codes[$name] -ge 37)
  if($pair.Length -ne 2 -or $pair[0].data.key.vk -ne $codes[$name] -or $pair[1].data.key.vk -ne $codes[$name] -or $pair[0].data.key.flags -ne $flag -or $pair[1].data.key.flags -ne ($flag+2)){throw $name}
}
if($null -ne $method.Invoke($null,@('key Alt'))){throw 'Unknown key accepted'}
'Keyboard event checks passed'
