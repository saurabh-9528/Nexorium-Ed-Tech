<#
.SYNOPSIS
  Generates a small, deterministic multi-variant synthetic HLS test fixture
  (360p + 720p + optional English/Hindi WebVTT) using local FFmpeg.

.DESCRIPTION
  Produces original synthetic video only (no copyrighted or production media).
  Output is written to tests/fixtures/video/generated/ (gitignored).
#>
param(
  [string]$OutputDir = (Join-Path $PSScriptRoot "generated"),
  [int]$DurationSeconds = 24
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  throw "FFmpeg is not installed or not on PATH. Install with: winget install --id Gyan.FFmpeg -e --scope user"
}

if (Test-Path $OutputDir) {
  Remove-Item -Recurse -Force $OutputDir
}
New-Item -ItemType Directory -Force -Path (Join-Path $OutputDir "v0"), (Join-Path $OutputDir "v1") | Out-Null

# 24s deterministic synthetic video with aligned 2s GOPs (keyframe interval = 48 @ 24fps)
# Two H.264/AAC variants: 360p (v0) and 720p (v1)
$ffmpegArgs = @(
  "-y",
  "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=$DurationSeconds",
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=$DurationSeconds",
  "-filter_complex", "[0:v]split=2[v720in][v360in];[v360in]scale=640:360[v360out];[v720in]scale=1280:720[v720out]",
  "-map", "[v360out]", "-map", "1:a",
  "-map", "[v720out]", "-map", "1:a",
  "-c:v:0", "libx264", "-preset", "veryfast", "-b:v:0", "600k", "-maxrate:v:0", "700k", "-bufsize:v:0", "1200k",
  "-c:v:1", "libx264", "-preset", "veryfast", "-b:v:1", "1800k", "-maxrate:v:1", "2100k", "-bufsize:v:1", "3600k",
  "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
  "-c:a", "aac", "-b:a", "64k", "-ac", "1",
  "-f", "hls",
  "-hls_time", "4",
  "-hls_playlist_type", "vod",
  "-hls_flags", "independent_segments",
  "-master_pl_name", "master.m3u8",
  "-var_stream_map", "v:0,a:0,name:360p v:1,a:1,name:720p",
  "-hls_segment_filename", (Join-Path $OutputDir "v%v/seg_%03d.ts"),
  (Join-Path $OutputDir "v%v/index.m3u8")
)

Write-Output "Generating synthetic multi-variant HLS fixture ($DurationSeconds s, 360p + 720p)..."
& ffmpeg @ffmpegArgs
if ($LASTEXITCODE -ne 0) {
  throw "FFmpeg failed with exit code $LASTEXITCODE"
}

# Synthetic English & Hindi WebVTT subtitle tracks (ASCII-safe \uXXXX escapes + UTF-8 no-BOM write)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$enVtt = @"
WEBVTT

00:00:00.000 --> 00:00:08.000
Welcome to the Nexorium Ed Tech synthetic HLS test stream.

00:00:08.000 --> 00:00:16.000
Adaptive bitrate switching is active between 360p and 720p.

00:00:16.000 --> 00:00:24.000
End of synthetic test fixture.
"@ -replace "`r`n", "`n"
[System.IO.File]::WriteAllText((Join-Path $OutputDir "captions-en.vtt"), $enVtt + "`n", $utf8NoBom)

# Pure ASCII JSON-escaped Devanagari decoded at runtime so PS 5.1 locale never corrupts UTF-8
$hiLine1 = [System.Text.RegularExpressions.Regex]::Unescape("\u0928\u0947\u0915\u094d\u0938\u094b\u0930\u093f\u092f\u092e \u090f\u0921 \u091f\u0947\u0915 \u0915\u0947 \u0938\u093f\u0902\u0925\u0947\u091f\u093f\u0915 HLS \u092a\u0930\u0940\u0915\u094d\u0937\u0923 \u0935\u0940\u0921\u093f\u092f\u094b \u092e\u0947\u0902 \u0906\u092a\u0915\u093e \u0938\u094d\u0935\u093e\u0917\u0924 \u0939\u0948\u0964")
$hiLine2 = [System.Text.RegularExpressions.Regex]::Unescape("360p \u0914\u0930 720p \u0917\u0941\u0923\u0935\u0924\u094d\u0924\u093e \u0938\u094d\u0924\u0930\u094b\u0902 \u0915\u0947 \u092c\u0940\u091a \u0938\u094d\u0935\u093f\u091a\u093f\u0902\u0917 \u0909\u092a\u0932\u092c\u094d\u0927 \u0939\u0948\u0964")
$hiLine3 = [System.Text.RegularExpressions.Regex]::Unescape("\u0938\u093f\u0902\u0925\u0947\u091f\u093f\u0915 \u092a\u0930\u0940\u0915\u094d\u0937\u0923 \u0935\u0940\u0921\u093f\u092f\u094b \u0938\u092e\u093e\u092a\u094d\u0924\u0964")
$hiVtt = @"
WEBVTT

00:00:00.000 --> 00:00:08.000
$hiLine1

00:00:08.000 --> 00:00:16.000
$hiLine2

00:00:16.000 --> 00:00:24.000
$hiLine3
"@ -replace "`r`n", "`n"
[System.IO.File]::WriteAllText((Join-Path $OutputDir "captions-hi.vtt"), $hiVtt + "`n", $utf8NoBom)

# Normalize Windows backslashes in relative playlist URIs inside master.m3u8
$masterPath = Join-Path $OutputDir "master.m3u8"
if (Test-Path $masterPath) {
  $masterContent = Get-Content -Raw -Encoding UTF8 $masterPath
  $normalizedLines = ($masterContent -split "`r?`n") | ForEach-Object {
    if ($_ -and -not $_.StartsWith("#") -and $_ -notmatch "^https?://") {
      $_ -replace "\\", "/"
    } else {
      $_
    }
  }
  ($normalizedLines -join "`n").TrimEnd() + "`n" | Set-Content -Encoding UTF8 -NoNewline $masterPath
}

Write-Output "Generated master playlist: $masterPath"
$variantUris = Get-Content -Encoding UTF8 $masterPath | Where-Object { $_ -and -not $_.StartsWith("#") }
foreach ($relUri in $variantUris) {
  $variantPath = Join-Path $OutputDir ($relUri -replace "/", [System.IO.Path]::DirectorySeparatorChar)
  if (-not (Test-Path $variantPath)) {
    throw "Missing referenced variant playlist: $variantPath"
  }
  Write-Output "Verified variant playlist: $relUri"
  if (Get-Command ffprobe -ErrorAction SilentlyContinue) {
    & ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $variantPath
  }
}
