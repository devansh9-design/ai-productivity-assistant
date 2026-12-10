# Fetch only the reviewed manifest URLs. Changed bytes fail checksum validation.
$ErrorActionPreference = 'Stop'
$schedulerRoot = Split-Path -Parent $PSScriptRoot
$sourceManifest = Get-Content -Raw -LiteralPath (Join-Path $schedulerRoot 'data/sheet-sources.json') | ConvertFrom-Json
$rawFolder = Join-Path $schedulerRoot 'data/raw/sheets'
New-Item -ItemType Directory -Path $rawFolder -Force | Out-Null
foreach ($sourceEntry in $sourceManifest.PSObject.Properties) {
    foreach ($sourceFile in $sourceEntry.Value.files) {
        $destinationFile = Join-Path $rawFolder $sourceFile.path
        if (-not (Test-Path -LiteralPath $destinationFile)) {
            if ($sourceEntry.Value.snapshot_file) {
                $snapshotFile = Join-Path (Join-Path $schedulerRoot 'data') $sourceEntry.Value.snapshot_file
                python -c "import gzip,sys; from pathlib import Path; Path(sys.argv[2]).write_bytes(gzip.decompress(Path(sys.argv[1]).read_bytes()))" $snapshotFile $destinationFile
                if ($LASTEXITCODE -ne 0) { throw 'Source snapshot extraction failed.' }
            } else {
                Invoke-WebRequest -Uri $sourceFile.url -OutFile $destinationFile
            }
        }
        $fileHash = (Get-FileHash -LiteralPath $destinationFile -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($fileHash -ne $sourceFile.sha256) {
            throw "Source bytes changed: $($sourceFile.path). Review a new source version; do not overwrite the manifest automatically."
        }
    }
}
$env:PYTHONPATH = Join-Path $schedulerRoot 'src'
python -m dsa_scheduler.sheets --raw $rawFolder --manifest (Join-Path $schedulerRoot 'data/sheet-sources.json') --catalogue (Join-Path $schedulerRoot 'data/leetcode-catalogue.json') --access-rules (Join-Path $schedulerRoot 'data/access-rules.json') --reviews (Join-Path $schedulerRoot 'data/source-reviews.json') --output (Join-Path $schedulerRoot 'data/sheets')
if ($LASTEXITCODE -ne 0) { throw 'Sheet import failed.' }
