import { clearPref, getJSONPref, setJSONPref } from "../../utils/prefs";
import type { Block } from "./saved";

/** A single click or drag is one undo step. Coordinates are in PDF space. */
export interface FormulaMark {
  page: number;
  boxes: Block["box"][];
}

export function formulaKey(item: Pick<Zotero.Item, "libraryID" | "key"> | null, fingerprint: string) {
  if (!item?.key || !fingerprint) return "";
  return `refract.formulaMarks.v1.${item.libraryID}.${item.key}.${fingerprint}`;
}

/** Kept apart from the translation so a fresh layout pass can skip these blocks. */
export function readFormulaMarks(key: string): FormulaMark[] {
  if (!key) return [];
  const marks = getJSONPref<FormulaMark[]>(key, []);
  if (!Array.isArray(marks)) return [];
  return marks.filter(
    (mark) =>
      Number.isInteger(mark?.page) &&
      Array.isArray(mark.boxes) &&
      mark.boxes.every((box) => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite)),
  );
}

export function writeFormulaMarks(key: string, marks: FormulaMark[]) {
  if (marks.length) setJSONPref(key, marks);
  else clearPref(key);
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
