import { unzipSync } from 'fflate';
import { problem } from '../i18n/texts.js';

/** What the server reads of one file; ten years of a busy account fit many times over. */
export const MAX_ROWS = 100_000;
export const MAX_CELLS = 400_000;
/** Tags of a workbook, where a cell takes four, or of XML. */
export const MAX_TAGS = 800_000;
/** Tags of a page, as its reader needs far more memory for each. */
export const MAX_PAGE_TAGS = 250_000;
/** Of the parts of a workbook together. */
export const MAX_UNPACKED = 20 * 1024 * 1024;

const [LF, SEMICOLON, COMMA, TAB, PIPE, LESS] = ['\n', ';', ',', '\t', '|', '<'].map((c) => c.charCodeAt(0));

/** What is wrong with a file, in a sentence for the person. */
export class FileError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const tooLarge = () => {
  const p = problem('common.fileTooLarge');
  return new FileError(p.message, p.code);
};

function counted(data: Uint8Array, bytes: Set<number>, limit: number): number {
  let n = 0;
  for (const b of data) if (bytes.has(b) && ++n > limit) throw tooLarge();
  return n;
}

/** A web page, also under the header of a saved one, or XML; null for a text file. */
function markupOf(data: Uint8Array): 'page' | 'xml' | null {
  const head = Buffer.from(data.subarray(0, 4000)).toString('latin1');
  if (/mime-version|<html|<table|<!doctype html/i.test(head)) return 'page';
  return /<\?xml|<flex/i.test(head) ? 'xml' : null;
}

/**
 * Refuses a file with so many rows, cells or tags that reading it would take the memory of the machine. It counts
 * bytes and stops at the limit, before anything is built from them.
 */
export function checkFile(data: Uint8Array): void {
  if (data[0] === 0x50 && data[1] === 0x4b) return checkWorkbook(data);
  const markup = markupOf(data);
  // Counted in a text file too: a reader of XML may find its start further than this look at the head.
  counted(data, new Set([LESS!]), markup === 'page' ? MAX_PAGE_TAGS : MAX_TAGS);
  if (markup) return;
  const rows = counted(data, new Set([LF!]), MAX_ROWS);
  // Each of them may be the separator, so each has to fit; a row has one cell more than separators.
  for (const separator of [SEMICOLON!, COMMA!, TAB!, PIPE!]) {
    counted(data, new Set([separator]), MAX_CELLS - rows);
  }
}

function checkWorkbook(data: Uint8Array): void {
  let total = 0;
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(data, {
      filter: (f) => {
        if (!/^xl\/.*\.(xml|rels)$/i.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNPACKED) throw tooLarge();
        return true;
      },
    });
  } catch (e) {
    if (e instanceof FileError) throw e;
    // Not a workbook at all: the reader says so.
    return;
  }
  let left = MAX_TAGS;
  for (const part of Object.values(parts)) left -= counted(part, new Set([LESS!]), left);
}
