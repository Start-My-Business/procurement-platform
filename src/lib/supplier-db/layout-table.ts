// Reading a price table out of a PDF's text without Claude (stage U2). A PDF only knows where each
// piece of text sits, so the table is rebuilt from positions: the heading line sets the columns,
// each piece of text goes in the column it starts under, and text wrapped onto the next line joins
// its cell. Pure: no PDF library here. Used before Claude, so a clearly laid-out list needs no AI.
import { findColumns, type Cell, type TableColumns } from "./import";

/** One piece of text on a page. x and y are from the bottom-left, as PDFs measure; h is its height. */
export type TextItem = { text: string; x: number; y: number; w: number; h: number; page: number };

export type LayoutTable = {
  /** The heading row first, then one row per service. */
  table: Cell[][];
  cols: TableColumns;
  /** The lines above the heading on its page, top first: usually the supplier's name and details. */
  above: string[];
};

type Piece = { text: string; x: number; end: number };
type Line = { page: number; y: number; h: number; pieces: Piece[] };

/** Pieces of text on the same line, read left to right; pieces only a space apart are one. */
function toLines(items: TextItem[]): Line[] {
  const sorted = items
    .filter((i) => i.text.trim() !== "")
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const i of sorted) {
    const last = lines.at(-1);
    const h = i.h || 10;
    if (last && last.page === i.page && Math.abs(last.y - i.y) <= Math.max(2, h * 0.3)) {
      last.pieces.push({ text: i.text.trim(), x: i.x, end: i.x + i.w });
      last.h = Math.max(last.h, h);
    } else {
      lines.push({ page: i.page, y: i.y, h, pieces: [{ text: i.text.trim(), x: i.x, end: i.x + i.w }] });
    }
  }
  for (const l of lines) {
    l.pieces.sort((a, b) => a.x - b.x);
    const merged: Piece[] = [];
    for (const p of l.pieces) {
      const prev = merged.at(-1);
      if (prev && p.x - prev.end < l.h * 0.6) {
        prev.text = `${prev.text} ${p.text}`;
        prev.end = Math.max(prev.end, p.end);
      } else merged.push({ ...p });
    }
    l.pieces = merged;
  }
  return lines;
}

const lineText = (l: Line) => l.pieces.map((p) => p.text).join(" ");

/** Which column a piece starting at x sits in: the last column that starts at or before it. */
function columnOf(starts: number[], x: number): number {
  let col = 0;
  for (let c = 0; c < starts.length; c++) if (x >= starts[c] - 3) col = c;
  return col;
}

function cellsOf(line: Line, starts: number[]): string[] {
  const cells = starts.map(() => "");
  for (const p of line.pieces) {
    const c = columnOf(starts, p.x);
    cells[c] = cells[c] ? `${cells[c]} ${p.text}` : p.text;
  }
  return cells;
}

function build(lines: Line[], at: number): LayoutTable | null {
  const heading = lines[at];
  const starts = heading.pieces.map((p) => p.x);
  const head = heading.pieces.map((p) => p.text);
  const cols = findColumns([head]);
  if (!cols || cols.map.serviceName == null || cols.map.price == null) return null;

  const headText = lineText(heading);
  const rows: string[][] = [];
  let row: string[] | null = null;
  let rowFilled = 0;
  let prev: Line | null = null;
  for (const line of lines.slice(at + 1)) {
    // Text further left than the table (footnotes, page numbers) isn't part of it, and the heading
    // repeated at the top of a later page isn't a service.
    if (line.pieces[0].x < starts[0] - 3 || lineText(line) === headText) {
      prev = null;
      continue;
    }
    const cells = cellsOf(line, starts);
    const filled = cells.filter(Boolean).length;
    const close = prev && prev.page === line.page && prev.y - line.y <= Math.max(prev.h, line.h) * 1.6;
    if (row && close && filled < rowFilled) {
      // Wrapped text: it belongs to the cells of the row above.
      cells.forEach((t, c) => {
        if (t) row![c] = row![c] ? `${row![c]} ${t}` : t;
      });
    } else {
      row = cells;
      rowFilled = filled;
      rows.push(row);
    }
    prev = line;
  }
  if (!rows.length) return null;
  const above = lines.filter((l, i) => i < at && l.page === heading.page).map(lineText);
  return { table: [head, ...rows], cols: { ...cols, headerRow: 0 }, above };
}

/**
 * The price table in a PDF's text, or null when there isn't one the rules can follow (no heading
 * line with at least a service and a price column). Only the first 40 lines are searched for the
 * heading.
 */
export function tableFromLayout(items: TextItem[]): LayoutTable | null {
  const lines = toLines(items);
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    if (lines[i].pieces.length < 2) continue;
    const t = build(lines, i);
    if (t) return t;
  }
  return null;
}

/**
 * A table written as plain text, as in an email: cells split by tabs, pipes or runs of two or more
 * spaces. Lines that are only dashes or pipes (a drawn border) are dropped.
 */
export function tableFromText(text: string): Cell[][] {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^[\s|+=_-]*$/.test(l))
    .map((l) =>
      l
        .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
        .split(/\t|\s*\|\s*| {2,}/)
        .map((c) => c.trim())
    );
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE = /(?:\+44\s?|0)\d[\d\s]{8,12}\d/;

/**
 * Who a one-supplier price list is from, when it has no supplier column: its first line, and the
 * first email address and phone number above the table.
 */
export function supplierFromTop(above: string[]): { supplierName: string | null; email: string | null; phone: string | null } {
  const text = above.join("\n");
  const first = above.find((l) => !EMAIL.test(l) && l.trim().length > 1) ?? null;
  return {
    supplierName: first ? first.trim().slice(0, 120) : null,
    email: text.match(EMAIL)?.[0] ?? null,
    phone: text.match(PHONE)?.[0]?.replace(/\s+/g, " ").trim() ?? null,
  };
}
