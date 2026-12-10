param([Parameter(Mandatory=$true)][string]$AppRoot)
$ErrorActionPreference='Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or !(Test-Path C:\Runner\recipe.json)) {throw 'Run only in the configured build Sandbox.'}
$pin=Get-Content (Join-Path $PSScriptRoot 'ffmpeg.json') -Raw | ConvertFrom-Json
$zip='C:\Build\ffmpeg-pinned.zip'
Invoke-WebRequest $pin.url -OutFile $zip -UseBasicParsing
if ((Get-FileHash $zip).Hash -ne $pin.sha256) {throw 'FFmpeg checksum mismatch'}
Expand-Archive $zip C:\Build\ffmpeg-pinned
$source=Get-ChildItem C:\Build\ffmpeg-pinned -Directory | Select-Object -First 1
$dest=Join-Path $AppRoot 'tools'
New-Item -ItemType Directory $dest -Force | Out-Null
Copy-Item (Join-Path $source.FullName 'bin\ffmpeg.exe') $dest
foreach($name in @('LICENSE','README.txt')) {if(Test-Path (Join-Path $source.FullName $name)){Copy-Item (Join-Path $source.FullName $name) $dest}}
Copy-Item (Join-Path $PSScriptRoot 'ffmpeg.json') $dest
