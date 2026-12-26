<#
.SYNOPSIS
  Nexorium Ed Tech - Batch 05-C1-F3 Safe Owner-Side Controlled Promotion Script.
  Validates original file SHA-256 hashes, backs up original files, checks npm
  registry connectivity, copies ONLY the 24 allowlisted files from the verified
  isolated upgraded directory, runs `npm ci`, and validates post-promotion audits.
  Windows PowerShell 5.1 compatible. No --force or --legacy-peer-deps.
#>
param(
  [string]$ProjectDir = "C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech",
  [string]$IsolatedDir = "C:\Users\karti\AppData\Local\Temp\nexorium_dep_remediation_20261227_015837_060a33",
  [string]$ManifestPath = "C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech\docs\delivery\FINAL_UPGRADE_MANIFEST.csv"
)

$ErrorActionPreference = "Stop"

# Reuse safe System.Diagnostics.Process wrapper from prepare-dependency-remediation.ps1
. (Join-Path $ProjectDir "scripts\maintenance\prepare-dependency-remediation.ps1")

Write-Host "=== Nexorium Ed Tech: Controlled Dependency Promotion ==="
if (-not (Test-Path (Join-Path $ProjectDir "package.json"))) { throw "Original project not found: $ProjectDir" }
if (-not (Test-Path (Join-Path $IsolatedDir "package.json"))) { throw "Isolated project not found: $IsolatedDir" }
if (-not (Test-Path $ManifestPath)) { throw "Manifest not found: $ManifestPath" }

$npmCmd = Resolve-NpmCmd
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir = Join-Path $env:TEMP "nexorium_pre_promotion_backup_$ts"
$logDir = Join-Path $env:TEMP "nexorium_promotion_logs_$ts"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

# 1. Verify registry reachable BEFORE modifying original project
Write-Host "`n[1/5] Checking npm registry availability..."
$ping = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("ping", "--fetch-retries=1", "--fetch-timeout=8000") -WorkingDirectory $ProjectDir -StdOutPath (Join-Path $logDir "ping.out.log") -StdErrPath (Join-Path $logDir "ping.err.log") -AllowNonZeroExit
if ($ping.ExitCode -ne 0) {
  throw "npm registry unreachable (exit $($ping.ExitCode)). Original project was NOT modified."
}

# 2. Validate every manifest hash against original & candidate BEFORE copying
Write-Host "`n[2/5] Validating SHA-256 hashes for all allowlisted files..."
$rows = Import-Csv -Path $ManifestPath
foreach ($row in $rows) {
  $oPath = Join-Path $ProjectDir $row.relative_path
  $iPath = Join-Path $IsolatedDir $row.relative_path
  if (-not (Test-Path $oPath)) { throw "Missing original file: $oPath" }
  if (-not (Test-Path $iPath)) { throw "Missing candidate file: $iPath" }
  $curOrigHash = (Get-FileHash -Algorithm SHA256 -Path $oPath).Hash
  $curCandHash = (Get-FileHash -Algorithm SHA256 -Path $iPath).Hash
  if ($curOrigHash -ne $row.original_sha256) {
    throw "Concurrent modification detected on $($row.relative_path). Aborting without changes."
  }
  if ($curCandHash -ne $row.candidate_sha256) {
    throw "Candidate hash mismatch on $($row.relative_path). Aborting without changes."
  }
}
Write-Host "All $($rows.Count) manifest hashes verified."

# 3. Back up and copy allowlisted files
Write-Host "`n[3/5] Backing up to $backupDir and copying $($rows.Count) files..."
foreach ($row in $rows) {
  $oPath = Join-Path $ProjectDir $row.relative_path
  $iPath = Join-Path $IsolatedDir $row.relative_path
  $bPath = Join-Path $backupDir $row.relative_path
  $bParent = Split-Path -Parent $bPath
  if (-not (Test-Path $bParent)) { New-Item -ItemType Directory -Path $bParent -Force | Out-Null }
  Copy-Item -Path $oPath -Destination $bPath -Force
  Copy-Item -Path $iPath -Destination $oPath -Force
}

# 4. Run npm ci & verify
Write-Host "`n[4/5] Running npm ci in original project..."
try {
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("ci") -WorkingDirectory $ProjectDir -StdOutPath (Join-Path $logDir "npm-ci.out.log") -StdErrPath (Join-Path $logDir "npm-ci.err.log") | Out-Null
} catch {
  Write-Host "npm ci failed! Restoring original files from $backupDir..." -ForegroundColor Red
  foreach ($row in $rows) {
    Copy-Item -Path (Join-Path $backupDir $row.relative_path) -Destination (Join-Path $ProjectDir $row.relative_path) -Force
  }
  throw
}

# 5. Post-promotion audits
Write-Host "`n[5/5] Running post-promotion npm audits..."
$aFull = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--json") -WorkingDirectory $ProjectDir -StdOutPath (Join-Path $logDir "audit-full.json") -StdErrPath (Join-Path $logDir "audit-full.err.log") -AllowNonZeroExit
$aProd = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--omit=dev", "--json") -WorkingDirectory $ProjectDir -StdOutPath (Join-Path $logDir "audit-prod.json") -StdErrPath (Join-Path $logDir "audit-prod.err.log") -AllowNonZeroExit

Write-Host "`n=== PROMOTION COMPLETE ==="
Write-Host "Backup directory: $backupDir"
Write-Host "Logs directory:   $logDir"
Write-Host "Audit exits: full=$($aFull.ExitCode) (valid=$(Test-ValidNpmAuditJson $aFull.StdOutPath)) | prod=$($aProd.ExitCode) (valid=$(Test-ValidNpmAuditJson $aProd.StdOutPath))"
Write-Host "Next: run npm run typecheck, npm run lint, npm test, npm run build, npm run test:e2e -- --workers=2"
