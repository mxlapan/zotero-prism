/**
 * Full-text translations kept per attachment.
 *
 * A paper opened again shows its translation straight away, without parsing
 * the layout again or asking an engine, and keeps the corrections made to it.
 * One JSON file per attachment, under `<data dir>/prism/translations/`.
 */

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

async function pathFor(item: Zotero.Item): Promise<string> {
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

export async function forgetTranslation(item: Zotero.Item) {
  try {
    await IOUtils.remove(await pathFor(item), { ignoreAbsent: true });
  } catch (e) {
    Zotero.debug(`[Prism] could not remove the saved translation of ${item.key}: ${e}`);
  }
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
