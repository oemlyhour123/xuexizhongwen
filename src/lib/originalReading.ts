import Dexie from "dexie";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const editions = [
  {
    name: "zw1.pdf",
    offset: 16,
    starts: [1, 6, 11, 18, 23, 28, 36, 42, 48, 57, 63, 69, 76],
    hash: "e0f098ad990e04a1841a48d936997839722b1a8c3dc991d860df5a04570bb8a4",
  },
  {
    name: "zw2.pdf",
    offset: 14,
    starts: [1, 8, 15, 24, 32, 39, 48, 54, 61, 72, 79, 86, 94],
    hash: "66224a9df4fea23978b6b480f5835409d98c4885412f898f1917d302dfe89824",
  },
  {
    name: "student-book-3.pdf",
    offset: 14,
    starts: [1, 8, 16, 27, 34, 41, 52, 59, 67, 76, 84, 91, 99],
    hash: "feb55b441c10abcb03d037442299c6a56ed07d482eebf49c7a5684e1a9b74e10",
  },
  {
    name: "zw4.pdf",
    offset: 14,
    starts: [1, 11, 21, 34, 41, 50, 60, 69, 78, 89, 97, 105, 115],
    hash: "fa283df7d19275f436a59c49b7bbf0f81472012b50e3c5cb4ec19dde619eabb2",
  },
];
export function textbookName(book: number) { return editions[book - 1]?.name; }

const library = new Dexie("zhongwen-local-textbooks");
library.version(1).stores({ books: "book" });
const books = library.table<{ book: number; file: Blob }, number>("books");
export async function openReading(book: number, lesson: number, file?: File) {
  const edition = editions[book - 1];
  if (!edition || !Number.isInteger(lesson) || lesson < 1 || lesson > 12)
    throw Error("Unknown lesson");
  const blob = file ?? (await books.get(book))?.file;
  if (!blob) return null;
  const wrong =
    "Choose the original Book " + book + " PDF (" + edition.name + ").";
  if (blob.size > 40000000) throw Error(wrong);
  const data = await blob.arrayBuffer();
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== edition.hash) throw Error(wrong);
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdf.getDocument({ data });
  const doc = await task.promise;
  try {
    if (file) await books.put({ book, file });
  } catch {
    await task.destroy();
    throw Error("Free up browser storage and try again.");
  }
  const start = edition.starts[lesson - 1];
  const pages = edition.starts[lesson] - start;
  let closed = false,
    revision = 0;
  return {
    pages,
    destroy() {
      closed = true;
      void task.destroy();
    },
    async render(index: number, canvas: HTMLCanvasElement) {
      if (closed || index < 0 || index >= pages || !Number.isInteger(index))
        return;
      const id = ++revision;
      const page = await doc.getPage(edition.offset + start + index);
      if (closed || revision !== id) return;
      const viewport = page.getViewport({
        scale: 1500 / page.getViewport({ scale: 1 }).width,
      });
      const buffer = document.createElement("canvas");
      buffer.width = Math.ceil(viewport.width);
      buffer.height = Math.ceil(viewport.height);
      await page.render({ canvas: buffer, viewport }).promise;
      if (closed || revision !== id) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext("2d")!.drawImage(buffer, 0, 0);
      page.cleanup();
    },
  };
}
