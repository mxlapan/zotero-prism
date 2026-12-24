/**
 * The personal glossary: fixed renderings for terms, applied to every
 * translation (GitHub #4).
 *
 * Correcting a term by hand in one paragraph left it to the engine everywhere
 * else, in this paper and the next. A glossary entry is a source term and the
 * rendering to use for it. Before a batch is sent, each text is matched
 * against the glossary; the terms it contains go to the engine in whatever
 * form that engine understands (see engines.ts), are part of the cache key,
 * and are recorded on the translated paragraphs so that a later change to the
 * glossary can find the paragraphs it affects.
 *
 * Matching is lenient where academic text varies and strict where it does
 * not: case is ignored unless the term itself is cased inside a word (pH,
 * CUE, mRNA); spaces and hyphens are interchangeable; a regular English
 * plural matches; and a match must not start or end inside a word.
 * Overlapping matches resolve to the longest, so "microbial carbon use
 * efficiency" wins over "carbon use efficiency".
 *
 * One file, `<data dir>/prism/glossary.json`, shared by every library.
 */

import { getPref } from "../../utils/prefs";
import { hash } from "../../utils/text";
import { JSONStore } from "../../utils/store";

export interface Term {
  id: string;
  source: string;
  target: string;
  note?: string;
  created: number;
  updated: number;
}

/** A term as entered, imported or extracted, before it has an id. */
export interface TermInput {
  source: string;
  target: string;
  note?: string;
}

export interface TermMatch {
  term: Term;
  start: number;
  end: number;
}

interface GlossaryFile {
  version: 1;
  terms: Term[];
}

const store = new JSONStore<GlossaryFile>("glossary", { version: 1, terms: [] });
let loaded = false;
const listeners = new Set<() => void>();

/* ----------------------------------------------------------------- storage */

export async function loadGlossary(): Promise<Term[]> {
  if (!loaded) {
    const data = await store.load();
    const terms = Array.isArray(data?.terms) ? data.terms : [];
    const usable = terms.filter(valid);
    // Written back only when something had to be dropped.
    if (!Array.isArray(data?.terms) || usable.length !== terms.length || data?.version !== 1) {
      store.set({ version: 1, terms: usable });
    }
    loaded = true;
  }
  return glossaryTerms();
}

/** Every entry, whether or not the glossary is switched on. */
export function glossaryTerms(): Term[] {
  return store.get().terms;
}

/** The entries to apply: none while the glossary is switched off. */
export function activeTerms(): Term[] {
  if (!getPref<boolean>("refract.glossary", true)) return [];
  return glossaryTerms();
}

/** Whether engines without glossary support get the terms replaced in the source. */
export function glossaryReplaceOn(): boolean {
  return getPref<boolean>("refract.glossaryReplace", true);
}

export function onGlossaryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(terms: Term[]) {
  store.set({ version: 1, terms });
  patterns.clear();
  void store.flush();
  for (const listener of listeners) {
    try {
      listener();
    } catch (e) {
      Zotero.debug(`[Prism] glossary listener failed: ${e}`);
    }
  }
}

function valid(term: any): term is Term {
  return (
    term &&
    typeof term.id === "string" &&
    typeof term.source === "string" &&
    typeof term.target === "string" &&
    !!term.source.trim() &&
    !!term.target.trim()
  );
}

/** Whitespace collapsed: no tabs or line breaks, which a DeepL glossary rejects. */
function tidy(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The key two entries collide on: the same term, up to case where case is ignored. */
export function termKey(source: string): string {
  const clean = tidy(source);
  return caseSensitive(clean) ? clean : clean.toLowerCase();
}

function newID(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Why an entry cannot be saved, or "" when it can. */
export function termProblem(input: TermInput): "" | "empty" | "long" {
  const source = tidy(input.source);
  const target = tidy(input.target);
  if (!source || !target) return "empty";
  if (source.length > 200 || target.length > 400) return "long";
  return "";
}

export function findTerm(source: string): Term | undefined {
  const key = termKey(source);
  return glossaryTerms().find((term) => termKey(term.source) === key);
}

/** Add an entry, or update the one with the same source term. */
export function addTerm(input: TermInput): Term {
  if (termProblem(input)) throw new Error(`invalid glossary entry: ${input.source}`);
  const now = Date.now();
  const source = tidy(input.source);
  const target = tidy(input.target);
  const note = tidy(input.note) || undefined;
  const terms = [...glossaryTerms()];
  const key = termKey(source);
  const at = terms.findIndex((term) => termKey(term.source) === key);
  if (at >= 0) {
    terms[at] = { ...terms[at], source, target, note, updated: now };
    commit(terms);
    return terms[at];
  }
  const term: Term = { id: newID(), source, target, note, created: now, updated: now };
  terms.unshift(term);
  commit(terms);
  return term;
}

/**
 * Change an entry. Refused, with the reason, when the new source term is
 * empty or already has an entry of its own.
 */
export function updateTerm(id: string, input: TermInput): "" | "empty" | "long" | "duplicate" {
  const problem = termProblem(input);
  if (problem) return problem;
  const terms = [...glossaryTerms()];
  const at = terms.findIndex((term) => term.id === id);
  if (at < 0) return "";
  const source = tidy(input.source);
  const key = termKey(source);
  if (terms.some((term, index) => index !== at && termKey(term.source) === key)) return "duplicate";
  const next: Term = {
    ...terms[at],
    source,
    target: tidy(input.target),
    note: tidy(input.note) || undefined,
  };
  if (
    next.source === terms[at].source &&
    next.target === terms[at].target &&
    next.note === terms[at].note
  ) {
    return "";
  }
  next.updated = Date.now();
  terms[at] = next;
  commit(terms);
  return "";
}

export function removeTerm(id: string) {
  const terms = glossaryTerms().filter((term) => term.id !== id);
  if (terms.length !== glossaryTerms().length) commit(terms);
}

/** Merge a list into the glossary; an entry for a term already there replaces its rendering. */
export function importTerms(list: TermInput[]): { added: number; updated: number; unchanged: number; skipped: number } {
  const result = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  const terms = [...glossaryTerms()];
  const index = new Map(terms.map((term, at) => [termKey(term.source), at]));
  const now = Date.now();
  for (const input of list) {
    if (termProblem(input)) {
      result.skipped++;
      continue;
    }
    const source = tidy(input.source);
    const target = tidy(input.target);
    const note = tidy(input.note) || undefined;
    const key = termKey(source);
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, terms.length);
      terms.push({ id: newID(), source, target, note, created: now, updated: now });
      result.added++;
    } else if (terms[at].target !== target || (note && terms[at].note !== note)) {
      terms[at] = { ...terms[at], target, note: note ?? terms[at].note, updated: now };
      result.updated++;
    } else {
      result.unchanged++;
    }
  }
  if (result.added || result.updated) commit(terms);
  return result;
}

/* ---------------------------------------------------------------- matching */

/** Letters that make up words with spaces between them, and digits. */
const WORDISH = "\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{N}";
const WORDISH_RE = new RegExp(`[${WORDISH}]`, "u");
const HYPHEN = "-‐‑‒–";
/** A space or a hyphen in a term matches either, with any spacing. */
const SEPARATOR = `(?:\\s+|\\s*[${HYPHEN}]\\s*)`;

/**
 * Case matters only when the term is cased inside a word — pH, CUE, mRNA,
 * C:N. An entry typed as "Priming Effect" still matches "priming effect".
 */
export function caseSensitive(source: string): boolean {
  return source
    .split(/[\s\-‐-–/]+/)
    .some((word) => /\p{Lu}/u.test([...word].slice(1).join("")));
}

const patterns = new Map<string, RegExp | null>();

export function termPattern(source: string): RegExp | null {
  const clean = tidy(source);
  if (patterns.has(clean)) return patterns.get(clean)!;
  let pattern: RegExp | null = null;
  if (clean) {
    const chars = [...clean];
    let body = "";
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === " " || HYPHEN.includes(ch)) {
        while (i + 1 < chars.length && (chars[i + 1] === " " || HYPHEN.includes(chars[i + 1]))) i++;
        body += SEPARATOR;
        continue;
      }
      body += ch.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    }
    const last = chars[chars.length - 1];
    if (/[a-z]/i.test(last)) {
      // Regular English plurals: effect(s), process(es), efficienc(y|ies).
      if (/[^aeiou]y$/i.test(clean)) body = `${body.slice(0, -1)}(?:y|ies)`;
      else body += "(?:e?s)?";
    }
    const head = WORDISH_RE.test(chars[0]) ? `(?<![${WORDISH}])` : "";
    const tail = WORDISH_RE.test(last) ? `(?![${WORDISH}])` : "";
    try {
      pattern = new RegExp(`${head}${body}${tail}`, caseSensitive(clean) ? "gu" : "giu");
    } catch {
      pattern = null;
    }
  }
  patterns.set(clean, pattern);
  return pattern;
}

/** A cheap test that rules out most terms before their pattern runs. */
function probe(source: string): string {
  const first = tidy(source).split(/[\s\-‐-–]+/)[0] || "";
  return [...first.toLowerCase()].slice(0, 4).join("");
}

/** Where the glossary's terms occur in a text: no overlaps, longest first, in text order. */
export function findTerms(text: string, terms: Term[]): TermMatch[] {
  if (!text || !terms.length) return [];
  const lower = text.toLowerCase();
  const hits: TermMatch[] = [];
  for (const term of terms) {
    const lead = probe(term.source);
    if (lead && !lower.includes(lead)) continue;
    const pattern = termPattern(term.source);
    if (!pattern) continue;
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (!match[0]) continue;
      const start = match.index ?? 0;
      hits.push({ term, start, end: start + match[0].length });
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const taken: TermMatch[] = [];
  for (const hit of hits) {
    if (!taken.some((other) => hit.start < other.end && other.start < hit.end)) taken.push(hit);
  }
  return taken.sort((a, b) => a.start - b.start);
}

/** The distinct entries that occur in a text. */
export function termsIn(text: string, terms: Term[]): Term[] {
  const seen = new Set<Term>();
  for (const match of findTerms(text, terms)) seen.add(match.term);
  return [...seen];
}

/**
 * Identifies a set of entries, renderings included, for cache keys and for
 * telling whether a paragraph was translated under the current glossary.
 * Empty for no entries, so text without terms keeps its old cache key.
 */
export function termSignature(terms: Term[]): string {
  if (!terms.length) return "";
  const lines = [...new Set(terms.map((term) => `${term.source}\u0001${term.target}`))].sort();
  return hash(lines.join("\u0002"));
}

/** The text with every term replaced by its rendering, for engines that take no glossary. */
export function replaceTerms(text: string, terms: Term[]): string {
  const matches = findTerms(text, terms);
  if (!matches.length) return text;
  let out = "";
  let at = 0;
  for (const match of matches) {
    out += text.slice(at, match.start) + match.term.target;
    at = match.end;
  }
  return out + text.slice(at);
}

/* ------------------------------------------------------- import and export */

const SOURCE_HEADER = /^(source|term|terms|english|en|src|原文|术语|英文|源语言)$/i;
const TARGET_HEADER = /^(target|translation|rendering|chinese|zh|tgt|译文|译法|中文|目标语言|翻译)$/i;

/** Rows of a CSV or TSV file, quotes and embedded line breaks handled. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

/**
 * Entries from a glossary file: CSV, TSV or JSON. Columns are source, target
 * and an optional note; a header row is recognised and skipped. JSON may be
 * a list of objects, `{ terms: [...] }` as exported, or a plain
 * `{ "term": "rendering" }` map.
 */
export function parseTermFile(text: string, name = ""): TermInput[] {
  const body = text.replace(/^﻿/, "");
  const trimmed = body.trim();
  if (!trimmed) return [];
  if (/\.json$/i.test(name) || /^[[{]/.test(trimmed)) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : Array.isArray(data?.terms) ? data.terms : null;
    if (list) {
      return list
        .map((entry: any) => ({
          source: String(entry?.source ?? entry?.term ?? entry?.en ?? ""),
          target: String(entry?.target ?? entry?.translation ?? entry?.zh ?? ""),
          note: entry?.note ? String(entry.note) : undefined,
        }))
        .filter((entry: TermInput) => entry.source.trim() || entry.target.trim());
    }
    if (data && typeof data === "object") {
      return Object.entries(data).map(([source, target]) => ({ source, target: String(target ?? "") }));
    }
    return [];
  }
  const firstLine = body.split(/\r?\n/, 1)[0];
  const delimiter = /\.tsv$/i.test(name) || firstLine.includes("\t")
    ? "\t"
    : (firstLine.match(/;/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0)
      ? ";"
      : ",";
  const rows = parseDelimited(body, delimiter);
  if (rows.length && SOURCE_HEADER.test(rows[0][0]?.trim() || "") && TARGET_HEADER.test(rows[0][1]?.trim() || "")) {
    rows.shift();
  }
  return rows.map((cells) => ({
    source: cells[0] || "",
    target: cells[1] || "",
    note: cells.slice(2).join(delimiter).trim() || undefined,
  }));
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The glossary as a file. CSV carries a byte-order mark so that Excel reads it as UTF-8. */
export function serializeTerms(terms: Term[], format: "csv" | "json"): string {
  if (format === "json") {
    return JSON.stringify(
      {
        version: 1,
        terms: terms.map((term) => ({
          source: term.source,
          target: term.target,
          ...(term.note ? { note: term.note } : {}),
        })),
      },
      null,
      2,
    );
  }
  const lines = ["source,target,note"];
  for (const term of terms) {
    lines.push([term.source, term.target, term.note || ""].map(csvCell).join(","));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

/* ------------------------------------------------------------- extraction */

/** The request that asks a chat model for the terms of a paper. */
export function extractionMessages(text: string, language: string, known: string[]) {
  const skip = known.length
    ? `\nThese terms are already in the glossary; leave them out: ${known.slice(0, 200).join("; ")}.`
    : "";
  return [
    {
      role: "system" as const,
      content:
        "You build translation glossaries for researchers. You pick out the field-specific terms of a paper and give the rendering an expert in the field would use.",
    },
    {
      role: "user" as const,
      content:
        `From the paper below, list up to 40 domain-specific terms or multi-word phrases whose translation into ${language} must stay consistent across the paper. ` +
        `For each, give the standard rendering used in the ${language} literature of this field. ` +
        "Leave out everyday words, people's names, journal names, and abbreviations the paper does not define. " +
        "Use the term's base form as it appears in the paper (singular, not capitalised unless it always is). " +
        `Answer with JSON only, no commentary: [{"source": "...", "target": "...", "note": "a few words on its meaning in this paper"}].${skip}` +
        `\n\n--- PAPER ---\n${text}`,
    },
  ];
}

/**
 * Entries out of the model's answer, tolerating code fences and text around
 * the JSON. Of an answer cut off at the token limit, the entries that are whole
 * are kept.
 */
export function parseExtracted(answer: string): TermInput[] {
  const start = answer.indexOf("[");
  if (start < 0) return [];
  const end = answer.lastIndexOf("]");
  let data: unknown;
  try {
    data = JSON.parse(answer.slice(start, end + 1));
  } catch {
    data = (answer.slice(start).match(/\{[^{}]*\}/g) || []).flatMap((entry) => {
      try {
        return [JSON.parse(entry)];
      } catch {
        return [];
      }
    });
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: TermInput[] = [];
  for (const entry of data as any[]) {
    const input = {
      source: tidy(entry?.source ?? entry?.term),
      target: tidy(entry?.target ?? entry?.translation),
      note: tidy(entry?.note) || undefined,
    };
    if (termProblem(input)) continue;
    const key = termKey(input.source);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(input);
  }
  return out;
}
