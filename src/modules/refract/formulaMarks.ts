/**
 * The parts of a paper the user marked as formulas, which are not translated.
 *
 * Kept apart from the translation, so that removing it or translating again
 * leaves the marks alone. One file, `<data dir>/prism/formulas.json`, with an
 * entry per attachment. Boxes only fit the file they were measured on: marks
 * on another version of the PDF are ignored, and replaced by the next one made.
 */

import { JSONStore } from "../../utils/store";
import type { Block, ItemRef } from "./saved";

/** A single click or drag is one undo step. Coordinates are in PDF space. */
export interface FormulaMark {
  page: number;
  boxes: Block["box"][];
}

type Attachment = ItemRef | null;

const store = new JSONStore<Record<string, { fingerprint: string; marks: FormulaMark[] }>>(
  "formulas",
  {},
);
let loading: Promise<unknown> | undefined;

/** Has to have finished before any mark is read. */
export async function loadFormulaMarks(): Promise<void> {
  await (loading ??= store.load());
}

const entryOf = (item: NonNullable<Attachment>) => `${item.libraryID}-${item.key}`;

export function readFormulaMarks(item: Attachment, fingerprint: string): FormulaMark[] {
  const entry = item && fingerprint ? store.get()[entryOf(item)] : undefined;
  if (entry?.fingerprint !== fingerprint || !Array.isArray(entry.marks)) return [];
  return entry.marks.filter(
    (mark) =>
      Number.isInteger(mark?.page) &&
      Array.isArray(mark.boxes) &&
      mark.boxes.every((box) => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite)),
  );
}

/** False when the PDF cannot be told apart from another, and nothing was kept. */
export function writeFormulaMarks(item: Attachment, fingerprint: string, marks: FormulaMark[]): boolean {
  if (!item?.key || !fingerprint) return false;
  const { [entryOf(item)]: _previous, ...others } = store.get();
  store.set(marks.length ? { ...others, [entryOf(item)]: { fingerprint, marks } } : others);
  void store.flush();
  return true;
}

export async function forgetFormulaMarks(items: ItemRef[]) {
  await loadFormulaMarks();
  const entries = { ...store.get() };
  const marked = items.map(entryOf).filter((entry) => entry in entries);
  if (!marked.length) return;
  for (const entry of marked) delete entries[entry];
  store.set(entries);
  await store.flush();
}

/**
 * The painted box includes a descender allowance. A new layout pass can also
 * change the paragraph indices. Require most of the candidate's area to match
 * so touching a neighbouring line does not suppress a whole paragraph.
 */
export function markedFormula(
  marks: FormulaMark[] | undefined,
  page: number,
  [left, bottom, right, top]: Block["box"],
): boolean {
  if (!marks?.length) return false;
  const area = (right - left) * (top - bottom);
  if (area <= 0) return false;
  return marks.some((mark) => mark.page === page && mark.boxes.some(([x, y, x2, y2]) => {
    const width = Math.max(0, Math.min(right, x2) - Math.max(left, x));
    const height = Math.max(0, Math.min(top, y2) - Math.max(bottom, y));
    return width * height >= area * 0.55;
  }));
}
