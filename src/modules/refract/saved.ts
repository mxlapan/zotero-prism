/**
 * Full-text translations kept per attachment.
 *
 * A paper opened again shows its translation straight away, without parsing
 * the layout again or asking an engine, and keeps the corrections made to it.
 * One JSON file per attachment, under `<data dir>/prism/translations/`.
 */

import { forgetFormulaMarks } from "./formulaMarks";
import type { Paragraph } from "./layout";
import type { TermNote } from "./notes";

export interface Block {
  box: [number, number, number, number];
  /** the original line boxes, in PDF space, top line first */
  lines: Array<[number, number, number, number]>;
  original: string;
  translated: string;
  fontSize: number;
  kind: Paragraph["kind"];
  /** The engine's translation, kept once `translated` has been edited by hand. */
  machine?: string;
  /**
   * Signature of the glossary entries the paragraph was translated with
   * (glossary.ts `termSignature`); absent for none. Compared with the
   * current glossary to find the paragraphs a glossary change affects.
   */
  terms?: string;
  /**
   * Set on the fragments of a paragraph that runs across a column or a page:
   * they were translated as one text, and are translated again as one.
   */
  unit?: string;
  /** this fragment's place in its unit */
  part?: number;
  /** The engine that translated it, where that is not the translation's own. */
  engine?: string;
}

export interface SavedTranslation {
  version: 1;
  /** PDF.js fingerprint of the file the boxes were measured on. */
  fingerprint: string;
  engine: string;
  to: string;
  savedAt: number;
  pages: Array<[number, Block[]]>;
  /** Paragraphs that could not be translated or are marked as formulas, without a translation. */
  missing?: Array<[number, Block[]]>;
  /** Explanations of the paper's terms, whether or not they are shown. */
  notes?: TermNote[];
}

/** What identifies an attachment, also once it no longer exists. */
export type ItemRef = Pick<Zotero.Item, "libraryID" | "key">;

async function pathFor(item: ItemRef): Promise<string> {
  const dir = PathUtils.join(Zotero.DataDirectory.dir, "prism", "translations");
  await IOUtils.makeDirectory(dir, { ignoreExisting: true, createAncestors: true });
  return PathUtils.join(dir, `${item.libraryID}-${item.key}.json`);
}

export async function loadSaved(item: Zotero.Item): Promise<SavedTranslation | null> {
  try {
    const path = await pathFor(item);
    if (!(await IOUtils.exists(path))) return null;
    // Construct the page arrays in the plugin's own compartment before iterating them.
    const data = JSON.parse(await IOUtils.readUTF8(path)) as SavedTranslation;
    if (data?.version !== 1 || !Array.isArray(data.pages)) return null;
    return data;
  } catch (e) {
    Zotero.debug(`[Prism] could not read the saved translation of ${item.key}: ${e}`);
    return null;
  }
}

export async function saveTranslation(item: Zotero.Item, data: SavedTranslation) {
  try {
    const path = await pathFor(item);
    await IOUtils.writeJSON(path, data, { tmpPath: `${path}.tmp` });
  } catch (e) {
    Zotero.debug(`[Prism] could not save the translation of ${item.key}: ${e}`);
  }
}

export async function forgetTranslation(item: ItemRef) {
  try {
    await IOUtils.remove(await pathFor(item), { ignoreAbsent: true });
  } catch (e) {
    Zotero.debug(`[Prism] could not remove the saved translation of ${item.key}: ${e}`);
  }
}

/**
 * Remove what was kept for items that have been deleted for good: the file
 * holds the whole text of the paper, and nothing can open it any more. Not
 * for items in the trash, which can come back with their corrections.
 *
 * The items are gone by the time the "delete" event arrives, so they are known
 * only by what Zotero sends along. The key becomes part of a path: anything
 * that does not look like one is left alone.
 */
export async function forgetDeleted(ids: Array<string | number>, extraData: Record<string, any>) {
  const items = ids
    .map((id) => extraData?.[id])
    .filter(
      (data): data is ItemRef =>
        Number.isInteger(data?.libraryID) && /^[A-Z0-9]{8}$/.test(String(data?.key)),
    );
  if (!items.length) return;
  for (const item of items) await forgetTranslation(item);
  await forgetFormulaMarks(items);
}

/**
 * Carry hand edits over to a fresh translation of the same paper: a block
 * whose original text was edited before keeps the edited text, with the new
 * machine translation underneath for "restore". One that could not be translated
 * this time (`missing`) is shown with its edit all the same.
 */
export function carryEdits(
  pages: Map<number, Block[]>,
  previous: SavedTranslation | null,
  missing: Map<number, Block[]> = new Map(),
) {
  if (!previous) return 0;
  // Chinese and Japanese text used to be read with a space at every line end.
  const key = (block: Block) => block.original.replace(/\s+/g, "");
  const edits = new Map<string, Block>();
  for (const [, blocks] of previous.pages) {
    for (const block of blocks) {
      if (block.machine !== undefined) edits.set(key(block), block);
    }
  }
  if (!edits.size) return 0;
  let carried = 0;
  for (const [page, blocks] of [...missing]) {
    const left = blocks.filter((block) => {
      const edited = edits.get(key(block));
      if (!edited) return true;
      pages.set(page, [
        ...(pages.get(page) || []),
        { ...block, translated: edited.translated, machine: edited.machine },
      ]);
      carried++;
      return false;
    });
    if (left.length) missing.set(page, left);
    else missing.delete(page);
  }
  for (const blocks of pages.values()) {
    for (const block of blocks) {
      const edited = edits.get(key(block))?.translated;
      if (edited === undefined || edited === block.translated) continue;
      block.machine = block.translated;
      block.translated = edited;
      carried++;
    }
  }
  return carried;
}
