import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TextDecoder } from "node:util";

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

export const PROJECT_ROOT = path.resolve(LIB_DIR, "..", "..");
export const DEFAULT_OUTPUT_DIR = path.join(
  PROJECT_ROOT,
  "tests",
  "fixtures",
  "video",
  "generated"
);
export const DEFAULT_DURATION_SECONDS = 24;
export const SEGMENT_DURATION_SECONDS = 4;
export const DURATION_TOLERANCE_SECONDS = 1.5;
export const FRAME_RATE = 24;
export const AUDIO_SAMPLE_RATE = 48000;
export const AUDIO_CHANNELS = 1;

export const VARIANT_SPECS = Object.freeze([
  Object.freeze({
    name: "v360p",
    resolution: "640x360",
    width: 640,
    height: 360,
  }),
  Object.freeze({
    name: "v720p",
    resolution: "1280x720",
    width: 1280,
    height: 720,
  }),
]);

export const CAPTION_FILES = Object.freeze({
  en: "captions-en.vtt",
  hi: "captions-hi.vtt",
});

export const INSTALL_GUIDANCE = Object.freeze({
  ffmpeg: [
    "Install FFmpeg (which includes FFprobe) and ensure it is on PATH:",
    "  Windows: winget install --id Gyan.FFmpeg -e --scope user  (or choco install ffmpeg)",
    "  Ubuntu/Debian: sudo apt-get update && sudo apt-get install -y ffmpeg",
    "  macOS: brew install ffmpeg",
    "Alternatively set HLS_FFMPEG_PATH to the ffmpeg executable path.",
  ].join("\n"),
  ffprobe: [
    "Install FFprobe (normally bundled with FFmpeg) and ensure it is on PATH:",
    "  Windows: winget install --id Gyan.FFmpeg -e --scope user  (or choco install ffmpeg)",
    "  Ubuntu/Debian: sudo apt-get update && sudo apt-get install -y ffmpeg",
    "  macOS: brew install ffmpeg",
    "Alternatively set HLS_FFPROBE_PATH to the ffprobe executable path.",
  ].join("\n"),
});

const CAPTION_TEXT = Object.freeze({
  en: [
    "Welcome to the Nexorium Ed Tech synthetic HLS test stream.",
    "Adaptive bitrate switching is active between 360p and 720p.",
    "End of synthetic test fixture.",
  ],
  hi: [
    "नेक्सोरियम एड टेक के सिंथेटिक HLS परीक्षण वीडियो में आपका स्वागत है।",
    "360p और 720p गुणवत्ता स्तरों के बीच स्विचिंग उपलब्ध है।",
    "सिंथेटिक परीक्षण वीडियो समाप्त।",
  ],
});

export class HlsFixtureError extends Error {
  constructor(message, { kind = "hls-fixture", tool = null, errors = [], cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "HlsFixtureError";
    this.kind = kind;
    this.tool = tool;
    this.errors = errors;
  }
}

export function getDefaultToolPaths(env = process.env) {
  return {
    ffmpegPath: env.HLS_FFMPEG_PATH?.trim() || "ffmpeg",
    ffprobePath: env.HLS_FFPROBE_PATH?.trim() || "ffprobe",
  };
}

/**
 * Runs a child process using an argument array only (never a concatenated shell
 * command string), so paths with spaces, Unicode, or Windows drive letters stay safe.
 */
export function runTool(command, args, { cwd = PROJECT_ROOT, env = process.env, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        command,
        args,
        status: result.status,
        signal: result.signal,
        stdout,
        stderr,
        error: result.error,
        timedOut,
      });
    };

    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({
        command,
        args,
        status: null,
        signal: null,
        stdout,
        stderr,
        error,
        timedOut,
      });
      return;
    }

    timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore kill failures on already-exited child processes.
      }
    }, timeoutMs);

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      finish({ status: null, signal: null, error });
    });
    child.on("close", (code, signal) => {
      finish({ status: code, signal, error: null });
    });
  });
}

function toolUnavailableError(tool, command, detail) {
  const label = tool === "ffprobe" ? "FFprobe" : "FFmpeg";
  return new HlsFixtureError(
    [
      `[HLS_${label.toUpperCase()}_UNAVAILABLE] ${label} executable "${command}" could not be run.`,
      detail ? `Detail: ${detail}` : null,
      INSTALL_GUIDANCE[tool],
    ]
      .filter(Boolean)
      .join("\n"),
    { kind: "tool-unavailable", tool }
  );
}

function toolCheckFailedError(tool, command, result) {
  const label = tool === "ffprobe" ? "FFprobe" : "FFmpeg";
  const detail = (result.stderr || result.stdout || "").trim().slice(-1000);
  return new HlsFixtureError(
    [
      `[HLS_${label.toUpperCase()}_UNAVAILABLE] ${label} executable "${command}" failed its version check.`,
      detail ? `Output: ${detail}` : null,
      INSTALL_GUIDANCE[tool],
    ]
      .filter(Boolean)
      .join("\n"),
    { kind: "tool-unavailable", tool }
  );
}

export async function verifyToolAvailable({ tool, command, runTool: execute = runTool, timeoutMs = 30_000 }) {
  const result = await execute(command, ["-version"], { timeoutMs });
  if (result.error) {
    if (result.error.code === "ENOENT") {
      throw toolUnavailableError(tool, command, result.error.message);
    }
    throw toolUnavailableError(tool, command, result.error.message || String(result.error));
  }
  if (result.status !== 0) {
    throw toolCheckFailedError(tool, command, result);
  }
  return (result.stdout || result.stderr).split(/\r?\n/)[0]?.trim() ?? "";
}

function assertSafeOutputDir(fixtureDir) {
  const resolved = path.resolve(fixtureDir);
  const projectRoot = path.resolve(PROJECT_ROOT);
  const protectedPaths = new Set(
    [
      path.parse(resolved).root,
      projectRoot,
      path.dirname(projectRoot),
      os.homedir(),
      path.join(projectRoot, "tests"),
      path.join(projectRoot, "tests", "fixtures"),
      path.join(projectRoot, "tests", "fixtures", "video"),
    ].map((item) => path.resolve(item))
  );
  if (protectedPaths.has(resolved)) {
    throw new HlsFixtureError(
      `[HLS_FIXTURE_UNSAFE_TARGET] Refusing to use protected directory "${resolved}" as an HLS fixture output directory. Choose a dedicated generated fixture directory.`,
      { kind: "unsafe-target" }
    );
  }
  return resolved;
}

function normalizeDurationSeconds(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
    throw new HlsFixtureError(
      `[HLS_FIXTURE_INVALID_ARGUMENT] Duration must be an integer between 1 and 600 seconds; received "${value}".`,
      { kind: "invalid-argument" }
    );
  }
  return parsed;
}

export function buildFfmpegArgs({ outputDir, durationSeconds = DEFAULT_DURATION_SECONDS }) {
  const duration = normalizeDurationSeconds(durationSeconds);
  return [
    "-y",
    "-hide_banner",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=1280x720:rate=${FRAME_RATE}:duration=${duration}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:sample_rate=${AUDIO_SAMPLE_RATE}:duration=${duration}`,
    "-filter_complex",
    "[0:v]split=2[v720in][v360in];[v360in]scale=640:360[v360out];[v720in]scale=1280:720[v720out]",
    "-map",
    "[v360out]",
    "-map",
    "1:a",
    "-map",
    "[v720out]",
    "-map",
    "1:a",
    "-c:v:0",
    "libx264",
    "-preset",
    "veryfast",
    "-b:v:0",
    "600k",
    "-maxrate:v:0",
    "700k",
    "-bufsize:v:0",
    "1200k",
    "-c:v:1",
    "libx264",
    "-preset",
    "veryfast",
    "-b:v:1",
    "1800k",
    "-maxrate:v:1",
    "2100k",
    "-bufsize:v:1",
    "3600k",
    "-g",
    "48",
    "-keyint_min",
    "48",
    "-sc_threshold",
    "0",
    "-c:a",
    "aac",
    "-b:a",
    "64k",
    "-ac",
    String(AUDIO_CHANNELS),
    "-f",
    "hls",
    "-hls_time",
    String(SEGMENT_DURATION_SECONDS),
    "-hls_playlist_type",
    "vod",
    "-hls_flags",
    "independent_segments",
    "-master_pl_name",
    "master.m3u8",
    "-var_stream_map",
    "v:0,a:0,name:360p v:1,a:1,name:720p",
    "-hls_segment_filename",
    path.join(outputDir, "v%v", "seg_%03d.ts"),
    path.join(outputDir, "v%v", "index.m3u8"),
  ];
}

function formatVttTimestamp(seconds) {
  const totalMs = Math.round(seconds * 1000);
  const milliseconds = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
}

export function buildCaptionFiles(durationSeconds = DEFAULT_DURATION_SECONDS) {
  const duration = normalizeDurationSeconds(durationSeconds);
  const boundaries = [0, duration / 3, (duration * 2) / 3, duration];
  const cues = (lines) =>
    lines
      .map((line, index) => {
        const start = formatVttTimestamp(boundaries[index]);
        const end = formatVttTimestamp(boundaries[index + 1]);
        return `${start} --> ${end}\n${line}`;
      })
      .join("\n\n");
  return {
    [CAPTION_FILES.en]: `WEBVTT\n\n${cues(CAPTION_TEXT.en)}\n`,
    [CAPTION_FILES.hi]: `WEBVTT\n\n${cues(CAPTION_TEXT.hi)}\n`,
  };
}

function normalizePlaylistText(text) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      if (line && !line.startsWith("#")) {
        return line.replace(/\\/g, "/");
      }
      return line;
    });
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

function normalizePlaylistFiles(targetDir) {
  const playlistPaths = [
    path.join(targetDir, "master.m3u8"),
    ...VARIANT_SPECS.map((spec) => path.join(targetDir, spec.name, "index.m3u8")),
  ];
  for (const playlistPath of playlistPaths) {
    if (!fs.existsSync(playlistPath)) continue;
    const raw = fs.readFileSync(playlistPath, "utf8");
    fs.writeFileSync(playlistPath, normalizePlaylistText(raw), "utf8");
  }
}

function writeCaptionFiles(targetDir, durationSeconds) {
  const files = buildCaptionFiles(durationSeconds);
  for (const [filename, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(targetDir, filename), content, "utf8");
  }
}

function isInsidePath(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel !== "" && !rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel);
}

function decodeUtf8Strict(buffer, label, errors) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (text.includes("\uFFFD")) {
      errors.push(`${label} contains a Unicode replacement character (U+FFFD).`);
    }
    return text;
  } catch {
    errors.push(`${label} is not valid UTF-8.`);
    return null;
  }
}

function readUtf8File(filePath, label, errors) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    errors.push(`Missing ${label}: ${filePath}`);
    return null;
  }
  let buffer;
  try {
    buffer = fs.readFileSync(filePath);
  } catch (error) {
    errors.push(`Unable to read ${label} "${filePath}": ${error.message}`);
    return null;
  }
  return decodeUtf8Strict(buffer, label, errors);
}

function playlistLines(text, label, errors) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines[0] !== "#EXTM3U") {
    errors.push(`${label} is missing the required #EXTM3U header.`);
  }
  return lines;
}

function parseAttributeList(raw) {
  const attrs = {};
  const regex = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let match;
  while ((match = regex.exec(raw)) !== null) {
    const key = match[1];
    const value = match[2]?.replace(/^"|"$/g, "") ?? "";
    if (key) attrs[key] = value;
  }
  return attrs;
}

function validateRelativePlaylistUri(uri, { label, baseDir, fixtureDir, errors }) {
  if (!uri) {
    errors.push(`${label} has an empty URI reference.`);
    return null;
  }
  if (uri.includes("\\")) {
    errors.push(`${label} URI "${uri}" must use forward-slash URL separators, not backslashes.`);
    return null;
  }
  if (uri.startsWith("/")) {
    errors.push(`${label} URI "${uri}" must be relative, not an absolute path.`);
    return null;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri)) {
    errors.push(`${label} URI "${uri}" must not reference external or non-relative locations.`);
    return null;
  }
  const resolved = path.resolve(baseDir, uri);
  if (!isInsidePath(fixtureDir, resolved)) {
    errors.push(`${label} URI "${uri}" escapes the fixture directory.`);
    return null;
  }
  return resolved;
}

function validateMasterPlaylist({ fixtureDir, errors }) {
  const masterPath = path.join(fixtureDir, "master.m3u8");
  const text = readUtf8File(masterPath, "master playlist (master.m3u8)", errors);
  if (text === null) return [];
  const lines = playlistLines(text, "master.m3u8", errors);
  const variants = [];
  const seenResolutions = new Set();

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line?.startsWith("#EXT-X-STREAM-INF:")) continue;
    const attrs = parseAttributeList(line.slice("#EXT-X-STREAM-INF:".length));
    const resolution = attrs.RESOLUTION;
    const resolutionMatch = resolution ? /^(\d+)x(\d+)$/.exec(resolution) : null;
    if (!resolutionMatch) {
      errors.push(`master.m3u8 has an #EXT-X-STREAM-INF entry without a valid RESOLUTION attribute.`);
    }
    const bandwidth = Number(attrs.BANDWIDTH);
    if (!Number.isFinite(bandwidth) || bandwidth <= 0) {
      errors.push(`master.m3u8 variant ${resolution ?? "(unknown resolution)"} has an invalid BANDWIDTH attribute.`);
    }
    let uriIndex = index + 1;
    while (uriIndex < lines.length && lines[uriIndex]?.startsWith("#")) {
      uriIndex += 1;
    }
    const uri = lines[uriIndex];
    if (!uri) {
      errors.push(`master.m3u8 has an #EXT-X-STREAM-INF entry without a variant playlist URI.`);
      continue;
    }
    index = uriIndex;
    const variantPath = validateRelativePlaylistUri(uri, {
      label: "master.m3u8 variant",
      baseDir: fixtureDir,
      fixtureDir,
      errors,
    });
    if (!resolutionMatch) continue;
    const width = Number(resolutionMatch[1]);
    const height = Number(resolutionMatch[2]);
    if (seenResolutions.has(resolution)) {
      errors.push(`master.m3u8 contains duplicate RESOLUTION=${resolution} variants.`);
    }
    seenResolutions.add(resolution);
    if (!variantPath) continue;
    if (!fs.existsSync(variantPath) || !fs.statSync(variantPath).isFile()) {
      errors.push(`Broken reference in master.m3u8: variant playlist "${uri}" does not exist.`);
      continue;
    }
    variants.push({
      relUri: uri,
      resolution,
      width,
      height,
      variantPath,
    });
  }

  if (variants.length === 0 && !errors.some((message) => message.includes("master.m3u8"))) {
    errors.push("master.m3u8 does not declare any variant playlists.");
  }
  for (const spec of VARIANT_SPECS) {
    if (!seenResolutions.has(spec.resolution)) {
      errors.push(
        `master.m3u8 is missing the required ${spec.resolution} (${spec.width}x${spec.height}) variant.`
      );
    }
  }
  return variants;
}

function validateVariantPlaylist({
  variant,
  fixtureDir,
  expectedDurationSeconds,
  errors,
}) {
  const label = `variant playlist ${variant.relUri}`;
  const text = readUtf8File(variant.variantPath, label, errors);
  if (text === null) return null;
  const lines = playlistLines(text, label, errors);
  let hasVersion = false;
  let hasTargetDuration = false;
  let targetDuration = null;
  let hasMediaSequence = false;
  let hasVodType = false;
  let hasIndependentSegments = false;
  let hasEndList = false;
  let pendingDuration = null;
  let totalDuration = 0;
  const segments = [];
  const segmentPaths = new Set();

  for (const line of lines) {
    if (line.startsWith("#EXT-X-VERSION:")) {
      hasVersion = true;
    } else if (line.startsWith("#EXT-X-TARGETDURATION:")) {
      hasTargetDuration = true;
      targetDuration = Number(line.slice("#EXT-X-TARGETDURATION:".length));
      if (!Number.isInteger(targetDuration) || targetDuration <= 0) {
        errors.push(`${label} has an invalid #EXT-X-TARGETDURATION value.`);
      }
    } else if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
      hasMediaSequence = true;
    } else if (line === "#EXT-X-PLAYLIST-TYPE:VOD") {
      hasVodType = true;
    } else if (line === "#EXT-X-INDEPENDENT-SEGMENTS") {
      hasIndependentSegments = true;
    } else if (line === "#EXT-X-ENDLIST") {
      hasEndList = true;
    } else if (line.startsWith("#EXTINF:")) {
      const rawDuration = line.slice("#EXTINF:".length).split(",")[0];
      const duration = Number(rawDuration);
      if (!Number.isFinite(duration) || duration <= 0) {
        errors.push(`${label} has an invalid #EXTINF duration "${rawDuration}".`);
      } else {
        if (Math.abs(duration - SEGMENT_DURATION_SECONDS) > 0.5) {
          errors.push(
            `${label} has a segment duration of ${duration}s; expected approximately ${SEGMENT_DURATION_SECONDS}s.`
          );
        }
        pendingDuration = duration;
      }
    } else if (!line.startsWith("#")) {
      if (pendingDuration === null) {
        errors.push(`${label} has media URI "${line}" without a preceding #EXTINF duration.`);
        continue;
      }
      const segmentPath = validateRelativePlaylistUri(line, {
        label: `${label} media segment`,
        baseDir: path.dirname(variant.variantPath),
        fixtureDir,
        errors,
      });
      if (segmentPath) {
        if (!/\.ts$/i.test(line)) {
          errors.push(`${label} media URI "${line}" must reference an MPEG-TS (.ts) segment.`);
        }
        if (segmentPaths.has(segmentPath)) {
          errors.push(`${label} references media segment "${line}" more than once.`);
        }
        segmentPaths.add(segmentPath);
        if (!fs.existsSync(segmentPath) || !fs.statSync(segmentPath).isFile()) {
          errors.push(`Broken reference in ${label}: media segment "${line}" does not exist.`);
        } else {
          const size = fs.statSync(segmentPath).size;
          if (size <= 0) {
            errors.push(`Media segment "${line}" referenced by ${label} is empty.`);
          }
          segments.push({ uri: line, path: segmentPath, duration: pendingDuration, size });
        }
      }
      totalDuration += pendingDuration;
      pendingDuration = null;
    }
  }

  if (pendingDuration !== null) {
    errors.push(`${label} ends with an #EXTINF entry that has no media URI.`);
  }
  if (!hasVersion) errors.push(`${label} is missing #EXT-X-VERSION.`);
  if (!hasTargetDuration) errors.push(`${label} is missing #EXT-X-TARGETDURATION.`);
  if (hasTargetDuration && targetDuration !== SEGMENT_DURATION_SECONDS) {
    errors.push(
      `${label} has #EXT-X-TARGETDURATION:${targetDuration}; expected ${SEGMENT_DURATION_SECONDS}.`
    );
  }
  if (!hasMediaSequence) errors.push(`${label} is missing #EXT-X-MEDIA-SEQUENCE.`);
  if (!hasVodType) errors.push(`${label} must declare #EXT-X-PLAYLIST-TYPE:VOD.`);
  if (!hasIndependentSegments) {
    errors.push(`${label} is missing #EXT-X-INDEPENDENT-SEGMENTS for aligned keyframes.`);
  }
  if (!hasEndList) errors.push(`${label} is missing #EXT-X-ENDLIST.`);
  if (segments.length === 0) errors.push(`${label} does not list any valid media segments.`);
  const expectedSegmentCount = Math.max(
    1,
    Math.round(expectedDurationSeconds / SEGMENT_DURATION_SECONDS)
  );
  if (segments.length > 0 && segments.length !== expectedSegmentCount) {
    errors.push(
      `${label} has ${segments.length} media segments; expected ${expectedSegmentCount} for ${expectedDurationSeconds}s at ${SEGMENT_DURATION_SECONDS}s per segment.`
    );
  }
  if (
    segments.length > 0 &&
    Math.abs(totalDuration - expectedDurationSeconds) > DURATION_TOLERANCE_SECONDS
  ) {
    errors.push(
      `${label} playlist duration ${totalDuration}s is outside the allowed tolerance for ${expectedDurationSeconds}s.`
    );
  }
  return {
    ...variant,
    targetDuration,
    totalDuration,
    segments,
  };
}

function parseVttTimestamp(raw) {
  const match = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(raw);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const milliseconds = Number(match[4]);
  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

function validateCaptionFile({ filename, language, fixtureDir, expectedDurationSeconds, errors }) {
  const filePath = path.join(fixtureDir, filename);
  const text = readUtf8File(filePath, `${language} WebVTT captions (${filename})`, errors);
  if (text === null) return null;
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (lines[0]?.trim() !== "WEBVTT") {
    errors.push(`${filename} is missing the required WEBVTT header.`);
  }
  const cues = [];
  let previousEnd = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.trim() ?? "";
    if (!line.includes("-->")) continue;
    const match = /^(\d{2}:\d{2}:\d{2}\.\d{3}) --> (\d{2}:\d{2}:\d{2}\.\d{3})$/.exec(line);
    if (!match) {
      errors.push(`${filename} has an invalid WebVTT timestamp line "${line}".`);
      continue;
    }
    const start = parseVttTimestamp(match[1]);
    const end = parseVttTimestamp(match[2]);
    if (start === null || end === null) {
      errors.push(`${filename} has an invalid WebVTT timestamp line "${line}".`);
      continue;
    }
    if (end <= start) {
      errors.push(`${filename} has a cue whose end time is not after its start time: "${line}".`);
    }
    if (start < previousEnd - 0.0005) {
      errors.push(`${filename} has overlapping WebVTT cues near "${line}".`);
    }
    if (end > expectedDurationSeconds + DURATION_TOLERANCE_SECONDS) {
      errors.push(
        `${filename} has a cue ending at ${end}s, beyond the ${expectedDurationSeconds}s media duration tolerance.`
      );
    }
    previousEnd = Math.max(previousEnd, end);
    const nextLine = lines[index + 1]?.trim() ?? "";
    if (!nextLine || nextLine.includes("-->")) {
      errors.push(`${filename} has a cue at "${line}" without caption text.`);
    } else {
      cues.push(nextLine);
    }
  }
  if (cues.length === 0) {
    errors.push(`${filename} does not contain any valid WebVTT caption cues.`);
  }
  if (
    cues.length > 0 &&
    previousEnd < expectedDurationSeconds - DURATION_TOLERANCE_SECONDS
  ) {
    errors.push(
      `${filename} captions end at ${previousEnd}s; expected coverage to approximately ${expectedDurationSeconds}s.`
    );
  }
  const joined = cues.join("\n");
  if (language === "Hindi" && !/[\u0900-\u097F]/.test(joined)) {
    errors.push(`${filename} must contain valid UTF-8 Devanagari caption text.`);
  }
  if (language === "English" && !/[A-Za-z]/.test(joined)) {
    errors.push(`${filename} must contain English caption text.`);
  }
  if (/(?:Ã.|Â.|â€|à¤|à¥)/.test(joined)) {
    errors.push(`${filename} appears to contain mojibake/encoding corruption.`);
  }
  return { filename, cues: cues.length, chars: text.length };
}

function parseFrameRate(raw) {
  if (!raw) return null;
  const [numerator, denominator = "1"] = raw.split("/");
  const n = Number(numerator);
  const d = Number(denominator);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  return n / d;
}

function probeErrorMessage(result) {
  const detail = `${result.stderr || ""}\n${result.stdout || ""}\n${result.error?.message || ""}`.trim();
  return detail.slice(-1200) || `ffprobe exited with status ${result.status}`;
}

async function probeVariantMedia({
  variant,
  ffprobePath,
  runTool: execute,
  timeoutMs,
  errors,
}) {
  const args = [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    variant.variantPath,
  ];
  const result = await execute(ffprobePath, args, { timeoutMs });
  if (result.error || result.status !== 0) {
    errors.push(
      `FFprobe failed to inspect ${variant.relUri}: ${probeErrorMessage(result)}`
    );
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    errors.push(`FFprobe returned invalid JSON for ${variant.relUri}: ${error.message}`);
    return null;
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.find((stream) => stream.codec_type === "audio");
  if (!video) {
    errors.push(`${variant.relUri} has no video stream according to FFprobe.`);
  } else {
    if (video.codec_name !== "h264") {
      errors.push(`${variant.relUri} video codec is "${video.codec_name}", expected H.264 (h264).`);
    }
    if (Number(video.width) !== variant.width || Number(video.height) !== variant.height) {
      errors.push(
        `${variant.relUri} resolution is ${video.width}x${video.height}, expected ${variant.width}x${variant.height}.`
      );
    }
    const frameRate = parseFrameRate(video.avg_frame_rate) ?? parseFrameRate(video.r_frame_rate);
    if (frameRate === null || Math.abs(frameRate - FRAME_RATE) > 0.01) {
      errors.push(
        `${variant.relUri} frame rate is ${video.avg_frame_rate || video.r_frame_rate}, expected ${FRAME_RATE} FPS.`
      );
    }
  }
  if (!audio) {
    errors.push(`${variant.relUri} has no audio stream according to FFprobe.`);
  } else {
    if (audio.codec_name !== "aac") {
      errors.push(`${variant.relUri} audio codec is "${audio.codec_name}", expected AAC (aac).`);
    }
    if (Number(audio.sample_rate) !== AUDIO_SAMPLE_RATE) {
      errors.push(
        `${variant.relUri} audio sample rate is ${audio.sample_rate} Hz, expected ${AUDIO_SAMPLE_RATE} Hz.`
      );
    }
    if (Number(audio.channels) !== AUDIO_CHANNELS) {
      errors.push(
        `${variant.relUri} audio channel count is ${audio.channels}, expected ${AUDIO_CHANNELS}.`
      );
    }
  }
  const duration = Number(parsed.format?.duration);
  if (!Number.isFinite(duration)) {
    errors.push(`${variant.relUri} format duration is missing from FFprobe output.`);
  } else if (Math.abs(duration - variant.expectedDurationSeconds) > DURATION_TOLERANCE_SECONDS) {
    errors.push(
      `${variant.relUri} FFprobe duration ${duration}s is outside the allowed tolerance for ${variant.expectedDurationSeconds}s.`
    );
  }
  return {
    relUri: variant.relUri,
    resolution: variant.resolution,
    width: video?.width ?? null,
    height: video?.height ?? null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    sampleRate: audio ? Number(audio.sample_rate) : null,
    frameRate: video ? parseFrameRate(video.avg_frame_rate) ?? parseFrameRate(video.r_frame_rate) : null,
    durationSeconds: Number.isFinite(duration) ? duration : null,
    playlistDurationSeconds: variant.totalDuration,
    segmentCount: variant.segments.length,
  };
}

export async function validateHlsFixture(options = {}) {
  const fixtureDir = path.resolve(options.fixtureDir ?? DEFAULT_OUTPUT_DIR);
  const ffprobePath =
    options.ffprobePath ?? getDefaultToolPaths().ffprobePath;
  const expectedDurationSeconds = normalizeDurationSeconds(
    options.expectedDurationSeconds ?? DEFAULT_DURATION_SECONDS
  );
  const execute = options.runTool ?? runTool;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const errors = [];

  if (!fs.existsSync(fixtureDir) || !fs.statSync(fixtureDir).isDirectory()) {
    errors.push(`Generated HLS fixture directory is missing: ${fixtureDir}`);
  } else {
    const variants = validateMasterPlaylist({ fixtureDir, errors });
    const validatedVariants = [];
    for (const variant of variants) {
      validatedVariants.push(
        validateVariantPlaylist({
          variant,
          fixtureDir,
          expectedDurationSeconds,
          errors,
        })
      );
    }
    const captions = [];
    for (const [language, filename] of Object.entries({
      English: CAPTION_FILES.en,
      Hindi: CAPTION_FILES.hi,
    })) {
      const result = validateCaptionFile({
        filename,
        language,
        fixtureDir,
        expectedDurationSeconds,
        errors,
      });
      if (result) captions.push(result);
    }
    if (errors.length === 0) {
      // FFprobe is mandatory: file existence alone is never treated as valid.
      await verifyToolAvailable({
        tool: "ffprobe",
        command: ffprobePath,
        runTool: execute,
        timeoutMs: Math.min(timeoutMs, 30_000),
      });
      const probed = [];
      for (const variant of validatedVariants) {
        if (!variant) continue;
        const info = await probeVariantMedia({
          variant: { ...variant, expectedDurationSeconds },
          ffprobePath,
          runTool: execute,
          timeoutMs,
          errors,
        });
        if (info) probed.push(info);
      }
      if (errors.length === 0) {
        return {
          fixtureDir,
          expectedDurationSeconds,
          variants: probed,
          captions,
          segmentCount: validatedVariants.reduce(
            (total, variant) => total + (variant?.segments.length ?? 0),
            0
          ),
        };
      }
    }
  }

  throw new HlsFixtureError(
    [
      `[HLS_FIXTURE_INVALID] HLS fixture validation failed for "${fixtureDir}":`,
      ...errors.map((message) => `  - ${message}`),
      'Run "npm run fixtures:hls:prepare" to generate or repair the fixtures.',
    ].join("\n"),
    { kind: "validation", errors }
  );
}

function generationFailedError(detail, cause) {
  return new HlsFixtureError(
    [
      "[HLS_FIXTURE_GENERATION_FAILED] FFmpeg failed while generating synthetic HLS fixtures.",
      detail,
      "Existing valid fixtures (if present) were preserved and temporary staging output was removed.",
      "Fix the FFmpeg error and rerun: npm run fixtures:hls:generate",
    ]
      .filter(Boolean)
      .join("\n"),
    { kind: "generation-failed", cause }
  );
}

function cleanupOwnedDirectory(directory, parentDir, expectedPrefix) {
  if (!directory) return;
  const resolved = path.resolve(directory);
  const parent = path.resolve(parentDir);
  if (path.dirname(resolved) !== parent || !path.basename(resolved).startsWith(expectedPrefix)) {
    return;
  }
  try {
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup of this invocation's own staging/backup directory.
  }
}

function cleanupOrphanOwnedArtifacts(parentDir, prefixes) {
  const parent = path.resolve(parentDir);
  let entries;
  try {
    entries = fs.readdirSync(parent, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!prefixes.some((prefix) => entry.name.startsWith(prefix))) continue;
    const candidate = path.join(parent, entry.name);
    if (path.dirname(path.resolve(candidate)) !== parent) continue;
    try {
      fs.rmSync(candidate, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of generator-owned staging/backup directories.
    }
  }
}

async function generateHlsFixtureLocked(options = {}) {
  const fixtureDir = assertSafeOutputDir(options.fixtureDir ?? DEFAULT_OUTPUT_DIR);
  const durationSeconds = normalizeDurationSeconds(
    options.durationSeconds ?? DEFAULT_DURATION_SECONDS
  );
  const { ffmpegPath, ffprobePath } = getDefaultToolPaths();
  const ffmpegCommand = options.ffmpegPath ?? ffmpegPath;
  const ffprobeCommand = options.ffprobePath ?? ffprobePath;
  const execute = options.runTool ?? runTool;
  const parentDir = path.dirname(fixtureDir);
  const baseName = path.basename(fixtureDir);
  const stagingPrefix = `.${baseName}.staging-`;
  const backupPrefix = `.${baseName}.backup-`;
  fs.mkdirSync(parentDir, { recursive: true });
  const stagingDir = fs.mkdtempSync(path.join(parentDir, stagingPrefix));
  let backupDir = null;
  let stagingStillOwned = stagingDir;

  try {
    for (const spec of VARIANT_SPECS) {
      fs.mkdirSync(path.join(stagingDir, spec.name), { recursive: true });
    }

    await verifyToolAvailable({
      tool: "ffmpeg",
      command: ffmpegCommand,
      runTool: execute,
      timeoutMs: 30_000,
    });
    await verifyToolAvailable({
      tool: "ffprobe",
      command: ffprobeCommand,
      runTool: execute,
      timeoutMs: 30_000,
    });

    const args = buildFfmpegArgs({ outputDir: stagingDir, durationSeconds });
    const result = await execute(ffmpegCommand, args, {
      timeoutMs: options.generationTimeoutMs ?? 300_000,
    });
    if (result.error) {
      if (result.error.code === "ENOENT") {
        throw toolUnavailableError("ffmpeg", ffmpegCommand, result.error.message);
      }
      throw generationFailedError(result.error.message || String(result.error), result.error);
    }
    if (result.status !== 0) {
      const stderr = (result.stderr || "").trim();
      const detail = [
        `FFmpeg exited with code ${result.status}${result.timedOut ? " after timing out" : ""}.`,
        stderr ? `FFmpeg output (tail):\n${stderr.slice(-3000)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      throw generationFailedError(detail);
    }

    normalizePlaylistFiles(stagingDir);
    writeCaptionFiles(stagingDir, durationSeconds);

    let summary;
    try {
      summary = await validateHlsFixture({
        fixtureDir: stagingDir,
        ffprobePath: ffprobeCommand,
        expectedDurationSeconds: durationSeconds,
        runTool: execute,
        timeoutMs: options.probeTimeoutMs ?? 60_000,
      });
    } catch (validationError) {
      if (validationError instanceof HlsFixtureError && validationError.kind === "tool-unavailable") {
        throw validationError;
      }
      throw generationFailedError(
        `Generated output failed fixture validation before publication:\n${validationError.message}`,
        validationError
      );
    }

    if (fs.existsSync(fixtureDir)) {
      backupDir = path.join(
        parentDir,
        `${backupPrefix}${process.pid}-${crypto.randomBytes(4).toString("hex")}`
      );
      fs.renameSync(fixtureDir, backupDir);
    }
    try {
      fs.renameSync(stagingDir, fixtureDir);
      stagingStillOwned = null;
    } catch (swapError) {
      if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(fixtureDir)) {
        try {
          fs.renameSync(backupDir, fixtureDir);
          backupDir = null;
        } catch {
          // Preserve the original error below; backup remains for manual recovery.
        }
      }
      throw generationFailedError(
        `Unable to publish generated fixtures to "${fixtureDir}": ${swapError.message}`,
        swapError
      );
    }
    if (backupDir) {
      cleanupOwnedDirectory(backupDir, parentDir, backupPrefix);
      backupDir = null;
    }
    cleanupOrphanOwnedArtifacts(parentDir, [stagingPrefix, backupPrefix]);

    return {
      fixtureDir,
      durationSeconds,
      summary: {
        ...summary,
        fixtureDir,
        expectedDurationSeconds: durationSeconds,
      },
    };
  } catch (error) {
    cleanupOwnedDirectory(stagingStillOwned, parentDir, stagingPrefix);
    if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(fixtureDir)) {
      try {
        fs.renameSync(backupDir, fixtureDir);
      } catch {
        // Best-effort restore; original error still surfaces.
      }
    } else if (backupDir && fs.existsSync(backupDir)) {
      cleanupOwnedDirectory(backupDir, parentDir, backupPrefix);
    }
    throw error;
  }
}

function lockPathFor(fixtureDir, lockDir) {
  const normalized = process.platform === "win32" ? path.resolve(fixtureDir).toLowerCase() : path.resolve(fixtureDir);
  const digest = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 24);
  return path.join(lockDir, `nexorium-hls-fixture-${digest}.lock`);
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function acquireFixtureLock(fixtureDir, options = {}) {
  const lockDir = options.lockDir ?? os.tmpdir();
  const timeoutMs = options.lockTimeoutMs ?? 180_000;
  const staleMs = options.lockStaleMs ?? 10 * 60_000;
  const pollMs = options.lockPollMs ?? 100;
  await fsp.mkdir(lockDir, { recursive: true });
  const lockPath = lockPathFor(fixtureDir, lockDir);
  const startedAt = Date.now();

  for (;;) {
    try {
      const token = crypto.randomBytes(8).toString("hex");
      const handle = await fsp.open(lockPath, "wx");
      try {
        await handle.writeFile(
          JSON.stringify({
            token,
            pid: process.pid,
            target: path.resolve(fixtureDir),
            acquiredAt: new Date().toISOString(),
          }),
          "utf8"
        );
      } finally {
        await handle.close();
      }
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        try {
          const raw = await fsp.readFile(lockPath, "utf8");
          const info = JSON.parse(raw);
          if (info.token !== token) return;
          await fsp.rm(lockPath, { force: true });
        } catch {
          // Lock is already gone or was replaced; do not remove another process's lock.
        }
      };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      let stale = false;
      try {
        const raw = await fsp.readFile(lockPath, "utf8");
        const info = JSON.parse(raw);
        const age = Date.now() - Date.parse(info.acquiredAt);
        if (
          !Number.isInteger(info.pid) ||
          !Number.isFinite(age) ||
          age > staleMs ||
          !isProcessAlive(info.pid)
        ) {
          stale = true;
        }
      } catch {
        try {
          const stat = await fsp.stat(lockPath);
          if (Date.now() - stat.mtimeMs > staleMs) stale = true;
        } catch {
          // Lock file disappeared while reading; retry immediately.
          continue;
        }
      }
      if (stale) {
        try {
          await fsp.rm(lockPath, { force: true });
        } catch {
          // Another waiter may have removed it first.
        }
        continue;
      }
      if (Date.now() - startedAt > timeoutMs) {
        throw new HlsFixtureError(
          `[HLS_FIXTURE_LOCK_TIMEOUT] Timed out after ${timeoutMs}ms waiting for another HLS fixture preparation to finish (lock: ${lockPath}).`,
          { kind: "lock-timeout" }
        );
      }
      await delay(pollMs);
    }
  }
}

export async function generateHlsFixture(options = {}) {
  const fixtureDir = assertSafeOutputDir(options.fixtureDir ?? DEFAULT_OUTPUT_DIR);
  const startedAt = Date.now();
  const release = await acquireFixtureLock(fixtureDir, options);
  try {
    const result = await generateHlsFixtureLocked({ ...options, fixtureDir });
    return {
      ...result,
      status: "generated",
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    await release();
  }
}

export async function prepareHlsFixture(options = {}) {
  const fixtureDir = assertSafeOutputDir(options.fixtureDir ?? DEFAULT_OUTPUT_DIR);
  const expectedDurationSeconds = normalizeDurationSeconds(
    options.durationSeconds ?? DEFAULT_DURATION_SECONDS
  );
  const { ffprobePath } = getDefaultToolPaths();
  const ffprobeCommand = options.ffprobePath ?? ffprobePath;
  const startedAt = Date.now();
  const release = await acquireFixtureLock(fixtureDir, options);

  try {
    try {
      const summary = await validateHlsFixture({
        fixtureDir,
        ffprobePath: ffprobeCommand,
        expectedDurationSeconds,
        runTool: options.runTool,
        timeoutMs: options.probeTimeoutMs,
      });
      const baseName = path.basename(fixtureDir);
      cleanupOrphanOwnedArtifacts(path.dirname(fixtureDir), [
        `.${baseName}.staging-`,
        `.${baseName}.backup-`,
      ]);
      return {
        status: "reused",
        fixtureDir,
        durationSeconds: expectedDurationSeconds,
        summary,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      if (
        error instanceof HlsFixtureError &&
        error.kind === "tool-unavailable"
      ) {
        throw error;
      }
      // Missing or invalid fixtures recover by generating into validated staging output.
    }

    const result = await generateHlsFixtureLocked({
      ...options,
      fixtureDir,
      durationSeconds: expectedDurationSeconds,
    });
    return {
      ...result,
      status: "generated",
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    await release();
  }
}

export function summarizeFixtureResult(result) {
  const summary = result.summary;
  const variants = summary.variants
    .map(
      (variant) =>
        `${variant.resolution} ${variant.videoCodec}/${variant.audioCodec} ${variant.durationSeconds}s (${variant.segmentCount} segments)`
    )
    .join("; ");
  return `[hls-fixtures] ${result.status === "reused" ? "Reused valid" : "Generated and validated"} fixtures in "${result.fixtureDir}" (${result.elapsedMs}ms): ${variants}.`;
}

export function parseCliOptions(argv) {
  const options = { help: false };
  const valueFlags = new Map([
    ["--output-dir", "outputDir"],
    ["--dir", "outputDir"],
    ["--duration-seconds", "durationSeconds"],
    ["--ffmpeg", "ffmpegPath"],
    ["--ffprobe", "ffprobePath"],
    ["--lock-timeout-ms", "lockTimeoutMs"],
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) continue;
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (!token.startsWith("-")) {
      throw new HlsFixtureError(
        `[HLS_FIXTURE_INVALID_ARGUMENT] Unexpected positional argument "${token}".`,
        { kind: "invalid-argument" }
      );
    }
    const equalsIndex = token.indexOf("=");
    const flag = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
    const inlineValue = equalsIndex === -1 ? null : token.slice(equalsIndex + 1);
    const property = valueFlags.get(flag);
    if (!property) {
      throw new HlsFixtureError(
        `[HLS_FIXTURE_INVALID_ARGUMENT] Unknown option "${flag}".`,
        { kind: "invalid-argument" }
      );
    }
    const value = inlineValue ?? argv[index + 1];
    if (value === undefined || (inlineValue === null && value.startsWith("-"))) {
      throw new HlsFixtureError(
        `[HLS_FIXTURE_INVALID_ARGUMENT] Option "${flag}" requires a value.`,
        { kind: "invalid-argument" }
      );
    }
    if (inlineValue === null) index += 1;
    options[property] = value;
  }
  return options;
}

export function formatCliError(error) {
  if (error instanceof HlsFixtureError) return error.message;
  if (error instanceof Error) return error.stack || error.message;
  return String(error);
}
