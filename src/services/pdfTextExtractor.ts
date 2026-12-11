import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPdfText {
  text: string;
  pageCount: number;
}

function hasPdfHeader(data: Uint8Array): boolean {
  return new TextDecoder()
    .decode(data.subarray(0, 1024))
    .includes("%PDF-");
}

export async function extractPdfTextInBrowser(file: File): Promise<ExtractedPdfText | null> {
  const data = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(data)) {
    throw new Error(
      `The file "${file.name}" is named as a PDF, but its contents are not a PDF. It may be an HTML download page; download the actual PDF and try again.`
    );
  }

  let document: PDFDocumentProxy | undefined;
  const loadingTask = getDocument({
    data,
    useSystemFonts: true,
  });

  try {
    document = await loadingTask.promise;
    const pageTexts: string[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = "";
      let previousY: number | undefined;

      for (const item of content.items) {
        if (!("str" in item) || !("transform" in item)) continue;
        const text = item.str.trim();
        if (!text) continue;

        const y = item.transform[5];
        if (previousY !== undefined && Math.abs(y - previousY) > 2 && currentLine) {
          lines.push(currentLine);
          currentLine = "";
        }
        currentLine = currentLine ? `${currentLine} ${text}` : text;
        previousY = y;
        if (item.hasEOL) {
          lines.push(currentLine);
          currentLine = "";
          previousY = undefined;
        }
      }

      if (currentLine) lines.push(currentLine);
      pageTexts.push(lines.join("\n").trim());
      page.cleanup();
    }

    const readableText = pageTexts.join("\n");
    const alphaNumCount = (readableText.match(/[A-Za-z0-9]/g) || []).length;
    if (alphaNumCount < 20) return null;

    const text = pageTexts
      .map((pageText, index) => `--- Page ${index + 1} ---\n${pageText}`)
      .join("\n")
      .trim();
    return { text, pageCount: document.numPages };
  } catch (error) {
    const errorName =
      typeof error === "object" && error !== null && "name" in error
        ? String((error as { name?: unknown }).name)
        : "";
    if (errorName === "PasswordException") {
      throw new Error(`PDF "${file.name}" is password-protected. Unlock it and upload it again.`);
    }
    if (["InvalidPDFException", "FormatError", "MissingPDFException"].includes(errorName)) {
      throw new Error(
        `Could not parse PDF file "${file.name}". Verify that it opens in a PDF reader or re-export it.`
      );
    }
    throw new Error(
      `Could not extract text from PDF "${file.name}" because the parser encountered an unsupported condition.`
    );
  } finally {
    await loadingTask.destroy();
  }
}
