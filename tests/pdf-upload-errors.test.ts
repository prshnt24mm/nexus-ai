import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = { generateContent: generateContentMock };
  },
  Type: {
    ARRAY: "ARRAY",
    BOOLEAN: "BOOLEAN",
    INTEGER: "INTEGER",
    NUMBER: "NUMBER",
    OBJECT: "OBJECT",
    STRING: "STRING",
  },
}));

import { extractDocumentText } from "../api/_lib/gemini";

const originalGeminiKey = process.env.GEMINI_API_KEY;

function createBlankPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

describe("PDF upload error reporting", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    generateContentMock.mockReset();
  });

  afterEach(() => {
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
  });

  it("does not describe a Gemini OCR HTTP 400 as a corrupt PDF", async () => {
    generateContentMock.mockRejectedValue(
      Object.assign(new Error("provider returned HTTP 400 for OCR"), { status: 400 })
    );

    let caughtError: unknown;
    try {
      await extractDocumentText({
        fileName: "scanned.pdf",
        fileType: "PDF",
        base64Data: createBlankPdf().toString("base64"),
      });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect((caughtError as Error).message).toContain("provider returned HTTP 400");
    expect((caughtError as Error).message).not.toMatch(/corrupt/i);
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });
});
