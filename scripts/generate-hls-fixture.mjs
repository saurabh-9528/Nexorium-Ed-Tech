#!/usr/bin/env node
import path from "node:path";
import {
  DEFAULT_DURATION_SECONDS,
  DEFAULT_OUTPUT_DIR,
  formatCliError,
  generateHlsFixture,
  getDefaultToolPaths,
  parseCliOptions,
  summarizeFixtureResult,
} from "./lib/hls-fixture.mjs";

const HELP = `Usage: node scripts/generate-hls-fixture.mjs [options]

Generate deterministic synthetic 360p/720p HLS fixtures (24s default) using local
FFmpeg and validate them with FFprobe before replacing existing fixtures.

Options:
  --output-dir <path>       Output directory (default: tests/fixtures/video/generated)
  --duration-seconds <n>    Duration in seconds, 1-600 (default: 24)
  --ffmpeg <path>           FFmpeg executable (default: HLS_FFMPEG_PATH or ffmpeg)
  --ffprobe <path>          FFprobe executable (default: HLS_FFPROBE_PATH or ffprobe)
  --lock-timeout-ms <ms>    Concurrent preparation lock timeout (default: 180000)
  --help                    Show this help
`;

async function main() {
  const options = parseCliOptions(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const defaults = getDefaultToolPaths();
  const result = await generateHlsFixture({
    fixtureDir: options.outputDir ? path.resolve(options.outputDir) : DEFAULT_OUTPUT_DIR,
    durationSeconds: options.durationSeconds
      ? Number(options.durationSeconds)
      : DEFAULT_DURATION_SECONDS,
    ffmpegPath: options.ffmpegPath ?? defaults.ffmpegPath,
    ffprobePath: options.ffprobePath ?? defaults.ffprobePath,
    lockTimeoutMs: options.lockTimeoutMs ? Number(options.lockTimeoutMs) : undefined,
  });
  process.stdout.write(`${summarizeFixtureResult(result)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${formatCliError(error)}\n`);
  process.exitCode = 1;
});
