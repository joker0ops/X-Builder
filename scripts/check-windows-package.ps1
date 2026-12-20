# Compare the NSIS payload, the directory build and all desktop runs.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$tool = Join-Path $root 'node_modules\electron-winstaller\vendor\7z-x64.exe'
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$installer = Get-Item -LiteralPath (Join-Path $root "release\X-Builder-$version-win-x64.exe")
$build = Join-Path $root 'release\win-unpacked\resources\app.asar'
$expected = (Get-FileHash -LiteralPath $build -Algorithm SHA256).Hash
$reports = @('w01','w02','w03','w04','w05','w06','w07','r1','w08-diagram','w08-data','projects')
$count = 0
foreach ($name in $reports) {
  $record = Get-Content -LiteralPath (Join-Path $root "reports\$name-win32.json") -Encoding UTF8 -Raw | ConvertFrom-Json
  if ($record.result -ne 'passed' -or $record.errors.Count -ne 0 -or $record.appAsarSHA256 -ne $expected) {
    throw "Missing pass or stale package for $name"
  }
  $count += $record.checks.Count
}
$folder = New-Item -ItemType Directory -Path (Join-Path $root ('release\check-' + [Guid]::NewGuid().ToString('N')))
try {
  & $tool e $installer.FullName '$PLUGINSDIR\app-64.7z' "-o$($folder.FullName)" | Out-Null
  if ($LASTEXITCODE -ne 0) {throw 'Cannot read NSIS package'}
  & $tool e (Join-Path $folder.FullName 'app-64.7z') 'resources\app.asar' "-o$($folder.FullName)" | Out-Null
  if ($LASTEXITCODE -ne 0) {throw 'Cannot read app.asar'}
  $actual = (Get-FileHash -LiteralPath (Join-Path $folder.FullName 'app.asar') -Algorithm SHA256).Hash
  if ($actual -ne $expected) {throw 'Installer payload does not match desktop tests'}
  [ordered]@{
    file = $installer.Name
    bytes = $installer.Length
    installerSHA256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
    appAsarSHA256 = $actual
    matchingReports = $reports
    passedChecks = $count
    installed = $false
  } | ConvertTo-Json
} finally {
  foreach ($name in @('app-64.7z','app.asar')) {
    $item = Join-Path $folder.FullName $name
    if (Test-Path -LiteralPath $item -PathType Leaf) { Remove-Item -LiteralPath $item -Force }
  }
  [IO.Directory]::Delete($folder.FullName,$false)
}
