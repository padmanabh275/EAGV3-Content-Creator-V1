# Content Creator Helper API — always use torch_env (see README.md)
# Optional: $env:CCH_BIND = "::" then run this script if http://localhost:3847 fails (IPv6).
Set-Location $PSScriptRoot
$bind = $env:CCH_BIND
if (-not $bind) { $bind = "127.0.0.1" }
Write-Host "Listening on ${bind}:3847"
Write-Host "API: http://127.0.0.1:3847/   Web UI: http://127.0.0.1:3847/app/"
Write-Host 'If only "localhost" works for you, set $env:CCH_BIND = "::" before running. Restart after web npm run build.'
conda activate torch_env
python -m uvicorn app.main:app --host $bind --port 3847 --reload
