# Back up the production scheduler data, restore it into a scratch SQLite file
# and check that every student reads back identically. Needs DSA_DATABASE_URL
# (the dsa_scheduler connection string) in this PowerShell session.
# The backup file holds student data: it is written outside the repository.
$ErrorActionPreference = 'Stop'
if (-not $env:DSA_DATABASE_URL) { throw 'Set $env:DSA_DATABASE_URL to the dsa_scheduler connection string first.' }
$schedulerRoot = Split-Path -Parent $PSScriptRoot
$backupFolder = Join-Path $env:USERPROFILE 'dsa-backups'
New-Item -ItemType Directory -Path $backupFolder -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$backupFile = Join-Path $backupFolder "dsa-$stamp.json"
$scratch = Join-Path ([System.IO.Path]::GetTempPath()) "dsa-restore-drill-$stamp.sqlite3"
$env:PYTHONPATH = Join-Path $schedulerRoot 'src'
python -m dsa_scheduler.backup dump --file $backupFile
if ($LASTEXITCODE -ne 0) { throw 'Backup failed.' }
python -m dsa_scheduler.backup verify --file $backupFile
if ($LASTEXITCODE -ne 0) { throw 'Production does not match the backup just taken.' }
try {
    python -m dsa_scheduler.backup restore --db $scratch --file $backupFile
    if ($LASTEXITCODE -ne 0) { throw 'Restore drill failed: the restored copy does not match.' }
} finally {
    Remove-Item -LiteralPath $scratch, "$scratch-wal", "$scratch-shm" -ErrorAction SilentlyContinue
}
Write-Host "Drill passed. Backup kept at $backupFile"
