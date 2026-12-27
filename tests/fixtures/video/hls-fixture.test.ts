import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shouldPrepareHlsFixtures } from "../../e2e/global-setup";

interface ToolResult {
  command: string;
  args: string[];
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error: Error | null;
  timedOut: boolean;
}

interface RunToolOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

type MockRunTool = (
  command: string,
  args: string[],
  options?: RunToolOptions
) => Promise<ToolResult>;

interface HlsFixtureSummary {
  fixtureDir: string;
  expectedDurationSeconds: number;
  variants: Array<{
    relUri: string;
    resolution: string;
    videoCodec: string;
    audioCodec: string;
    sampleRate: number;
    frameRate: number;
    durationSeconds: number;
    segmentCount: number;
  }>;
  captions: Array<{ filename: string; cues: number; chars: number }>;
  segmentCount: number;
}

interface PrepareResult {
  status: "generated" | "reused";
  fixtureDir: string;
  durationSeconds: number;
  summary: HlsFixtureSummary;
  elapsedMs: number;
}

interface FixtureOptions {
  fixtureDir?: string;
  durationSeconds?: number;
  ffmpegPath?: string;
  ffprobePath?: string;
  runTool?: MockRunTool;
  lockDir?: string;
  lockTimeoutMs?: number;
}

interface HlsFixtureLib {
  DEFAULT_DURATION_SECONDS: number;
  DEFAULT_OUTPUT_DIR: string;
  CAPTION_FILES: { en: string; hi: string };
  buildFfmpegArgs(options: { outputDir: string; durationSeconds?: number }): string[];
  buildCaptionFiles(durationSeconds?: number): Record<string, string>;
  validateHlsFixture(options?: FixtureOptions): Promise<HlsFixtureSummary>;
  generateHlsFixture(options?: FixtureOptions): Promise<PrepareResult>;
  prepareHlsFixture(options?: FixtureOptions): Promise<PrepareResult>;
  runTool: MockRunTool;
  HlsFixtureError: new (...args: never[]) => Error & {
    kind?: string;
    tool?: string | null;
    errors?: string[];
  };
}

let hls!: HlsFixtureLib;
const tempRoots: string[] = [];

const VALID_MASTER = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-STREAM-INF:BANDWIDTH=738088,AVERAGE-BANDWIDTH=705752,RESOLUTION=640x360,CODECS="avc1.64001e,mp4a.40.2"
v360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2061984,AVERAGE-BANDWIDTH=1939094,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2"
v720p/index.m3u8
`;

const VALID_VARIANT_PLAYLIST = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-INDEPENDENT-SEGMENTS
${Array.from({ length: 6 }, (_, index) => `#EXTINF:4.000000,\nseg_00${index}.ts`).join("\n")}
#EXT-X-ENDLIST
`;

const VALID_CAPTIONS_EN = `WEBVTT

00:00:00.000 --> 00:00:08.000
Welcome to the Nexorium Ed Tech synthetic HLS test stream.

00:00:08.000 --> 00:00:16.000
Adaptive bitrate switching is active between 360p and 720p.

00:00:16.000 --> 00:00:24.000
End of synthetic test fixture.
`;

const VALID_CAPTIONS_HI = `WEBVTT

00:00:00.000 --> 00:00:08.000
नेक्सोरियम एड टेक के सिंथेटिक HLS परीक्षण वीडियो में आपका स्वागत है।

00:00:08.000 --> 00:00:16.000
360p और 720p गुणवत्ता स्तरों के बीच स्विचिंग उपलब्ध है।

00:00:16.000 --> 00:00:24.000
सिंथेटिक परीक्षण वीडियो समाप्त।
`;

interface ProbeOverrides {
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  sampleRate?: number;
  channels?: number;
  duration?: number;
  frameRate?: string;
  invalidJson?: boolean;
  status?: number;
  failureStderr?: string;
}

interface MockToolOptions {
  ffmpegFailure?: { status?: number; stderr?: string; partialWrite?: boolean };
  ffmpegDelayMs?: number;
  probeOverrides?: ProbeOverrides;
  windowsBackslashUris?: boolean;
}

interface ToolCall {
  command: string;
  args: string[];
}

function makeTempRoot(label: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `bug003-${label}-`));
  tempRoots.push(root);
  return root;
}

function writeValidFixture(fixtureDir: string): void {
  fs.mkdirSync(path.join(fixtureDir, "v360p"), { recursive: true });
  fs.mkdirSync(path.join(fixtureDir, "v720p"), { recursive: true });
  fs.writeFileSync(path.join(fixtureDir, "master.m3u8"), VALID_MASTER, "utf8");
  for (const variant of ["v360p", "v720p"]) {
    fs.writeFileSync(path.join(fixtureDir, variant, "index.m3u8"), VALID_VARIANT_PLAYLIST, "utf8");
    for (let index = 0; index < 6; index += 1) {
      fs.writeFileSync(
        path.join(fixtureDir, variant, `seg_00${index}.ts`),
        Buffer.from([0x47, index, 0x10, 0x00, 0xff])
      );
    }
  }
  fs.writeFileSync(path.join(fixtureDir, hls.CAPTION_FILES.en), VALID_CAPTIONS_EN, "utf8");
  fs.writeFileSync(path.join(fixtureDir, hls.CAPTION_FILES.hi), VALID_CAPTIONS_HI, "utf8");
}

function snapshotTree(root: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(root, fullPath).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        snapshot[`${rel}/`] = "dir";
        walk(fullPath);
      } else {
        snapshot[rel] = crypto.createHash("sha256").update(fs.readFileSync(fullPath)).digest("hex");
      }
    }
  }
  walk(root);
  return snapshot;
}

function createMockRunTool(options: MockToolOptions = {}): {
  runTool: MockRunTool;
  calls: ToolCall[];
} {
  const calls: ToolCall[] = [];
  const overrides = options.probeOverrides ?? {};
  const variantNames = ["v360p", "v720p"] as const;

  const runTool: MockRunTool = async (command, args) => {
    calls.push({ command, args: [...args] });
    const isFfprobe = command === "mock-ffprobe";
    const resultBase = {
      command,
      args: [...args],
      signal: null,
      stdout: "",
      stderr: "",
      error: null,
      timedOut: false,
    };

    if (args.includes("-version")) {
      return {
        ...resultBase,
        status: 0,
        stdout: isFfprobe ? "ffprobe version 9.1-mock\n" : "ffmpeg version 9.1-mock\n",
      };
    }

    if (!isFfprobe) {
      if (options.ffmpegDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.ffmpegDelayMs));
      }
      const segmentFlagIndex = args.indexOf("-hls_segment_filename");
      const segmentTemplate = segmentFlagIndex >= 0 ? args[segmentFlagIndex + 1] : undefined;
      if (!segmentTemplate) {
        return {
          ...resultBase,
          status: 1,
          stderr: "Mock ffmpeg did not receive -hls_segment_filename.",
        };
      }
      const stagingDir = path.dirname(path.dirname(segmentTemplate));
      if (options.ffmpegFailure) {
        if (options.ffmpegFailure.partialWrite) {
          fs.mkdirSync(stagingDir, { recursive: true });
          fs.writeFileSync(path.join(stagingDir, "partial-generation.tmp"), "partial", "utf8");
        }
        return {
          ...resultBase,
          status: options.ffmpegFailure.status ?? 1,
          stderr: options.ffmpegFailure.stderr ?? "Simulated FFmpeg failure: encoder unavailable",
        };
      }
      const separator = options.windowsBackslashUris ? "\\" : "/";
      for (const variant of variantNames) {
        const variantDir = path.join(stagingDir, variant);
        fs.mkdirSync(variantDir, { recursive: true });
        for (let index = 0; index < 6; index += 1) {
          fs.writeFileSync(
            path.join(variantDir, `seg_00${index}.ts`),
            Buffer.from([0x47, index, 0x10, 0x00, 0xff])
          );
        }
        fs.writeFileSync(
          path.join(variantDir, "index.m3u8"),
          VALID_VARIANT_PLAYLIST,
          "utf8"
        );
      }
      const master = VALID_MASTER.replace(
        /v360p\/index\.m3u8/g,
        `v360p${separator}index.m3u8`
      ).replace(/v720p\/index\.m3u8/g, `v720p${separator}index.m3u8`);
      fs.writeFileSync(path.join(stagingDir, "master.m3u8"), master, "utf8");
      return { ...resultBase, status: 0, stdout: "mock ffmpeg completed\n" };
    }

    if (overrides.status && overrides.status !== 0) {
      return {
        ...resultBase,
        status: overrides.status,
        stderr: overrides.failureStderr ?? "Simulated FFprobe failure",
      };
    }
    if (overrides.invalidJson) {
      return { ...resultBase, status: 0, stdout: "not-json" };
    }
    const targetPlaylist = args[args.length - 1] ?? "";
    const is720 = targetPlaylist.includes("v720p");
    const defaultWidth = is720 ? 1280 : 640;
    const defaultHeight = is720 ? 720 : 360;
    const payload = {
      streams: [
        {
          codec_type: "video",
          codec_name: overrides.videoCodec ?? "h264",
          width: overrides.width ?? defaultWidth,
          height: overrides.height ?? defaultHeight,
          avg_frame_rate: overrides.frameRate ?? "24/1",
          r_frame_rate: overrides.frameRate ?? "24/1",
        },
        {
          codec_type: "audio",
          codec_name: overrides.audioCodec ?? "aac",
          sample_rate: String(overrides.sampleRate ?? 48000),
          channels: overrides.channels ?? 1,
        },
      ],
      format: {
        duration: String(overrides.duration ?? 24),
      },
    };
    return { ...resultBase, status: 0, stdout: JSON.stringify(payload) };
  };

  return { runTool, calls };
}

async function expectValidationFailure(
  fixtureDir: string,
  pattern: RegExp,
  runTool: MockRunTool
): Promise<void> {
  await expect(
    hls.validateHlsFixture({
      fixtureDir,
      ffprobePath: "mock-ffprobe",
      runTool,
    })
  ).rejects.toThrow(pattern);
}

beforeAll(async () => {
  const moduleUrl = pathToFileURL(path.resolve(process.cwd(), "scripts/lib/hls-fixture.mjs")).href;
  const loaded = (await import(moduleUrl)) as unknown as HlsFixtureLib;
  hls = loaded;
});

afterAll(() => {
  for (const root of tempRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("HLS fixture validation", () => {
  it("validates a complete fixture with playlists, segments, captions and FFprobe metadata", async () => {
    const root = makeTempRoot("valid");
    const fixtureDir = path.join(root, "generated");
    writeValidFixture(fixtureDir);
    const { runTool, calls } = createMockRunTool();

    const summary = await hls.validateHlsFixture({
      fixtureDir,
      ffprobePath: "mock-ffprobe",
      runTool,
    });

    expect(summary.variants).toHaveLength(2);
    expect(summary.variants.map((variant) => variant.resolution)).toEqual(["640x360", "1280x720"]);
    expect(summary.segmentCount).toBe(12);
    expect(summary.captions.map((caption) => caption.filename)).toEqual([
      "captions-en.vtt",
      "captions-hi.vtt",
    ]);
    expect(calls.filter((call) => call.command === "mock-ffprobe").length).toBe(3);
  });

  it("fails when the generated fixture directory is missing", async () => {
    const root = makeTempRoot("missing-dir");
    const { runTool } = createMockRunTool();
    await expectValidationFailure(path.join(root, "does-not-exist"), /fixture directory is missing/i, runTool);
  });

  it("fails when master.m3u8 is missing", async () => {
    const fixtureDir = path.join(makeTempRoot("missing-master"), "generated");
    writeValidFixture(fixtureDir);
    fs.rmSync(path.join(fixtureDir, "master.m3u8"));
    const { runTool } = createMockRunTool();
    await expectValidationFailure(fixtureDir, /Missing master playlist.*master\.m3u8/i, runTool);
  });

  it("fails on a missing variant playlist referenced by the master playlist", async () => {
    const fixtureDir = path.join(makeTempRoot("missing-variant"), "generated");
    writeValidFixture(fixtureDir);
    fs.rmSync(path.join(fixtureDir, "v720p", "index.m3u8"));
    const { runTool } = createMockRunTool();
    await expectValidationFailure(
      fixtureDir,
      /Broken reference in master\.m3u8.*v720p\/index\.m3u8.*does not exist/i,
      runTool
    );
  });

  it("fails when a referenced media segment is missing", async () => {
    const fixtureDir = path.join(makeTempRoot("missing-segment"), "generated");
    writeValidFixture(fixtureDir);
    fs.rmSync(path.join(fixtureDir, "v360p", "seg_002.ts"));
    const { runTool } = createMockRunTool();
    await expectValidationFailure(
      fixtureDir,
      /Broken reference in variant playlist v360p\/index\.m3u8.*seg_002\.ts.*does not exist/i,
      runTool
    );
  });

  it("fails when a referenced media segment is empty", async () => {
    const fixtureDir = path.join(makeTempRoot("empty-segment"), "generated");
    writeValidFixture(fixtureDir);
    fs.writeFileSync(path.join(fixtureDir, "v720p", "seg_003.ts"), Buffer.alloc(0));
    const { runTool } = createMockRunTool();
    await expectValidationFailure(fixtureDir, /Media segment "seg_003\.ts".*is empty/i, runTool);
  });

  it("fails when the master playlist is invalid", async () => {
    const fixtureDir = path.join(makeTempRoot("invalid-master"), "generated");
    writeValidFixture(fixtureDir);
    fs.writeFileSync(path.join(fixtureDir, "master.m3u8"), "NOT AN M3U8 PLAYLIST\n", "utf8");
    const { runTool } = createMockRunTool();
    await expectValidationFailure(fixtureDir, /master\.m3u8 is missing the required #EXTM3U header/i, runTool);
  });

  it("fails on a broken relative reference in the master playlist", async () => {
    const fixtureDir = path.join(makeTempRoot("broken-reference"), "generated");
    writeValidFixture(fixtureDir);
    fs.writeFileSync(
      path.join(fixtureDir, "master.m3u8"),
      VALID_MASTER.replace("v720p/index.m3u8", "v720p/missing.m3u8"),
      "utf8"
    );
    const { runTool } = createMockRunTool();
    await expectValidationFailure(
      fixtureDir,
      /Broken reference in master\.m3u8.*v720p\/missing\.m3u8.*does not exist/i,
      runTool
    );
  });

  it("fails when a caption file is missing", async () => {
    const fixtureDir = path.join(makeTempRoot("missing-caption"), "generated");
    writeValidFixture(fixtureDir);
    fs.rmSync(path.join(fixtureDir, "captions-hi.vtt"));
    const { runTool } = createMockRunTool();
    await expectValidationFailure(fixtureDir, /Missing Hindi WebVTT captions \(captions-hi\.vtt\)/i, runTool);
  });

  it("fails when a WebVTT caption header is invalid", async () => {
    const fixtureDir = path.join(makeTempRoot("invalid-vtt"), "generated");
    writeValidFixture(fixtureDir);
    fs.writeFileSync(
      path.join(fixtureDir, "captions-en.vtt"),
      VALID_CAPTIONS_EN.replace("WEBVTT", "SUBTITLES"),
      "utf8"
    );
    const { runTool } = createMockRunTool();
    await expectValidationFailure(fixtureDir, /captions-en\.vtt is missing the required WEBVTT header/i, runTool);
  });

  it("rejects mojibake, invalid timestamps, non-Devanagari Hindi, and external or traversal playlist URIs", async () => {
    const fixtureDir = path.join(makeTempRoot("extra-invalid"), "generated");
    writeValidFixture(fixtureDir);
    const { runTool } = createMockRunTool();

    fs.writeFileSync(
      path.join(fixtureDir, "captions-hi.vtt"),
      VALID_CAPTIONS_HI.replace(/[\u0900-\u097F]+/g, "?"),
      "utf8"
    );
    await expectValidationFailure(fixtureDir, /must contain valid UTF-8 Devanagari caption text/i, runTool);

    fs.writeFileSync(path.join(fixtureDir, "captions-hi.vtt"), VALID_CAPTIONS_HI, "utf8");
    fs.writeFileSync(
      path.join(fixtureDir, "captions-en.vtt"),
      VALID_CAPTIONS_EN.replace("00:00:08.000 --> 00:00:16.000", "bad-time --> nope"),
      "utf8"
    );
    await expectValidationFailure(fixtureDir, /invalid WebVTT timestamp line/i, runTool);

    // Restore captions before testing playlist URI rejection.
    fs.writeFileSync(path.join(fixtureDir, "captions-en.vtt"), VALID_CAPTIONS_EN, "utf8");
    fs.writeFileSync(
      path.join(fixtureDir, "v360p", "index.m3u8"),
      VALID_VARIANT_PLAYLIST.replace("seg_000.ts", "https://cdn.example.com/seg_000.ts"),
      "utf8"
    );
    await expectValidationFailure(fixtureDir, /must not reference external or non-relative locations/i, runTool);

    fs.writeFileSync(
      path.join(fixtureDir, "v360p", "index.m3u8"),
      VALID_VARIANT_PLAYLIST.replace("seg_000.ts", "../../outside.ts"),
      "utf8"
    );
    await expectValidationFailure(fixtureDir, /escapes the fixture directory/i, runTool);

    fs.writeFileSync(
      path.join(fixtureDir, "v360p", "index.m3u8"),
      VALID_VARIANT_PLAYLIST.replace("seg_000.ts", "nested\\seg_000.ts"),
      "utf8"
    );
    await expectValidationFailure(fixtureDir, /must use forward-slash URL separators/i, runTool);
  });

  it("uses mandatory FFprobe metadata to reject codec, resolution, sample-rate, frame-rate and duration mismatches", async () => {
    const fixtureDir = path.join(makeTempRoot("ffprobe-mismatch"), "generated");
    writeValidFixture(fixtureDir);
    const scenarios: Array<{ overrides: ProbeOverrides; pattern: RegExp }> = [
      { overrides: { videoCodec: "vp9" }, pattern: /expected H\.264/i },
      { overrides: { audioCodec: "opus" }, pattern: /expected AAC/i },
      { overrides: { width: 320, height: 180 }, pattern: /resolution is 320x180/i },
      { overrides: { sampleRate: 44100 }, pattern: /expected 48000 Hz/i },
      { overrides: { frameRate: "30/1" }, pattern: /expected 24 FPS/i },
      { overrides: { duration: 10 }, pattern: /FFprobe duration 10s is outside/i },
      { overrides: { invalidJson: true }, pattern: /returned invalid JSON/i },
      { overrides: { status: 1, failureStderr: "Invalid data found" }, pattern: /FFprobe failed to inspect/i },
    ];
    for (const scenario of scenarios) {
      const { runTool } = createMockRunTool({ probeOverrides: scenario.overrides });
      await expectValidationFailure(fixtureDir, scenario.pattern, runTool);
    }
  });

  it("reports actionable installation guidance when FFprobe is unavailable", async () => {
    const fixtureDir = path.join(makeTempRoot("missing-ffprobe"), "generated");
    writeValidFixture(fixtureDir);
    await expect(
      hls.validateHlsFixture({
        fixtureDir,
        ffprobePath: "__bug003_missing_ffprobe_executable__",
      })
    ).rejects.toThrow(/FFprobe executable.*winget.*apt-get.*brew/is);
  });
});

describe("HLS fixture generation, recovery and safety", () => {
  it("reuses valid existing fixtures without invoking FFmpeg", async () => {
    const root = makeTempRoot("reuse");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");
    writeValidFixture(fixtureDir);
    const before = snapshotTree(fixtureDir);
    const { runTool, calls } = createMockRunTool();

    const result = await hls.prepareHlsFixture({
      fixtureDir,
      ffmpegPath: "mock-ffmpeg",
      ffprobePath: "mock-ffprobe",
      runTool,
      lockDir,
    });

    expect(result.status).toBe("reused");
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(calls.filter((call) => call.command === "mock-ffmpeg").length).toBe(0);
    expect(snapshotTree(fixtureDir)).toEqual(before);
    expect(fs.readdirSync(lockDir)).toEqual([]);
  });

  it("recovers a corrupted fixture by generating and validating into staging before replacing it", async () => {
    const root = makeTempRoot("recover-invalid");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");
    writeValidFixture(fixtureDir);
    fs.writeFileSync(path.join(fixtureDir, "master.m3u8"), "CORRUPTED PLAYLIST", "utf8");
    const { runTool, calls } = createMockRunTool();

    const result = await hls.prepareHlsFixture({
      fixtureDir,
      ffmpegPath: "mock-ffmpeg",
      ffprobePath: "mock-ffprobe",
      runTool,
      lockDir,
    });

    expect(result.status).toBe("generated");
    expect(result.summary.variants).toHaveLength(2);
    expect(
      calls.filter((call) => call.command === "mock-ffmpeg" && call.args.includes("-hls_segment_filename"))
        .length
    ).toBe(1);
    expect(fs.readFileSync(path.join(fixtureDir, "master.m3u8"), "utf8")).toContain("#EXTM3U");
    const leftover = fs.readdirSync(root).filter((entry) => entry.includes(".staging-"));
    expect(leftover).toEqual([]);
    expect(fs.readdirSync(lockDir)).toEqual([]);
  });

  it("supports output directories containing spaces and Unicode characters, normalizes playlist URIs, and writes UTF-8 Devanagari captions", async () => {
    const root = makeTempRoot("spaces-unicode");
    const fixtureDir = path.join(root, "HLS fixtures üñî with spaces", "generated");
    const lockDir = path.join(root, "locks");
    const { runTool, calls } = createMockRunTool({ windowsBackslashUris: true });

    const result = await hls.generateHlsFixture({
      fixtureDir,
      ffmpegPath: "mock-ffmpeg",
      ffprobePath: "mock-ffprobe",
      runTool,
      lockDir,
    });

    expect(result.status).toBe("generated");
    const ffmpegCall = calls.find((call) => call.command === "mock-ffmpeg" && call.args.includes("-hls_segment_filename"));
    expect(ffmpegCall).toBeDefined();
    const segmentArg = ffmpegCall!.args[ffmpegCall!.args.indexOf("-hls_segment_filename") + 1];
    expect(segmentArg).toContain("HLS fixtures üñî with spaces");

    const master = fs.readFileSync(path.join(fixtureDir, "master.m3u8"), "utf8");
    expect(master).not.toContain("\\");
    expect(master).not.toMatch(/[A-Za-z]:\\|\/\/|https?:\/\//);
    expect(master).toContain("v360p/index.m3u8");
    expect(master).toContain("v720p/index.m3u8");

    const hiBuffer = fs.readFileSync(path.join(fixtureDir, "captions-hi.vtt"));
    expect(hiBuffer.slice(0, 3).toString("hex")).not.toBe("efbbbf");
    const hiText = new TextDecoder("utf-8", { fatal: true }).decode(hiBuffer);
    expect(hiText.startsWith("WEBVTT\n")).toBe(true);
    expect(hiText).toContain("नेक्सोरियम एड टेक के सिंथेटिक HLS परीक्षण वीडियो में आपका स्वागत है।");
    expect(hiText).not.toContain("\uFFFD");

    const enText = fs.readFileSync(path.join(fixtureDir, "captions-en.vtt"), "utf8");
    expect(enText).toContain("Welcome to the Nexorium Ed Tech synthetic HLS test stream.");
    expect(enText).not.toMatch(/(?:Ã.|Â.|â€|à¤|à¥)/);
  });

  it("cleans partial staging output and preserves existing valid fixtures when generation fails", async () => {
    const root = makeTempRoot("failed-generation");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");
    writeValidFixture(fixtureDir);
    const before = snapshotTree(fixtureDir);
    const { runTool } = createMockRunTool({
      ffmpegFailure: { status: 1, stderr: "Simulated FFmpeg failure: libx264 missing", partialWrite: true },
    });

    await expect(
      hls.generateHlsFixture({
        fixtureDir,
        ffmpegPath: "mock-ffmpeg",
        ffprobePath: "mock-ffprobe",
        runTool,
        lockDir,
      })
    ).rejects.toThrow(/HLS_FIXTURE_GENERATION_FAILED.*Simulated FFmpeg failure: libx264 missing/is);

    expect(snapshotTree(fixtureDir)).toEqual(before);
    const generatedSiblings = fs.readdirSync(root).filter((entry) => entry !== "locks" && entry !== "generated");
    expect(generatedSiblings).toEqual([]);
    expect(fs.readdirSync(lockDir)).toEqual([]);
  });

  it("cleans orphan generator-owned staging/backup directories on reuse without deleting unrelated siblings", async () => {
    const root = makeTempRoot("orphan-cleanup");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");
    writeValidFixture(fixtureDir);
    const orphanStaging = path.join(root, ".generated.staging-crashed");
    const orphanBackup = path.join(root, ".generated.backup-crashed");
    const unrelated = path.join(root, "unrelated-dir");
    fs.mkdirSync(orphanStaging, { recursive: true });
    fs.writeFileSync(path.join(orphanStaging, "partial.tmp"), "partial", "utf8");
    fs.mkdirSync(orphanBackup, { recursive: true });
    fs.mkdirSync(unrelated, { recursive: true });
    fs.writeFileSync(path.join(unrelated, "keep.txt"), "keep", "utf8");
    const { runTool } = createMockRunTool();

    const result = await hls.prepareHlsFixture({
      fixtureDir,
      ffmpegPath: "mock-ffmpeg",
      ffprobePath: "mock-ffprobe",
      runTool,
      lockDir,
    });

    expect(result.status).toBe("reused");
    expect(fs.existsSync(orphanStaging)).toBe(false);
    expect(fs.existsSync(orphanBackup)).toBe(false);
    expect(fs.readFileSync(path.join(unrelated, "keep.txt"), "utf8")).toBe("keep");
  });

  it("reports actionable installation guidance when FFmpeg is unavailable", async () => {
    const root = makeTempRoot("missing-ffmpeg");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");

    await expect(
      hls.generateHlsFixture({
        fixtureDir,
        ffmpegPath: "__bug003_missing_ffmpeg_executable__",
        ffprobePath: "mock-ffprobe",
        lockDir,
      })
    ).rejects.toThrow(/FFmpeg executable.*winget.*apt-get.*brew/is);

    expect(fs.existsSync(fixtureDir)).toBe(false);
    expect(fs.readdirSync(root).filter((entry) => entry !== "locks")).toEqual([]);
    expect(fs.readdirSync(lockDir)).toEqual([]);
  });

  it("serializes concurrent preparation attempts so only one process-like call generates fixtures", async () => {
    const root = makeTempRoot("concurrent");
    const fixtureDir = path.join(root, "generated");
    const lockDir = path.join(root, "locks");
    const { runTool, calls } = createMockRunTool({ ffmpegDelayMs: 150 });

    const [first, second] = await Promise.all([
      hls.prepareHlsFixture({
        fixtureDir,
        ffmpegPath: "mock-ffmpeg",
        ffprobePath: "mock-ffprobe",
        runTool,
        lockDir,
      }),
      hls.prepareHlsFixture({
        fixtureDir,
        ffmpegPath: "mock-ffmpeg",
        ffprobePath: "mock-ffprobe",
        runTool,
        lockDir,
      }),
    ]);

    expect([first.status, second.status].sort()).toEqual(["generated", "reused"]);
    expect(
      calls.filter((call) => call.command === "mock-ffmpeg" && call.args.includes("-hls_segment_filename"))
        .length
    ).toBe(1);
    expect(fs.readdirSync(root).filter((entry) => entry.includes(".staging-"))).toEqual([]);
    expect(fs.readdirSync(lockDir)).toEqual([]);
    const validation = await hls.validateHlsFixture({
      fixtureDir,
      ffprobePath: "mock-ffprobe",
      runTool,
    });
    expect(validation.segmentCount).toBe(12);
  });

  it("builds FFmpeg arguments as a safe array with the preserved 24s/24fps H.264/AAC contract", () => {
    const outputDir = path.join("C:\\temp", "HLS fixture space", "generated");
    const args = hls.buildFfmpegArgs({ outputDir, durationSeconds: 24 });
    expect(Array.isArray(args)).toBe(true);
    expect(args).toContain("testsrc2=size=1280x720:rate=24:duration=24");
    expect(args).toContain("sine=frequency=440:sample_rate=48000:duration=24");
    expect(args).toContain("libx264");
    expect(args).toContain("aac");
    expect(args).toContain("600k");
    expect(args).toContain("1800k");
    expect(args).toContain("64k");
    expect(args).toContain("v:0,a:0,name:360p v:1,a:1,name:720p");
    expect(args[args.indexOf("-hls_segment_filename") + 1]).toBe(
      path.join(outputDir, "v%v", "seg_%03d.ts")
    );
    expect(args.some((arg) => arg.includes("&&") || arg.includes('"') || arg.includes("'"))).toBe(false);
    expect(args.filter((arg) => arg.includes("HLS fixture space")).length).toBeGreaterThan(0);
  });

  it("returns a non-zero status and actionable message from the verify CLI for missing fixtures", () => {
    const root = makeTempRoot("verify-cli");
    const verifyScript = path.resolve(process.cwd(), "scripts/verify-hls-fixture.mjs");
    const result = spawnSync(
      process.execPath,
      [verifyScript, "--dir", path.join(root, "absent")],
      { encoding: "utf8" }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HLS_FIXTURE_INVALID");
    expect(result.stderr).toContain("npm run fixtures:hls:prepare");
  });
});

describe("Playwright HLS fixture preparation selection", () => {
  it("prepares for full E2E runs and explicit HLS spec filters", () => {
    expect(shouldPrepareHlsFixtures(["node", "playwright", "test"], {})).toBe(true);
    expect(shouldPrepareHlsFixtures(["node", "playwright", "test", "--workers=2"], {})).toBe(true);
    expect(
      shouldPrepareHlsFixtures(
        ["node", "playwright", "test", "tests/e2e/adaptive-hls-player.spec.ts"],
        {}
      )
    ).toBe(true);
    expect(shouldPrepareHlsFixtures(["node", "playwright", "test", "tests/e2e"], {})).toBe(true);
  });

  it("skips FFmpeg fixture preparation for unrelated browser-only spec subsets", () => {
    expect(
      shouldPrepareHlsFixtures(
        ["node", "playwright", "test", "tests/e2e/public-and-auth-flows.spec.ts"],
        {}
      )
    ).toBe(false);
    expect(
      shouldPrepareHlsFixtures(
        ["node", "playwright", "test", "tests\\e2e\\video-learning-player.spec.ts"],
        {}
      )
    ).toBe(false);
    expect(
      shouldPrepareHlsFixtures(["node", "playwright", "test"], { HLS_FIXTURE_SKIP_PREPARE: "1" })
    ).toBe(false);
    expect(
      shouldPrepareHlsFixtures(["node", "playwright", "test"], { HLS_FIXTURE_FORCE_PREPARE: "1" })
    ).toBe(true);
  });
});
