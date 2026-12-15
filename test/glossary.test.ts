/**
 * The glossary (GitHub #4): matching, replacement, files, extraction, and
 * how each kind of engine receives the terms.
 */
import {
  addTerm,
  caseSensitive,
  findTerm,
  findTerms,
  glossaryTerms,
  importTerms,
  parseExtracted,
  parseTermFile,
  removeTerm,
  replaceTerms,
  serializeTerms,
  termSignature,
  termsIn,
  updateTerm,
  type Term,
} from "../src/modules/refract/glossary";
import {
  cacheKey,
  ENGINES,
  engineByID,
  glossaryInstruction,
  looksEnglish,
  markDictionary,
  translateBatch,
} from "../src/modules/refract/engines";
import { glossaryStale, paragraphsWith } from "../src/modules/refract/fulltext";

const fails: string[] = [];
const ok = (n: string, c: boolean, extra = "") => {
  if (!c) fails.push(n);
  console.log(`${c ? "PASS" : "FAIL"}  ${n} ${extra}`);
};

const g = globalThis as any;
g.Zotero.getMainWindow = () => null;
g.addon.data.refract = { cache: new Map() };

const term = (source: string, target: string, note?: string): Term => ({
  id: source,
  source,
  target,
  note,
  created: 0,
  updated: 0,
});
const T = [
  term("litter decomposition", "枯落物分解"),
  term("microbial carbon use efficiency", "微生物碳利用效率"),
  term("carbon use efficiency", "碳利用效率"),
  term("microbial necromass carbon", "微生物残体碳"),
  term("mineral-associated organic carbon", "矿物结合态有机碳"),
  term("priming effect", "激发效应"),
  term("pH", "pH 值"),
  term("CUE", "碳利用效率（CUE）"),
  term("枯落物", "litter"),
];
const spans = (text: string) => findTerms(text, T).map((m) => text.slice(m.start, m.end));

/* ---------------------------------------------------------------- matching */

ok("case ignored for an ordinary term", caseSensitive("litter decomposition") === false);
ok("case ignored for Title Case", caseSensitive("Priming Effect") === false);
ok("case kept for pH", caseSensitive("pH") === true);
ok("case kept for an acronym", caseSensitive("CUE") === true);

ok("matches regardless of case", spans("Litter Decomposition was slow.").join() === "Litter Decomposition");
ok("matches a regular plural", spans("Priming effects were observed.").join() === "Priming effects");
ok("matches y → ies", findTerms("carbon use efficiencies differ", T).length === 1);
ok("a hyphen matches a space", spans("mineral associated organic carbon pools").join() === "mineral associated organic carbon");
ok("a space matches a hyphen", findTerms("litter-decomposition rates", T).length === 1);
ok("no match inside a word", findTerms("decolitter decompositionally", T).length === 0);
ok("the longest overlapping term wins", spans("Microbial carbon use efficiency (CUE) rose.").join("|") === "Microbial carbon use efficiency|CUE");
ok("a cased term keeps its case", findTerms("soil pH rose; PH and phase did not", T).length === 1);
ok("an acronym is not matched in lower case", findTerms("a cue was given", T).length === 0);
ok("a CJK term matches inside CJK text", spans("枯落物分解速率").join() === "枯落物");
ok("termsIn lists each entry once", termsIn("priming effect and priming effects", T).length === 1);

ok(
  "replacement puts the rendering in place of each term",
  replaceTerms("The priming effect on litter decomposition was weak.", T) === "The 激发效应 on 枯落物分解 was weak.",
  replaceTerms("The priming effect on litter decomposition was weak.", T),
);

const sigA = termSignature([T[0], T[5]]);
ok("signature ignores order", sigA === termSignature([T[5], T[0]]));
ok("signature changes with a rendering", sigA !== termSignature([T[0], term("priming effect", "启动效应")]));
ok("no terms, no signature", termSignature([]) === "");
ok("cache key without terms is unchanged", cacheKey("google", "zh-CN", "abc") === cacheKey("google", "zh-CN", "abc", ""));
ok("cache key with terms differs", cacheKey("google", "zh-CN", "abc", sigA) !== cacheKey("google", "zh-CN", "abc"));

/* ------------------------------------------------------------------- files */

const csv = '﻿source,target,note\r\n"litter decomposition",枯落物分解,"plant litter, leaves"\r\npriming effect,激发效应,\r\n';
let parsed = parseTermFile(csv, "terms.csv");
ok("CSV: header skipped, quotes and BOM handled", parsed.length === 2 && parsed[0].note === "plant litter, leaves" && parsed[1].target === "激发效应", JSON.stringify(parsed));
parsed = parseTermFile("英文\t中文\nlitter decomposition\t枯落物分解\n", "terms.tsv");
ok("TSV with a Chinese header", parsed.length === 1 && parsed[0].source === "litter decomposition");
parsed = parseTermFile("litter decomposition;枯落物分解\npriming effect;激发效应", "terms.csv");
ok("semicolon-separated", parsed.length === 2 && parsed[1].target === "激发效应");
parsed = parseTermFile('[{"source":"priming effect","target":"激发效应","note":"n"}]', "x.json");
ok("JSON list", parsed.length === 1 && parsed[0].note === "n");
parsed = parseTermFile('{"priming effect":"激发效应","litter decomposition":"枯落物分解"}', "x.json");
ok("JSON map", parsed.length === 2);
const roundTrip = [term("a, \"quoted\" term", "译法", "note, with comma"), term("priming effect", "激发效应")];
parsed = parseTermFile(serializeTerms(roundTrip, "csv"), "x.csv");
ok("CSV export reads back", parsed.length === 2 && parsed[0].source === 'a, "quoted" term' && parsed[0].note === "note, with comma", JSON.stringify(parsed));
parsed = parseTermFile(serializeTerms(roundTrip, "json"), "x.json");
ok("JSON export reads back", parsed.length === 2 && parsed[1].target === "激发效应");

/* -------------------------------------------------------------- extraction */

const extracted = parseExtracted(
  'Here you go:\n```json\n[{"source":"priming effect","target":"激发效应","note":"n"},{"source":"Priming Effect","target":"x"},{"source":"","target":"y"}]\n```',
);
ok("extraction: fenced JSON read, duplicates and empties dropped", extracted.length === 1 && extracted[0].target === "激发效应", JSON.stringify(extracted));
ok("extraction: nothing usable", parseExtracted("no JSON here").length === 0);

/* ----------------------------------------------------------------- storage */

const first = addTerm({ source: "  litter   decomposition ", target: "枯落物分解" });
ok("add: whitespace tidied", first.source === "litter decomposition" && glossaryTerms().length === 1);
addTerm({ source: "Litter decomposition", target: "凋落物分解" });
ok("add: the same term updates instead of duplicating", glossaryTerms().length === 1 && glossaryTerms()[0].target === "凋落物分解");
const second = addTerm({ source: "priming effect", target: "激发效应" });
ok("update: refused when it would duplicate another entry", updateTerm(second.id, { source: "litter decomposition", target: "x" }) === "duplicate");
ok("update: refused when emptied", updateTerm(second.id, { source: "priming effect", target: " " }) === "empty");
ok("update: applied", updateTerm(second.id, { source: "priming effect", target: "启动效应" }) === "" && findTerm("Priming effect")?.target === "启动效应");
const imported = importTerms([
  { source: "priming effect", target: "激发效应" },
  { source: "litter decomposition", target: "凋落物分解" },
  { source: "microbial necromass carbon", target: "微生物残体碳" },
  { source: "", target: "x" },
]);
ok("import: counted", imported.added === 1 && imported.updated === 1 && imported.unchanged === 1 && imported.skipped === 1, JSON.stringify(imported));
removeTerm(second.id);
ok("remove", !findTerm("priming effect") && glossaryTerms().length === 2);

/* ----------------------------------------------------------- engine shapes */

ok("prompt lists the terms", /priming effect → 激发效应 \(n\)/.test(glossaryInstruction([term("priming effect", "激发效应", "n")])));
ok("prompt empty without terms", glossaryInstruction([]) === "");
ok(
  "Microsoft markup around each term",
  markDictionary("The priming effect was weak.", T) ===
    'The <mstrans:dictionary translation="激发效应">priming effect</mstrans:dictionary> was weak.',
);
ok("Microsoft: a rendering with a quote is left out", markDictionary("x priming effect", [term("priming effect", 'a"b')]) === "x priming effect");
ok("English detected", looksEnglish(["The results of the experiment are shown in Table 2 and discussed below."]));
ok("German not taken for English", !looksEnglish(["Die Ergebnisse des Experiments sind in Tabelle 2 dargestellt und werden unten diskutiert."]));
ok("Chinese not taken for English", !looksEnglish(["结果见表 2。"]));
ok("a short German sentence not taken for English", !looksEnglish(["Die litter decomposition wurde im Winter gemessen."]));
ok("a short English term is English", looksEnglish(["litter decomposition rate"]));

(globalThis as any).__testsDone = (async () => {
  const zotero = g.Zotero;
  const previousHTTP = zotero.HTTP;
  const previousPrefs = zotero.Prefs;
  const calls: any[] = [];
  let reply: (call: any) => { status?: number; body: string } = () => ({ body: "{}" });
  zotero.HTTP = {
    request: async (method: string, url: string, options: any) => {
      const call = { method, url, ...options };
      calls.push(call);
      const { status = 200, body } = reply(call);
      if (status >= 400) throw { xmlhttp: { status, responseText: body } };
      return { status, responseText: body, response: body };
    },
  };
  try {
    /* Microsoft: markup sent; markup echoed back means it was not applied, and the text goes again without it. */
    calls.length = 0;
    reply = (call) => {
      const texts = JSON.parse(call.body).map((entry: any) => entry.Text);
      return { body: JSON.stringify(texts.map((text: string) => ({ translations: [{ text: text.includes("mstrans") && text.includes("weak") ? text : "译" }] }))) };
    };
    const ms = await engineByID("microsoft").translate(["The priming effect was weak.", "No terms."], {
      from: "auto",
      to: "zh-CN",
      keys: { key: "k" },
      terms: [T[5]],
    });
    ok("microsoft: dynamic dictionary in the request", calls[0].body.includes("mstrans:dictionary translation=\\\"激发效应\\\""), calls[0].body);
    ok("microsoft: echoed markup is sent again with the term replaced", calls.length === 2 && calls[1].body.includes("激发效应 was weak") && ms[0] === "译", JSON.stringify(ms));

    /* DeepL: one glossary created and reused; a change replaces it; a refusal falls back to replacement. */
    calls.length = 0;
    let glossaries = 0;
    reply = (call) => {
      if (call.url.endsWith("/v2/glossaries")) return { body: JSON.stringify({ glossary_id: `g${++glossaries}` }) };
      if (call.method === "DELETE") return { status: 204, body: "" };
      const params = new URLSearchParams(call.body);
      return { body: JSON.stringify({ translations: params.getAll("text").map(() => ({ text: "译" })) }) };
    };
    const deepl = engineByID("deepl");
    const ctx = { from: "auto", to: "zh-CN", keys: { authKey: "abc:fx" }, terms: [glossaryTerms()[0]] };
    const sentence = ["Litter decomposition was measured over the course of the year in the forest."];
    await deepl.translate(sentence, ctx);
    const created = calls.find((c) => c.url.endsWith("/v2/glossaries"));
    const used = new URLSearchParams(calls[calls.length - 1].body);
    ok("deepl: glossary created from the whole glossary", !!created && JSON.parse(created.body).entries.split("\n").length === glossaryTerms().length && JSON.parse(created.body).source_lang === "en" && JSON.parse(created.body).target_lang === "zh", created?.body);
    ok("deepl: translation names the glossary and the source", used.get("glossary_id") === "g1" && used.get("source_lang") === "EN" && used.get("target_lang") === "ZH-HANS", calls[calls.length - 1].body);
    calls.length = 0;
    await deepl.translate(sentence, ctx);
    ok("deepl: the glossary is reused while unchanged", !calls.some((c) => c.url.endsWith("/v2/glossaries")) && new URLSearchParams(calls[0].body).get("glossary_id") === "g1");
    addTerm({ source: "soil respiration", target: "土壤呼吸" });
    calls.length = 0;
    await deepl.translate(sentence, ctx);
    const deleted = calls.findIndex((c) => c.method === "DELETE" && c.url.endsWith("/v2/glossaries/g1"));
    const recreated = calls.findIndex((c) => c.method === "POST" && c.url.endsWith("/v2/glossaries"));
    // DeepL API Free allows one glossary per account: the old one must go first.
    ok("deepl: a changed glossary replaces the old one, deleting it first", deleted >= 0 && recreated > deleted, calls.map((c) => `${c.method} ${c.url}`).join(", "));
    /* "Too many glossaries": Prism's own leftovers are removed, the user's are not. */
    calls.length = 0;
    let orphanGone = false;
    reply = (call) => {
      if (call.method === "GET") return { body: JSON.stringify({ glossaries: [{ glossary_id: "orphan", name: "Zotero Prism" }, { glossary_id: "mine", name: "My own" }] }) };
      if (call.method === "DELETE") {
        if (call.url.endsWith("/orphan")) orphanGone = true;
        return { status: 204, body: "" };
      }
      if (call.url.endsWith("/v2/glossaries")) {
        return orphanGone ? { body: '{"glossary_id":"fresh"}' } : { status: 456, body: '{"message":"Too many glossaries"}' };
      }
      const params = new URLSearchParams(call.body);
      return { body: JSON.stringify({ translations: params.getAll("text").map(() => ({ text: "译" })) }) };
    };
    await deepl.translate(sentence, { ...ctx, keys: { authKey: "other:fx" } });
    ok("deepl: a leftover Prism glossary is removed when the account is full", orphanGone && !calls.some((c) => c.url.endsWith("/mine")) && new URLSearchParams(calls[calls.length - 1].body).get("glossary_id") === "fresh", calls.map((c) => `${c.method} ${c.url}`).join(", "));
    reply = (call) => {
      if (call.url.endsWith("/v2/translate") && new URLSearchParams(call.body).has("glossary_id")) {
        return { status: 400, body: '{"message":"Unsupported glossary language pair"}' };
      }
      const params = new URLSearchParams(call.body);
      return { body: JSON.stringify({ translations: params.getAll("text").map((text) => ({ text })) }) };
    };
    calls.length = 0;
    const fallback = await deepl.translate(sentence, ctx);
    ok("deepl: a refused glossary falls back to replacing the terms", fallback[0].startsWith("凋落物分解 was measured"), JSON.stringify(fallback));
    ok("deepl: with the terms replaced, the source is named", new URLSearchParams(calls[calls.length - 1].body).get("source_lang") === "EN", calls[calls.length - 1].body);
    calls.length = 0;
    await deepl.translate(sentence, ctx);
    ok("deepl: a refused pair is not tried again this session", !calls.some((c) => new URLSearchParams(c.body || "").has("glossary_id")));
    const german = await deepl.translate(["Die Streuzersetzung wurde gemessen."], { ...ctx, terms: [] });
    ok("deepl: no terms, no glossary", german.length === 1);

    /* The pipeline: replacement for an engine without glossary support, and the cache keyed by the terms. */
    const seen: string[] = [];
    const sources: string[] = [];
    let echo = false;
    const plain = {
      id: "test-plain",
      label: "Plain",
      batch: 4,
      translate: async (texts: string[], c: any) => {
        seen.push(...texts);
        sources.push(c.from);
        return texts.map((text) => (echo ? text : `译：${text}`));
      },
    };
    const engines = ENGINES.splice(0, ENGINES.length, plain as any);
    try {
      const text = "Litter decomposition slowed.";
      let out = await translateBatch([text, "Nothing here."], { engine: "test-plain", to: "zh-CN" });
      ok("pipeline: terms replaced before sending", seen[0] === "凋落物分解 slowed." && seen[1] === "Nothing here." && out[0] === "译：凋落物分解 slowed.", JSON.stringify(seen));
      ok("pipeline: with terms replaced into English, the source is named", sources[0] === "en", JSON.stringify(sources));
      seen.length = 0;
      out = await translateBatch([text], { engine: "test-plain", to: "zh-CN" });
      ok("pipeline: unchanged glossary answers from the cache", seen.length === 0 && out[0] === "译：凋落物分解 slowed.");
      addTerm({ source: "litter decomposition", target: "枯落物分解" });
      out = await translateBatch([text, "Nothing here."], { engine: "test-plain", to: "zh-CN" });
      ok("pipeline: a changed rendering misses the cache; text without terms does not", seen.join("|") === "枯落物分解 slowed.", JSON.stringify(seen));
      seen.length = 0;
      zotero.Prefs = { get: (key: string) => (key.endsWith("refract.glossaryReplace") ? false : undefined), set: () => {} };
      out = await translateBatch([text], { engine: "test-plain", to: "zh-CN" });
      ok("pipeline: with replacement off the source goes as it is", seen[0] === text, JSON.stringify(seen));
      zotero.Prefs = { get: (key: string) => (key.endsWith("refract.glossary") ? false : undefined), set: () => {} };
      seen.length = 0;
      out = await translateBatch(["Litter decomposition was fast."], { engine: "test-plain", to: "zh-CN" });
      ok("pipeline: a switched-off glossary does nothing", seen[0] === "Litter decomposition was fast.", JSON.stringify(seen));
      zotero.Prefs = previousPrefs;
      echo = true;
      const g2 = g.addon.data.refract.cache.size;
      const incomplete: number[] = [];
      try {
        out = await translateBatch(["Litter decomposition was slow in spring."], {
          engine: "test-plain",
          to: "zh-CN",
          onIncomplete: (missing) => incomplete.push(missing),
        });
        ok("pipeline: replaced text sent back untranslated is not kept", false, JSON.stringify(out));
      } catch {
        ok("pipeline: replaced text sent back untranslated is not kept", g.addon.data.refract.cache.size === g2);
      }
    } finally {
      ENGINES.splice(0, ENGINES.length, ...engines);
      zotero.Prefs = previousPrefs;
    }
  } catch (e) {
    ok("glossary engine scenarios run", false, String((e as any)?.stack || e));
  } finally {
    zotero.HTTP = previousHTTP;
  }

  /* Which paragraphs of an open translation a glossary change affects. A
     paragraph cut by a page break was translated as one text, and is judged
     as one: a term spanning the break counts. */
  {
    const block = (original: string, extra: Record<string, unknown> = {}) => ({
      box: [0, 0, 1, 1], lines: [], original, translated: "译", fontSize: 10, kind: "body", ...extra,
    });
    const current = (text: string) => termSignature(termsIn(text, glossaryTerms()));
    const first = "Litter decomposition slowed in winter.";
    const overlay = {
      pages: new Map<number, any[]>([
        [0, [block(first, { terms: current(first) }), block("The effect of root exudates on soil organic", { unit: "u1", part: 0 })]],
        [1, [block("matter was strong.", { unit: "u1", part: 1 })]],
      ]),
    };
    g.addon.data.refract.overlays = new Map([["r1", overlay]]);
    const reader = { _instanceID: "r1" };
    ok("stale: nothing while the glossary is unchanged", glossaryStale(reader) === 0, String(glossaryStale(reader)));
    addTerm({ source: "soil organic matter", target: "土壤有机质" });
    ok("stale: a term across a page break marks its paragraph", glossaryStale(reader) === 1, String(glossaryStale(reader)));
    ok("count: paragraphs containing a term", paragraphsWith(reader, "soil organic matter") === 1 && paragraphsWith(reader, "litter decomposition") === 1);
    addTerm({ source: "litter decomposition", target: "凋落物分解" });
    ok("stale: a changed rendering marks the paragraphs using it", glossaryStale(reader) === 2, String(glossaryStale(reader)));
  }

  console.log(fails.length ? `\n${fails.length} FAILURES` : "\nall green");
  process.exit(fails.length ? 1 : 0);
})();
