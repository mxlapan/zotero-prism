/** Reader events can arrive through a wrapper before PDF.js has built its pages. */
import assert from "node:assert/strict";
import {
  formulaActions,
  hasOverlay,
  missingCount,
  restoreReader,
  toggleNotes,
  translateMissing,
  translateReader,
} from "../src/modules/refract/fulltext";
import { forgetDeleted } from "../src/modules/refract/saved";
import { linkScroll } from "../src/modules/refract/scroll";
import { loadFormulaMarks, markedFormula, readFormulaMarks, writeFormulaMarks } from "../src/modules/refract/formulaMarks";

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
const written = new Map<string, any>();
const removed: string[] = [];

Object.assign(globalThis, {
  PathUtils: { join: (...parts: string[]) => parts.join("/") },
  IOUtils: {
    makeDirectory: async () => {},
    exists: async () => true,
    readJSON: async (path: string) => written.get(path),
    writeJSON: async (path: string, data: unknown) => { written.set(path, JSON.parse(JSON.stringify(data))); },
    remove: async (path: string) => { removed.push(path); },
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
Object.assign(addon.data, { alive: true, refract: { overlays, cache: new Map() } });

function pane(height: number) {
  const container = Object.assign(new EventTarget(), {
    scrollTop: 0, clientHeight: 80, scrollHeight: height * 3 + 20,
  }) as unknown as HTMLElement;
  const _pages = [0, 1, 2].map((i) => ({
    div: { offsetTop: i * (height + 10), offsetHeight: height } as HTMLElement,
  }));
  return { container, _pages };
}

function checkScroll() {
  const left = pane(200), right = pane(200);
  const a = left.container, b = right.container;
  const key = "extensions.zotero.prism.refract.syncScroll";
  const move = (node: HTMLElement, y: number) => {
    node.scrollTop = y;
    node.dispatchEvent(new Event("scroll"));
  };
  const link = linkScroll(left, right);
  move(a, 57);
  assert.equal(b.scrollTop, 57);
  move(b, 288);
  assert.equal(a.scrollTop, 288);
  prefs.set(key, false);
  move(a, 401);
  assert.equal(b.scrollTop, 288);
  prefs.set(key, true);
  link.align();
  assert.equal(b.scrollTop, 401);
  link.detach();
  move(b, 80);
  assert.equal(a.scrollTop, 401);
  console.log("PASS  scrolling works in both directions, can be disabled and detaches");

  const larger = pane(300);
  const zoom = linkScroll(left, larger);
  move(a, 260);
  assert.equal(larger.container.scrollTop, 385);
  move(larger.container, 460);
  assert.equal(a.scrollTop, 310);
  move(a, 540);
  assert.equal(larger.container.scrollTop, 840);
  // The reflected event must not cause a second write or steal focus.
  larger.container.dispatchEvent(new Event("scroll"));
  assert.equal(a.scrollTop, 540);
  zoom.detach();
  console.log("PASS  unequal zoom uses the same page and in-page position, including the end");
}

(globalThis as any).__testsDone = (async () => {
  checkScroll();
  const unexpected = tick;
  tick = () => {}; // the store saves on a timer
  const before = [{ page: 2, boxes: [[1, 2, 3, 4]] }, { page: 2, boxes: [[1, 2, 3, null]] }];
  written.set("test/prism/formulas.json", { "1-OTHER": { fingerprint: "o", marks: before } });
  await loadFormulaMarks();
  const other = { ...item, key: "OTHER" };
  assert.deepEqual(readFormulaMarks(other, "o"), before.slice(0, 1));
  const mark = { page: 1, boxes: [[0, 0, 20, 10], [0, 10, 20, 20]] as [number, number, number, number][] };
  assert.equal(writeFormulaMarks(item, "first", [mark]), true);
  assert.equal(writeFormulaMarks(item, "", [mark]), false);
  const stored = readFormulaMarks(item, "first");
  assert.deepEqual(stored, [mark]);
  assert.equal(markedFormula(stored, 1, [1, 1, 19, 10]), true);
  assert.equal(markedFormula(stored, 1, [0, 10, 20, 20]), true);
  assert.equal(markedFormula(stored, 1, [0, 19, 20, 30]), false);
  assert.equal(markedFormula(stored, 0, [1, 1, 19, 10]), false);
  assert.deepEqual(readFormulaMarks(item, "changed"), []);
  assert.deepEqual(readFormulaMarks({ ...item, libraryID: 2 }, "first"), []);
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual(written.get("test/prism/formulas.json")["1-TESTPDF1"], { fingerprint: "first", marks: [mark] });
  writeFormulaMarks(item, "first", []);
  assert.deepEqual(readFormulaMarks(item, "first"), []);
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual(Object.keys(written.get("test/prism/formulas.json")), ["1-OTHER"]);
  assert.ok(![...prefs.keys()].some((name) => name.includes("formula")));
  tick = unexpected;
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

  const preferred = "extensions.zotero.prism.refract.preferSideBySide";
  const openedWith = async (preference: boolean | undefined, splitType: string | null) => {
    overlays.clear();
    prefs.delete(preferred);
    if (preference !== undefined) prefs.set(preferred, preference);
    const internal = {
      splitType,
      _primaryView: { initializedPromise: Promise.resolve() },
      toggleVerticalSplit() { this.splitType = "vertical"; },
      disableSplitView() { this.splitType = null; },
    };
    const split = { ...reader, _internalReader: internal };
    (Zotero.Reader as any)._readers = [split];
    await restoreReader(split);
    await new Promise((done) => setTimeout(done, 5));
    assert.equal(hasOverlay(split), true);
    return internal.splitType;
  };
  assert.equal(await openedWith(true, null), "vertical");
  assert.equal(await openedWith(false, null), null);
  assert.equal(await openedWith(undefined, null), null);
  assert.equal(await openedWith(false, "vertical"), "vertical");
  assert.equal(await openedWith(true, "horizontal"), "horizontal");
  console.log("PASS  the comparison is opened by preference, and an open split is never closed or replaced");

  tick = () => {}; // the last one closed the reader

  /* A model that translates each numbered block and explains one term. */
  const requests: string[] = [];
  Object.assign(Zotero, {
    HTTP: {
      request: async (_method: string, _url: string, options: any) => {
        const content = JSON.parse(options.body).messages.at(-1).content as string;
        requests.push(content);
        const blocks = [...content.matchAll(/<<(\d+)>>\n([^\n]+)/g)];
        const answer = blocks.length
          ? blocks.map((block) => `<<${block[1]}>>\n译${block[2]}`).join("\n")
          : '[{"source":"priming effect","target":"激发效应","note":"说明"}]';
        const body = JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: answer } }] });
        return { status: 200, responseText: body, response: body };
      },
    },
  });
  const line = { createLine: () => line, changeLine: () => line, show: () => line, startCloseTimer() {} };
  (globalThis as any).ztoolkit = { ProgressWindow: function () { return line; } };
  for (const [name, value] of Object.entries({
    "lens.apiKey": "k", "lens.baseURL": "https://relay.example", "lens.model": "m", "refract.engine": "llm",
  })) prefs.set(`extensions.zotero.prism.${name}`, value);
  Zotero.Reader._readers = [reader] as any;

  /* Term notes go to a block that is shown. */
  const at = (bottom: number) => [72, bottom, 300, bottom + 24] as [number, number, number, number];
  const shown = (original: string, translated: string, bottom: number) =>
    ({ box: at(bottom), lines: [at(bottom)], original, translated, fontSize: 10, kind: "body" });
  saved.pages = [[0, [
    shown("P = priming effect / C", "P = 激发效应 / C", 600),
    shown("The priming effect matters.", "激发效应很重要。", 500),
  ]]] as any;
  overlays.clear();
  await restoreReader(reader);
  const overlay = overlays.get("tab");
  overlay.notePlan = {};
  formulaActions(reader, { page: 0, index: 0 })[0].run();
  assert.equal(overlay.formulaMarks.length, 1);
  assert.equal(overlay.notePlan, undefined);
  await toggleNotes(reader);
  assert.equal(overlay.notes.length, 1);
  assert.ok(requests.at(-1)!.includes("The priming effect matters."));
  assert.ok(!requests.at(-1)!.includes("P = "));
  console.log("PASS  term notes leave out the blocks marked as formulas");

  /* Translating again with a mark in place, then undoing the mark. */
  const text = (str: string, y: number) =>
    ({ str, transform: [10, 0, 0, 10, 72, y], width: str.length * 5, height: 10, fontName: "f" });
  Object.assign(viewer.pdfDocument, {
    numPages: 1,
    getPage: async () => ({
      view: [0, 0, 612, 792],
      getTextContent: async () => ({
        items: [
          text("Microbes decompose the organic matter in the soil and", 620),
          text("release part of its carbon to the atmosphere.", 608),
          text("Where rate equals the constant times substrate over", 520),
          text("the sum of substrate and the affinity constant.", 508),
          text("The parameters were fitted to the observations of all", 420),
          text("sites with a common set of starting values.", 408),
        ],
      }),
    }),
  });
  for (const name of ["refract.termNotes", "refract.bodyOnly"]) prefs.set(`extensions.zotero.prism.${name}`, false);
  const originals = () => overlays.get("tab").pages.get(0).map((block: any) => block.original.split(" ")[0]).join();
  const undo = () => formulaActions(reader).at(-1)!.run();
  undo();
  await translateReader(reader);
  assert.equal(originals(), "Microbes,Where,The");
  formulaActions(reader, { page: 0, index: 1 })[0].run();
  requests.length = 0;
  addon.data.refract.cache.clear();
  await translateReader(reader);
  assert.equal(originals(), "Microbes,The");
  assert.ok(!requests.join().includes("Where rate"));
  assert.equal(missingCount(reader), 0);
  assert.equal(await translateMissing(reader), 0);
  const file = [...written].find(([path]) => path.endsWith("translations/1-TESTPDF1.json"))![1];
  assert.equal(file.missing[0][1].length, 1);

  // Also after the paper has been closed and opened again.
  Object.assign(saved, file);
  overlays.clear();
  await restoreReader(reader);
  assert.equal(missingCount(reader), 0);
  undo();
  assert.equal(missingCount(reader), 1);
  assert.equal(await translateMissing(reader), 1);
  assert.equal(originals(), "Microbes,Where,The");
  assert.equal(missingCount(reader), 0);
  console.log("PASS  a mark undone after translating again leaves a paragraph that can be translated");

  /* Items deleted for good, as Zotero reports them. */
  const keptMarks = () => Object.keys(written.get("test/prism/formulas.json")).sort().join();
  writeFormulaMarks(item, "first", [mark]);
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(keptMarks(), "1-OTHER,1-TESTPDF1");
  await forgetDeleted([11, 12, 13], {
    11: { libraryID: 1, key: "TESTPDF1", storageDeleteLog: true },
    12: { libraryID: 2, key: "NOTE2345" },
    13: { libraryID: 1, key: "../OTHER" },
  });
  assert.deepEqual(removed, ["test/prism/translations/1-TESTPDF1.json", "test/prism/translations/2-NOTE2345.json"]);
  assert.equal(keptMarks(), "1-OTHER");
  removed.length = 0;
  await forgetDeleted([14, 15], { 14: {}, skipSelect: true });
  await forgetDeleted([16], undefined as any);
  assert.deepEqual(removed, []);
  assert.equal(keptMarks(), "1-OTHER");
  console.log("PASS  deleted items lose their translation and marks, and nothing goes without a key");
})();
