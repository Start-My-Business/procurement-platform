import "server-only";
// Turns an uploaded file into something the import can use (stage U2): a table (CSV, Excel), text
// (Word, saved emails), a PDF or an image for Claude. Nothing here decides what to import.
import MsgReader from "@kenjiuno/msgreader";
import mammoth from "mammoth";
import readXlsxFile from "read-excel-file/node";
import sharp from "sharp";
import { splitCsv } from "@/lib/practice/domain";
import { ActionError } from "@/lib/procurement/errors";
import { emailText } from "./email-text";
import type { Cell, FileKind } from "./import";
import type { TextItem } from "./layout-table";

export type ReadFile =
  | { kind: "table"; sheets: { name: string; rows: Cell[][] }[] }
  | { kind: "text"; text: string }
  | { kind: "pdf"; bytes: Buffer; items: TextItem[] }
  | { kind: "image"; bytes: Buffer; mediaType: "image/jpeg" };

/** The rules read the text of at most this many PDF pages. */
const PDF_MAX_PAGES = 30;

/**
 * Each piece of text in a PDF and where it sits, for the rules to rebuild a table from. Empty for a
 * scanned PDF (pictures of pages, no text), which only Claude can read.
 */
async function pdfText(bytes: Buffer): Promise<TextItem[]> {
  try {
    const { getDocumentProxy } = await import("unpdf");
    // pdf.js takes over the array it's given, so it gets a copy and the bytes stay usable for Claude.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const items: TextItem[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, PDF_MAX_PAGES); n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      for (const it of content.items) {
        if (!("str" in it) || !it.str.trim()) continue;
        items.push({ text: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]), page: n });
      }
    }
    return items;
  } catch {
    return [];
  }
}

/** Claude reads at most this much text from one file. */
const MAX_TEXT = 150_000;

const damaged = (what: string) => new ActionError(`That file couldn’t be read. Check it’s a real ${what} file that opens on your computer, and try again.`);

/**
 * UTF-8; UTF-16, which Excel's "Unicode text" and some reporting tools save; or Windows' Western
 * encoding for older CSV exports.
 */
export function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  // UTF-16 with no marker: text in Western letters has a zero in every other byte.
  const head = bytes.subarray(0, 400);
  let oddZeros = 0;
  let evenZeros = 0;
  head.forEach((b, i) => {
    if (b !== 0) return;
    if (i % 2) oddZeros++;
    else evenZeros++;
  });
  if (head.length >= 8 && oddZeros > head.length / 4 && evenZeros < head.length / 20) return new TextDecoder("utf-16le").decode(bytes);
  if (head.length >= 8 && evenZeros > head.length / 4 && oddZeros < head.length / 20) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The separator a CSV uses: whichever of tab, semicolon and comma is most common in its first line, outside quotes. */
export function csvSeparator(text: string): "," | ";" | "\t" {
  const first = (text.split(/\r?\n/, 1)[0] ?? "").replace(/"[^"]*"/g, "");
  const count = (c: string) => first.split(c).length - 1;
  const tabs = count("\t");
  const semis = count(";");
  const commas = count(",");
  if (tabs && tabs >= semis && tabs >= commas) return "\t";
  if (semis > commas) return ";";
  return ",";
}

export async function readFile(kind: FileKind, bytes: Buffer): Promise<ReadFile> {
  switch (kind) {
    case "csv":
    case "text": {
      const text = decode(bytes);
      if (kind === "text" && !/[,;\t]/.test(text.split(/\r?\n/, 1)[0] ?? "")) return { kind: "text", text: text.slice(0, MAX_TEXT) };
      return { kind: "table", sheets: [{ name: "Sheet 1", rows: splitCsv(text, csvSeparator(text)) }] };
    }
    case "xlsx": {
      if (bytes.subarray(0, 2).toString("latin1") !== "PK") throw damaged("Excel");
      try {
        const sheets = await readXlsxFile(bytes);
        return { kind: "table", sheets: sheets.map((s) => ({ name: s.sheet, rows: s.data as Cell[][] })) };
      } catch {
        throw damaged("Excel");
      }
    }
    case "pdf":
      if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw damaged("PDF");
      return { kind: "pdf", bytes, items: await pdfText(bytes) };
    case "docx": {
      if (bytes.subarray(0, 2).toString("latin1") !== "PK") throw damaged("Word");
      try {
        const { value } = await mammoth.extractRawText({ buffer: bytes });
        if (!value.trim()) throw new ActionError("That Word document has no text in it. If it's a scan, save it as PDF or a photo and try again.");
        return { kind: "text", text: value.slice(0, MAX_TEXT) };
      } catch (e) {
        if (e instanceof ActionError) throw e;
        throw damaged("Word");
      }
    }
    case "image":
      try {
        // Turned the right way up from the camera's setting, and no bigger than Claude needs.
        const out = await sharp(bytes, { limitInputPixels: 100_000_000 })
          .rotate()
          .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        return { kind: "image", bytes: out, mediaType: "image/jpeg" };
      } catch {
        throw damaged("photo");
      }
    case "eml":
      return { kind: "text", text: emailText(decode(bytes)).slice(0, MAX_TEXT) };
    case "msg":
      try {
        const m = new MsgReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).getFileData();
        if (m.error) throw new Error(m.error);
        const from = [m.senderName, m.senderEmail && `<${m.senderEmail}>`].filter(Boolean).join(" ");
        return { kind: "text", text: [`From: ${from}`, `Subject: ${m.subject ?? ""}`, "", m.body ?? ""].join("\n").slice(0, MAX_TEXT) };
      } catch {
        throw damaged("Outlook email (.msg)");
      }
  }
}
