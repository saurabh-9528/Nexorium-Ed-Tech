<#
.SYNOPSIS
  Nexorium Ed Tech - Batch 05-C1-F1 Owner-Side Controlled Dependency Remediation Helper.
  Runs strictly inside a fresh uniquely named isolated temporary copy.
  Never modifies the original project or deletes previous diagnostic directories.
  Windows PowerShell 5.1 compatible. No --force or --legacy-peer-deps.

  Uses System.Diagnostics.Process with concurrent async stdout/stderr capture so
  native stderr warnings (e.g. `npm warn deprecated ...`) never trigger
  PowerShell 5.1 NativeCommandError terminating errors.
#>
param(
  [string]$ProjectDir = (Get-Location).Path,
  [string]$NextVersion = "16.5.3",
  [string]$EslintConfigNextVersion = "16.5.3",
  [string]$ZodVersion = "4.6.7",
  [string]$VitestVersion = "5.1.2"
)

$ErrorActionPreference = "Stop"

function ConvertTo-WindowsArg {
  param([string]$Value)
  if ($null -eq $Value) { return '""' }
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  $escaped = $Value -replace '(\\*)"', '$1$1\"'
  $escaped = $escaped -replace '(\\+)$', '$1$1'
  return '"' + $escaped + '"'
}

function Invoke-NativeCommand {
  param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string[]]$Arguments = @(),
    [string]$WorkingDirectory = (Get-Location).Path,
    [Parameter(Mandatory = $true)][string]$StdOutPath,
    [Parameter(Mandatory = $true)][string]$StdErrPath,
    [switch]$AllowNonZeroExit
  )

  $stdOutParent = Split-Path -Parent $StdOutPath
  $stdErrParent = Split-Path -Parent $StdErrPath
  if ($stdOutParent -and -not (Test-Path $stdOutParent)) { New-Item -ItemType Directory -Path $stdOutParent -Force | Out-Null }
  if ($stdErrParent -and -not (Test-Path $stdErrParent)) { New-Item -ItemType Directory -Path $stdErrParent -Force | Out-Null }

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $FilePath
  $psi.Arguments = (($Arguments | ForEach-Object { ConvertTo-WindowsArg $_ }) -join " ")
  $psi.WorkingDirectory = $WorkingDirectory
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi

  try {
    $started = $proc.Start()
    if (-not $started) {
      throw "Failed to start process: $FilePath"
    }

    # Read stdout and stderr concurrently to prevent pipe deadlocks on large output.
    $stdOutTask = $proc.StandardOutput.ReadToEndAsync()
    $stdErrTask = $proc.StandardError.ReadToEndAsync()

    $proc.WaitForExit()
    [System.Threading.Tasks.Task]::WaitAll(@($stdOutTask, $stdErrTask))

    $stdOutText = $stdOutTask.Result
    $stdErrText = $stdErrTask.Result
    $exitCode = [int]$proc.ExitCode
  } finally {
    $proc.Dispose()
  }

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($StdOutPath, $stdOutText, $utf8NoBom)
  [System.IO.File]::WriteAllText($StdErrPath, $stdErrText, $utf8NoBom)

  if (-not $AllowNonZeroExit -and $exitCode -ne 0) {
    Write-Host "COMMAND FAILED (exit code $exitCode): $FilePath $($psi.Arguments)" -ForegroundColor Red
    Write-Host "  stdout log: $StdOutPath" -ForegroundColor Red
    Write-Host "  stderr log: $StdErrPath" -ForegroundColor Red
    throw "Native command failed with exit code $exitCode. Inspect logs: $StdErrPath"
  }

  return [PSCustomObject]@{
    ExitCode   = $exitCode
    StdOutPath = $StdOutPath
    StdErrPath = $StdErrPath
    StdOutLen  = $stdOutText.Length
    StdErrLen  = $stdErrText.Length
  }
}

function Test-ValidNpmAuditJson {
  param([string]$JsonPath)
  if (-not (Test-Path $JsonPath)) { return $false }
  $raw = [System.IO.File]::ReadAllText($JsonPath, [System.Text.Encoding]::UTF8).Trim()
  if (-not $raw) { return $false }
  try {
    $parsed = $raw | ConvertFrom-Json
    if ($null -ne $parsed.error -and $null -eq $parsed.vulnerabilities -and $null -eq $parsed.auditReportVersion) {
      return $false
    }
    return ($null -ne $parsed.auditReportVersion -or $null -ne $parsed.metadata -or $null -ne $parsed.vulnerabilities)
  } catch {
    return $false
  }
}

function Resolve-NpmCmd {
  $cmd = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = Get-Command "npm" -ErrorAction SilentlyContinue
  if ($fallback -and $fallback.Source.ToLowerInvariant().EndsWith(".cmd")) { return $fallback.Source }
  throw "Could not locate npm.cmd on PATH."
}

# Only run remediation workflow when not dot-sourced for unit testing helpers
if ($MyInvocation.InvocationName -ne '.') {
  Write-Host "=== Nexorium Ed Tech: Controlled Dependency Remediation (Batch 05-C1-F1) ==="
  if (-not (Test-Path (Join-Path $ProjectDir "package.json"))) {
    throw "package.json not found in ProjectDir: $ProjectDir"
  }

  $npmCmd = Resolve-NpmCmd
  Write-Host "Project directory: $ProjectDir"
  Write-Host "npm executable:    $npmCmd"
  $nodeVer = & node -v
  $npmVer = & $npmCmd -v
  Write-Host "Node: $nodeVer | npm: $npmVer"

  # Fresh uniquely named isolated directory (never deletes previous runs)
  $timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
  $suffix = [System.Guid]::NewGuid().ToString("N").Substring(0, 6)
  $isoDir = Join-Path $env:TEMP "nexorium_dep_remediation_${timestamp}_${suffix}"
  New-Item -ItemType Directory -Path $isoDir -Force | Out-Null
  $logDir = Join-Path $isoDir "_dep_remediation_logs"
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null

  # 1. Verify npm registry connectivity
  Write-Host "`n[1/7] Checking npm registry availability..."
  $pingRes = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("ping", "--fetch-retries=1", "--fetch-timeout=8000") -WorkingDirectory $ProjectDir -StdOutPath (Join-Path $logDir "ping.out.log") -StdErrPath (Join-Path $logDir "ping.err.log") -AllowNonZeroExit
  if ($pingRes.ExitCode -ne 0) {
    throw "npm registry is unreachable (exit $($pingRes.ExitCode)). See $($pingRes.StdErrPath)"
  }
  Write-Host "Registry reachable."

  # 2. Create isolated copy (excluding node_modules, .next, .git, .env*, generated reports)
  Write-Host "`n[2/7] Creating isolated working copy at: $isoDir"
  $excludeDirs = @("node_modules", ".next", ".git", "playwright-report", "test-results")
  $excludeFiles = @(".env", ".env.local", ".env.development.local", ".env.test.local", ".env.production.local", "debug.log")
  $robocopyArgs = @($ProjectDir, $isoDir, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NC", "/NS", "/NP", "/XD") + $excludeDirs + @("/XF") + $excludeFiles
  & robocopy @robocopyArgs | Out-Null
  if ($LASTEXITCODE -ge 8) {
    throw "robocopy failed with exit code $LASTEXITCODE"
  }

  # 3. Baseline audit
  Write-Host "`n[3/7] Capturing baseline npm audit..."
  $bFull = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "audit-before-full.json") -StdErrPath (Join-Path $logDir "audit-before-full.err.log") -AllowNonZeroExit
  $bProd = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--omit=dev", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "audit-before-prod.json") -StdErrPath (Join-Path $logDir "audit-before-prod.err.log") -AllowNonZeroExit
  if (-not (Test-ValidNpmAuditJson $bFull.StdOutPath)) {
    throw "Baseline full npm audit did not return a valid audit JSON report (exit $($bFull.ExitCode)). See $($bFull.StdErrPath)"
  }
  if (-not (Test-ValidNpmAuditJson $bProd.StdOutPath)) {
    throw "Baseline prod npm audit did not return a valid audit JSON report (exit $($bProd.ExitCode)). See $($bProd.StdErrPath)"
  }
  Write-Host "Baseline audits valid (exit codes: full=$($bFull.ExitCode), prod=$($bProd.ExitCode))."

  # 4. Inspect candidate versions
  Write-Host "`n[4/7] Verifying candidate package versions and engines..."
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("view", "next@$NextVersion", "version", "engines", "peerDependencies", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "meta-next.json") -StdErrPath (Join-Path $logDir "meta-next.err.log") | Out-Null
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("view", "eslint-config-next@$EslintConfigNextVersion", "version", "engines", "peerDependencies", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "meta-eslint-config-next.json") -StdErrPath (Join-Path $logDir "meta-eslint-config-next.err.log") | Out-Null
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("view", "zod@$ZodVersion", "version", "engines", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "meta-zod.json") -StdErrPath (Join-Path $logDir "meta-zod.err.log") | Out-Null
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("view", "vitest@$VitestVersion", "version", "engines", "peerDependencies", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "meta-vitest.json") -StdErrPath (Join-Path $logDir "meta-vitest.err.log") | Out-Null
  Write-Host "All candidate versions verified on registry."

  # 5. Controlled installation (no --force, no --legacy-peer-deps; stderr warnings do NOT fail)
  Write-Host "`n[5/7] Installing controlled candidate versions in isolated copy..."
  $pInstall = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("install", "next@$NextVersion", "zod@$ZodVersion", "--save-exact") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "install-prod.out.log") -StdErrPath (Join-Path $logDir "install-prod.err.log")
  Write-Host "  Prod install succeeded (exit $($pInstall.ExitCode); warnings logged to install-prod.err.log)."

  $dInstall = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("install", "-D", "eslint-config-next@$EslintConfigNextVersion", "vitest@$VitestVersion", "--save-exact") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "install-dev.out.log") -StdErrPath (Join-Path $logDir "install-dev.err.log")
  Write-Host "  Dev install succeeded (exit $($dInstall.ExitCode); warnings logged to install-dev.err.log)."

  # 6. Resolved dependency tree & post-upgrade audits
  Write-Host "`n[6/7] Capturing resolved dependency tree and post-upgrade audits..."
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("ls", "next", "postcss", "zod", "vitest", "tinypool", "@vitest/mocker", "--all") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "tree-after.txt") -StdErrPath (Join-Path $logDir "tree-after.err.log") -AllowNonZeroExit | Out-Null
  $aFull = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "audit-after-full.json") -StdErrPath (Join-Path $logDir "audit-after-full.err.log") -AllowNonZeroExit
  $aProd = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("audit", "--omit=dev", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "audit-after-prod.json") -StdErrPath (Join-Path $logDir "audit-after-prod.err.log") -AllowNonZeroExit
  Invoke-NativeCommand -FilePath $npmCmd -Arguments @("outdated", "--json") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "outdated-after.json") -StdErrPath (Join-Path $logDir "outdated-after.err.log") -AllowNonZeroExit | Out-Null
  $aFullValid = Test-ValidNpmAuditJson $aFull.StdOutPath
  $aProdValid = Test-ValidNpmAuditJson $aProd.StdOutPath
  Write-Host "Post-upgrade audits: fullExit=$($aFull.ExitCode) (validJson=$aFullValid), prodExit=$($aProd.ExitCode) (validJson=$aProdValid)"

  # 7. Quality gates in isolated copy
  Write-Host "`n[7/7] Running quality gates in isolated copy..."
  $tc = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("run", "typecheck") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "typecheck.out.log") -StdErrPath (Join-Path $logDir "typecheck.err.log") -AllowNonZeroExit
  $ln = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("run", "lint") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "lint.out.log") -StdErrPath (Join-Path $logDir "lint.err.log") -AllowNonZeroExit
  $ts = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("test") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "test.out.log") -StdErrPath (Join-Path $logDir "test.err.log") -AllowNonZeroExit
  $bd = Invoke-NativeCommand -FilePath $npmCmd -Arguments @("run", "build") -WorkingDirectory $isoDir -StdOutPath (Join-Path $logDir "build.out.log") -StdErrPath (Join-Path $logDir "build.err.log") -AllowNonZeroExit

  Write-Host "`n=== SUMMARY ==="
  Write-Host "Isolated copy: $isoDir"
  Write-Host "Logs folder:   $logDir"
  Write-Host "typecheck=$($tc.ExitCode) | lint=$($ln.ExitCode) | test=$($ts.ExitCode) | build=$($bd.ExitCode)"
  Write-Host "Original project directory was NOT modified."
}
