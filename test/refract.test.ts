/** Reader events can arrive through a wrapper before PDF.js has built its pages. */
import assert from "node:assert/strict";
import { hasOverlay, restoreReader } from "../src/modules/refract/fulltext";
import { formulaKey, markedFormula, readFormulaMarks, writeFormulaMarks } from "../src/modules/refract/formulaMarks";

const prefs = new Map<string, unknown>();
const overlays = new Map<string, any>();
const item = { id: 11, libraryID: 1, key: "TESTPDF1", isAttachment: () => true };
const saved = {
  version: 1,
  fingerprint: "first",
  pages: [[0, [{ original: "Hello", translated: "你好" }]]],
};
const viewer = { pdfDocument: { fingerprints: ["first"] }, pdfViewer: { _pages: [] as any[] } };
const doc = { getElementById: () => ({}), querySelectorAll: () => [] };
const reader = {
  _instanceID: "tab",
  itemID: item.id,
  _iframeWindow: { PDFViewerApplication: viewer, document: doc },
  _isTabClosed: false,
};
const eventReader = { _instanceID: "tab", itemID: item.id };
let tick = () => { throw new Error("unexpected wait"); };
let reads = 0;

Object.assign(globalThis, {
  PathUtils: { join: (...parts: string[]) => parts.join("/") },
  IOUtils: {
    makeDirectory: async () => {},
    exists: async () => true,
    readUTF8: async () => {
      reads++;
      return JSON.stringify(saved);
    },
  },
});
Object.assign(Zotero, {
  DataDirectory: { dir: "test" },
  Items: { get: () => item },
  Prefs: { get: (k: string) => prefs.get(k), set: (k: string, v: unknown) => prefs.set(k, v), clear: (k: string) => prefs.delete(k) },
  Reader: { _readers: [reader] },
  getMainWindow: () => ({ setTimeout: (done: () => void) => { tick(); done(); } }),
});
Object.assign(addon.data, { alive: true, refract: { overlays } });

(globalThis as any).__testsDone = (async () => {
  const key = formulaKey(item, "first");
  const mark = { page: 1, boxes: [[0, 0, 20, 10], [0, 10, 20, 20]] as [number, number, number, number][] };
  writeFormulaMarks(key, [mark]);
  const stored = readFormulaMarks(key);
  assert.deepEqual(stored, [mark]);
  assert.equal(markedFormula(stored, 1, [1, 1, 19, 10]), true);
  assert.equal(markedFormula(stored, 1, [0, 10, 20, 20]), true);
  assert.equal(markedFormula(stored, 1, [0, 19, 20, 30]), false);
  assert.equal(markedFormula(stored, 0, [1, 1, 19, 10]), false);
  assert.deepEqual(readFormulaMarks(formulaKey(item, "changed")), []);
  assert.deepEqual(readFormulaMarks(formulaKey({ ...item, libraryID: 2 }, "first")), []);
  writeFormulaMarks(key, []);
  assert.deepEqual(readFormulaMarks(key), []);
  console.log("PASS  formula regions survive layout shifts, spare neighbours and undo together");

  const enabled = "extensions.zotero.prism.refract.restoreTranslation";
  prefs.set(enabled, false);
  await restoreReader(eventReader);
  assert.equal(reads, 0);
  tick = () => { viewer.pdfViewer._pages.push({ id: 1 }); };
  await restoreReader(eventReader, { manual: true });
  assert.equal(overlays.get("tab")?.pages.get(0)[0].translated, "你好");
  console.log("PASS  manual restore resolves the live reader and waits for its pages");

  prefs.set(enabled, true);
  overlays.clear();
  viewer.pdfDocument.fingerprints[0] = "different";
  await restoreReader(eventReader);
  assert.equal(hasOverlay(reader), false);
  viewer.pdfDocument.fingerprints[0] = "first";
  viewer.pdfViewer._pages = [];
  tick = () => { reader._isTabClosed = true; };
  await restoreReader(eventReader);
  assert.equal(hasOverlay(reader), false);
  console.log("PASS  changed PDFs and closed readers are skipped");

  reader._isTabClosed = false;
  viewer.pdfViewer._pages = [{ id: 1 }];
  const getStyle = doc.getElementById;
  doc.getElementById = () => { throw new Error("frame unloaded"); };
  await restoreReader(eventReader);
  assert.equal(overlays.size, 0);
  doc.getElementById = getStyle;
  reads = 0;
  await Promise.all([restoreReader(eventReader), restoreReader(eventReader)]);
  assert.equal(reads, 1);
  assert.equal(hasOverlay(reader), true);
  console.log("PASS  failed paint allows a retry and concurrent restores share a single read");
})();
