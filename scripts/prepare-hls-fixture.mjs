#!/usr/bin/env node
import path from "node:path";
import {
  DEFAULT_DURATION_SECONDS,
  DEFAULT_OUTPUT_DIR,
  formatCliError,
  getDefaultToolPaths,
  parseCliOptions,
  prepareHlsFixture,
  summarizeFixtureResult,
} from "./lib/hls-fixture.mjs";

const HELP = `Usage: node scripts/prepare-hls-fixture.mjs [options]

Idempotently prepare synthetic HLS fixtures once per run:
  - reuse and skip encoding when existing fixtures validate,
  - generate into staging, validate, and atomically replace missing/corrupt fixtures,
  - preserve existing fixtures and clean staging output if generation fails.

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
  const result = await prepareHlsFixture({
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
