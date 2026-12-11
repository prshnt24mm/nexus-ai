import { afterEach, describe, expect, it, vi } from "vitest";

const { getDocumentMock } = vi.hoisted(() => ({
  getDocumentMock: vi.fn(),
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: getDocumentMock,
  GlobalWorkerOptions: { workerSrc: "" },
}));

import { extractPdfTextInBrowser } from "../src/services/pdfTextExtractor";

function createPdfFile(): File {
  return new File(["%PDF-1.7"], "example.pdf", { type: "application/pdf" });
}

function mockPdfDocument(pageTexts: string[]) {
  return {
    numPages: pageTexts.length,
    getPage: vi.fn(async (pageNumber: number) => ({
      getTextContent: vi.fn(async () => ({
        items: pageTexts[pageNumber - 1]
          .split(" ")
          .map((str) => ({
            str,
            transform: [1, 0, 0, 1, 0, 100],
            hasEOL: true,
          })),
      })),
      cleanup: vi.fn(),
    })),
  };
}

describe("browser PDF text extraction", () => {
  afterEach(() => {
    getDocumentMock.mockReset();
  });

  it("extracts page-marked text from selectable-text PDFs", async () => {
    const pdfDocument = mockPdfDocument([
      "NEXUS searchable PDF page one contains enough readable characters",
      "Page two contains additional searchable text for citations",
    ]);
    getDocumentMock.mockReturnValue({
      promise: Promise.resolve(pdfDocument),
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    const result = await extractPdfTextInBrowser(createPdfFile());

    expect(result?.pageCount).toBe(2);
    expect(result?.text).toContain("--- Page 1 ---");
    expect(result?.text).toContain("--- Page 2 ---");
    expect(result?.text).toContain("searchable\nPDF\npage\none");
  });

  it("returns null for scanned PDFs with no selectable text", async () => {
    const pdfDocument = mockPdfDocument(["", ""]);
    getDocumentMock.mockReturnValue({
      promise: Promise.resolve(pdfDocument),
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    await expect(extractPdfTextInBrowser(createPdfFile())).resolves.toBeNull();
  });

  it("explains when an HTML download is named as a PDF", async () => {
    const file = new File(
      ["<!doctype html><title>Download failed</title>"],
      "Unit-04-Clustering (1).pdf",
      { type: "application/pdf" }
    );

    await expect(extractPdfTextInBrowser(file)).rejects.toThrow(
      /contents are not a PDF.*HTML download page/i
    );
    expect(getDocumentMock).not.toHaveBeenCalled();
  });
});
