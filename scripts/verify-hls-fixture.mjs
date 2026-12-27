#!/usr/bin/env node
import path from "node:path";
import {
  DEFAULT_DURATION_SECONDS,
  DEFAULT_OUTPUT_DIR,
  formatCliError,
  getDefaultToolPaths,
  parseCliOptions,
  validateHlsFixture,
} from "./lib/hls-fixture.mjs";

const HELP = `Usage: node scripts/verify-hls-fixture.mjs [options]

Validate the generated synthetic HLS fixture: playlists, relative references,
segments, WebVTT captions (UTF-8 English + Hindi), and FFprobe media streams.

Options:
  --dir <path>              Fixture directory to validate (default: tests/fixtures/video/generated)
  --duration-seconds <n>    Expected duration in seconds (default: 24)
  --ffprobe <path>          FFprobe executable (default: HLS_FFPROBE_PATH or ffprobe)
  --help                    Show this help
`;

async function main() {
  const options = parseCliOptions(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const defaults = getDefaultToolPaths();
  const summary = await validateHlsFixture({
    fixtureDir: options.outputDir ? path.resolve(options.outputDir) : DEFAULT_OUTPUT_DIR,
    expectedDurationSeconds: options.durationSeconds
      ? Number(options.durationSeconds)
      : DEFAULT_DURATION_SECONDS,
    ffprobePath: options.ffprobePath ?? defaults.ffprobePath,
  });
  const variants = summary.variants
    .map(
      (variant) =>
        `${variant.resolution} ${variant.videoCodec}/${variant.audioCodec} ${variant.frameRate ?? "?"}fps ${variant.sampleRate ?? "?"}Hz ${variant.durationSeconds}s (${variant.segmentCount} segments)`
    )
    .join("; ");
  process.stdout.write(
    `[hls-fixtures] Valid HLS fixtures in "${summary.fixtureDir}": ${variants}; captions ${summary.captions.map((caption) => `${caption.filename}(${caption.cues} cues)`).join(", ")}.\n`
  );
}

main().catch((error) => {
  process.stderr.write(`${formatCliError(error)}\n`);
  process.exitCode = 1;
});
