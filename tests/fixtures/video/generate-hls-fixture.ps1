<#
.SYNOPSIS
  Compatibility wrapper for the authoritative cross-platform Node.js synthetic
  HLS fixture generator (scripts/generate-hls-fixture.mjs).

.DESCRIPTION
  Preserves the existing -OutputDir and -DurationSeconds parameters while
  delegating all generation and validation to Node.js + local FFmpeg/FFprobe.
  Output remains under tests/fixtures/video/generated/ by default (gitignored).
#>
param(
  [string]$OutputDir = (Join-Path $PSScriptRoot "generated"),
  [int]$DurationSeconds = 24
)

$ErrorActionPreference = "Stop"

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  throw "Node.js is required to run the cross-platform HLS fixture generator."
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
$generator = Join-Path $repoRoot "scripts\generate-hls-fixture.mjs"
if (-not (Test-Path -LiteralPath $generator)) {
  throw "HLS fixture generator not found: $generator"
}

& $node.Source $generator --output-dir $OutputDir --duration-seconds $DurationSeconds
if ($LASTEXITCODE -ne 0) {
  throw "HLS fixture generation failed with exit code $LASTEXITCODE"
}
