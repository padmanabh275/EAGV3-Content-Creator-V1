# Build extension + web dashboard (Python server has no compile step).
$root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $root "extension")
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Set-Location (Join-Path $root "web")
npm install
npm run build
exit $LASTEXITCODE
