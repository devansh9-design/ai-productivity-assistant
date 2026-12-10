# Public metadata only. Run from the scheduler directory; no credentials needed.
$ErrorActionPreference = 'Stop'
$schedulerRoot = Split-Path -Parent $PSScriptRoot
$sourceRevision = '81f5c9e681bbcc6d334a17fc7d8666c9a039d7a8'
$sourceBase = "https://huggingface.co/datasets/kaysss/leetcode-problem-set/resolve/$sourceRevision"
$rawFolder = Join-Path $schedulerRoot 'data/raw'
New-Item -ItemType Directory -Path $rawFolder -Force | Out-Null
$rawFile = Join-Path $rawFolder 'leetcode.csv'
Invoke-WebRequest -Uri "$sourceBase/data.csv" -OutFile $rawFile
$sourceHash = (Get-FileHash -LiteralPath $rawFile -Algorithm SHA256).Hash.ToLowerInvariant()
if ($sourceHash -ne 'ad3828cb457962a0aa63553cdaf07240f671074ecc95542035be6fe91604dfef') {
    throw 'Downloaded dataset checksum does not match the reviewed revision.'
}
$env:PYTHONPATH = Join-Path $schedulerRoot 'src'
python -m dsa_scheduler.catalogue $rawFile --retrieved-at (Get-Date -Format 'yyyy-MM-dd') --output (Join-Path $schedulerRoot 'data/leetcode-catalogue.json')
if ($LASTEXITCODE -ne 0) { throw 'Catalogue validation failed.' }
