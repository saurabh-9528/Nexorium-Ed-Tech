import { describe, expect, it } from "vitest";
import {
  MAX_VERIFICATION_DOC_BYTES,
  validateVerificationDocumentBuffer,
} from "@/shared/lib/file-validation";

describe("file-validation: magic-byte verification", () => {
  it("accepts valid PDF, JPEG, PNG, and WebP buffers", () => {
    const pdf = Buffer.from("%PDF-1.4\n%test-content-1234", "ascii");
    expect(validateVerificationDocumentBuffer(pdf, "application/pdf").extension).toBe(
      "pdf"
    );

    const jpg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    expect(validateVerificationDocumentBuffer(jpg, "image/jpeg").extension).toBe("jpg");

    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    expect(validateVerificationDocumentBuffer(png, "image/png").extension).toBe("png");

    const webp = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "ascii");
    expect(validateVerificationDocumentBuffer(webp, "image/webp").extension).toBe("webp");
  });

  it("rejects HTML/script/executable disguised as PDF or JPEG", () => {
    const fakePdf = Buffer.from("<html><script>alert(1)</script></html>", "ascii");
    expect(() =>
      validateVerificationDocumentBuffer(fakePdf, "application/pdf")
    ).toThrowError(/Invalid or corrupted file signature/);

    const exeAsJpg = Buffer.from("MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00", "ascii");
    expect(() =>
      validateVerificationDocumentBuffer(exeAsJpg, "image/jpeg")
    ).toThrowError(/Invalid or corrupted file signature/);
  });

  it("rejects mismatched MIME type (PNG bytes declared as PDF)", () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    expect(() =>
      validateVerificationDocumentBuffer(png, "application/pdf")
    ).toThrowError(/does not match the declared MIME type/);
  });

  it("rejects oversized files (> 5 MB)", () => {
    const oversized = Buffer.alloc(MAX_VERIFICATION_DOC_BYTES + 1, 0x25);
    expect(() =>
      validateVerificationDocumentBuffer(oversized, "application/pdf")
    ).toThrowError(/exceeds the maximum allowed limit/);
  });

  it.each([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
  ])("rejects zero-byte %s files (DEFECT-P05C-02)", (mimeType) => {
    expect(() =>
      validateVerificationDocumentBuffer(Buffer.alloc(0), mimeType)
    ).toThrowError("Empty files are not allowed. Please upload a valid document.");
  });

  it("rejects unsupported plain text files (DEFECT-P05C-02)", () => {
    expect(() =>
      validateVerificationDocumentBuffer(Buffer.from("plain text doc", "utf8"), "text/plain")
    ).toThrowError(/Unsupported file type/);
  });

  it("accepts a valid PDF exactly 5 MiB in size (DEFECT-P05C-02)", () => {
    const exactLimit = Buffer.alloc(MAX_VERIFICATION_DOC_BYTES, 0x20);
    Buffer.from("%PDF-1.4\n", "ascii").copy(exactLimit, 0);
    const result = validateVerificationDocumentBuffer(exactLimit, "application/pdf");
    expect(result.sizeBytes).toBe(MAX_VERIFICATION_DOC_BYTES);
    expect(result.extension).toBe("pdf");
  });
});
