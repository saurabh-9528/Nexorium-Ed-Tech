import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";

export const MAX_VERIFICATION_DOC_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_VERIFICATION_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedVerificationMimeType = (typeof ALLOWED_VERIFICATION_MIME_TYPES)[number];

export interface ValidatedFileResult {
  mimeType: AllowedVerificationMimeType;
  extension: "pdf" | "jpg" | "png" | "webp";
  sizeBytes: number;
  buffer: Buffer;
}

function detectMimeFromMagicBytes(buf: Buffer): {
  mimeType: AllowedVerificationMimeType;
  extension: "pdf" | "jpg" | "png" | "webp";
} | null {
  if (buf.length < 12) {
    return null;
  }

  // PDF: %PDF- (0x25 0x50 0x44 0x46 0x2D)
  if (
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return { mimeType: "application/pdf", extension: "pdf" };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: "image/png", extension: "png" };
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }

  return null;
}

/**
 * Validates file size, declared MIME type, and actual magic bytes.
 * Rejects mismatched MIME types, HTML/SVG, scripts, and executables.
 */
export function validateVerificationDocumentBuffer(
  buffer: Buffer,
  declaredMimeType: string
): ValidatedFileResult {
  if (buffer.length === 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Empty files are not allowed. Please upload a valid document."
    );
  }

  if (buffer.length > MAX_VERIFICATION_DOC_BYTES) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "File size exceeds the maximum allowed limit of 5 MB."
    );
  }

  const normalizedDeclared = declaredMimeType.toLowerCase().trim();
  if (
    !(ALLOWED_VERIFICATION_MIME_TYPES as readonly string[]).includes(normalizedDeclared)
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP."
    );
  }

  const detected = detectMimeFromMagicBytes(buffer);
  if (!detected) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Invalid or corrupted file signature. Executables, scripts, and SVG/HTML files are not permitted."
    );
  }

  if (detected.mimeType !== normalizedDeclared) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "File content does not match the declared MIME type."
    );
  }

  return {
    mimeType: detected.mimeType,
    extension: detected.extension,
    sizeBytes: buffer.length,
    buffer,
  };
}

export function buildSafeVerificationStoragePath(
  userId: string,
  extension: "pdf" | "jpg" | "png" | "webp"
): string {
  return `${userId}/${crypto.randomUUID()}.${extension}`;
}

export const MAX_ASSIGNMENT_SUBMISSION_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_SUBMISSION_MIME_TYPES = [
  "application/pdf",
  "application/zip",
  "application/x-zip-compressed",
  "image/jpeg",
  "image/png",
  "text/plain",
  "application/json",
  "text/markdown",
] as const;

export type SubmissionExtension = "pdf" | "zip" | "jpg" | "png" | "txt" | "json" | "md";

export function validateAssignmentSubmissionBuffer(
  buffer: Buffer,
  declaredMimeType: string
): { mimeType: string; extension: SubmissionExtension; sizeBytes: number; buffer: Buffer } {
  if (buffer.length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "Uploaded submission file is empty.");
  }

  if (buffer.length > MAX_ASSIGNMENT_SUBMISSION_BYTES) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Submission file size exceeds the maximum allowed limit of 10 MB."
    );
  }

  const normalized = declaredMimeType.toLowerCase().trim();
  if (!(ALLOWED_SUBMISSION_MIME_TYPES as readonly string[]).includes(normalized)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Unsupported submission file type. Allowed: PDF, ZIP, PNG, JPEG, TXT, JSON, Markdown."
    );
  }

  // Binary magic-byte checks
  if (normalized === "application/pdf") {
    const isPdf =
      buffer.length >= 5 &&
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d;
    if (!isPdf) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid PDF file signature.");
    }
    return { mimeType: normalized, extension: "pdf", sizeBytes: buffer.length, buffer };
  }

  if (normalized === "application/zip" || normalized === "application/x-zip-compressed") {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    if (!isZip) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid ZIP archive signature.");
    }
    return { mimeType: "application/zip", extension: "zip", sizeBytes: buffer.length, buffer };
  }

  if (normalized === "image/jpeg" || normalized === "image/png") {
    const img = validateVerificationDocumentBuffer(buffer, normalized);
    return {
      mimeType: img.mimeType,
      extension: img.extension === "jpg" ? "jpg" : "png",
      sizeBytes: img.sizeBytes,
      buffer: img.buffer,
    };
  }

  // Text-based formats: block null bytes (binary payloads).
  // Uploaded submissions are served from private buckets as attachments, never rendered as HTML.
  if (buffer.includes(0x00)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Binary content is not allowed in text submissions.");
  }

  const ext: SubmissionExtension =
    normalized === "application/json"
      ? "json"
      : normalized === "text/markdown"
        ? "md"
        : "txt";

  return { mimeType: normalized, extension: ext, sizeBytes: buffer.length, buffer };
}

export function buildSafeSubmissionStoragePath(
  userId: string,
  extension: SubmissionExtension
): string {
  return `${userId}/${crypto.randomUUID()}.${extension}`;
}

export function validateResumePdfBuffer(
  buffer: Buffer,
  declaredMimeType: string
): { mimeType: "application/pdf"; extension: "pdf"; sizeBytes: number; buffer: Buffer } {
  const validated = validateVerificationDocumentBuffer(buffer, declaredMimeType);
  if (validated.mimeType !== "application/pdf") {
    throw new ApiError(400, "VALIDATION_ERROR", "Resume must be a valid PDF file.");
  }
  return {
    mimeType: "application/pdf",
    extension: "pdf",
    sizeBytes: validated.sizeBytes,
    buffer: validated.buffer,
  };
}

export function buildSafeResumeStoragePath(userId: string): string {
  return `${userId}/${crypto.randomUUID()}.pdf`;
}
