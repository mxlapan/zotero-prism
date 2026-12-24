/**
 * Short explanations of difficult terms, shown where a paper first uses them.
 *
 * Asking the translating model to explain a term "the first time it appears"
 * cannot work: the paper goes out in batches that run side by side, and none of
 * them knows what the others have explained. So the notes are made separately —
 * one request over the finished translation — and placed by looking the terms
 * up in the paragraphs in reading order. They are kept beside the translation,
 * never in it: showing or hiding them asks nothing of an engine, they work with
 * every engine, and editing or copying a paragraph does not involve them.
 *
 * Pure: no DOM, no requests.
 */

import { findTerms, type Term } from "./glossary";
import type { Mark } from "./marks";
import type { Block } from "./saved";

export interface TermNote {
  /** the term as the original has it */
  source: string;
  /** its rendering in the translation */
  target: string;
  note: string;
}

/** Text put into a paragraph for display, before the character at `at`. */
export interface Insertion {
  at: number;
  text: string;
}

export interface NotePlan {
  inline: Map<Block, Insertion[]>;
  /** notes whose rendering the translation does not contain, for the hover tip */
  hover: Map<Block, TermNote[]>;
}

/** Longer than this it is an encyclopedia entry, not a note in a sentence. */
const LONGEST_NOTE = 90;
/** How much longer notes may make a paragraph, which has to stay in its box. */
const ROOM = 0.35;

/** A bracket straight after the term, usually its abbreviation. */
const BRACKET = /^\s*[（(][^（()）]{1,40}[)）]/;

/**
 * Where each note goes: after the term's rendering, in the first paragraph of
 * running text that has both the term and its rendering, and room for the
 * note. A term with no such paragraph is left to the hover tip of the first
 * one that has the term. `blocks` is in reading order.
 */
export function planNotes(blocks: Block[], notes: TermNote[]): NotePlan {
  const plan: NotePlan = { inline: new Map(), hover: new Map() };
  const usable = notes.filter((note) => note.note && note.note.length <= LONGEST_NOTE);
  if (!usable.length) return plan;
  // All terms are looked up together, so that the longest wins: a note on
  // "soil carbon" does not end up inside "soil carbon pool".
  const lookup = (word: (note: TermNote) => string): Term[] =>
    usable.map((note, i) => ({ id: String(i), source: word(note), target: "", created: 0, updated: 0 }));
  const sources = lookup((note) => note.source);
  const targets = lookup((note) => note.target);
  const prose = blocks
    .filter((block) => block.kind === "body" && block.translated)
    .map((block) => ({
      block,
      has: new Set(findTerms(block.original, sources).map((match) => match.term.id)),
      renders: findTerms(block.translated, targets),
      room: Math.max(30, block.translated.length * ROOM),
    }));

  usable.forEach((note, i) => {
    const id = String(i);
    const holding = prose.filter((entry) => entry.has.has(id));
    if (!holding.length) return;
    const text = `〔${note.note}〕`;
    for (const entry of holding) {
      const match = entry.renders.find((hit) => hit.term.id === id);
      if (!match || text.length > entry.room) continue;
      const { block } = entry;
      const at = match.end + (BRACKET.exec(block.translated.slice(match.end))?.[0].length ?? 0);
      entry.room -= text.length;
      plan.inline.set(block, [...(plan.inline.get(block) || []), { at, text }]);
      return;
    }
    const { block } = holding[0];
    plan.hover.set(block, [...(plan.hover.get(block) || []), note]);
  });
  for (const list of plan.inline.values()) list.sort((a, b) => a.at - b.at);
  return plan;
}

/**
 * A paragraph's text with its notes in place, and the marks over it moved
 * along. Each note becomes a mark of its own, for its styling.
 */
export function withNotes(
  text: string,
  insertions: Insertion[] = [],
  marks: Mark[] = [],
): { text: string; marks: Mark[] } {
  if (!insertions.length) return { text, marks };
  let out = "";
  let from = 0;
  const added: Mark[] = [];
  for (const { at, text: note } of insertions) {
    out += text.slice(from, at);
    added.push({ start: out.length, end: out.length + note.length, color: "", kind: "note" });
    out += note;
    from = at;
  }
  out += text.slice(from);
  const before = (index: number, inclusive: boolean) =>
    insertions
      .filter(({ at }) => (inclusive ? at <= index : at < index))
      .reduce((sum, { text: note }) => sum + note.length, 0);
  const moved = marks.map((mark) => ({
    ...mark,
    start: mark.start + before(mark.start, true),
    end: mark.end + before(mark.end, false),
  }));
  return { text: out, marks: [...moved, ...added] };
}

/** How much of the paper goes into the request, in characters. */
const SAMPLE = 40_000;

/** The request for the notes: the paper's paragraphs, each with its translation. */
export function noteMessages(blocks: Block[], language: string) {
  let sample = "";
  for (const block of blocks) {
    if (block.kind !== "body" || !block.translated) continue;
    const pair = `${block.original}\n=> ${block.translated}\n\n`;
    if (sample.length + pair.length > SAMPLE) break;
    sample += pair;
  }
  return [
    {
      role: "system" as const,
      content:
        "You help researchers read papers outside their own field by explaining the terms they are unlikely to know.",
    },
    {
      role: "user" as const,
      content:
        `Below are paragraphs of a paper, each followed by its translation into ${language} after "=>". ` +
        "Pick up to 20 technical terms that a graduate student from a neighbouring field would probably not know. " +
        "Leave out everyday words, names of people and journals, units, and terms the paper itself explains where it introduces them. " +
        'For each give "source": the term as the original has it; "target": the words that render it, copied exactly from the translation; ' +
        `"note": what it means, in ${language}, in one phrase of at most 12 words (25 characters in Chinese or Japanese), without brackets or a full stop. ` +
        'Answer with JSON only, no commentary: [{"source": "...", "target": "...", "note": "..."}].' +
        `\n\n--- PAPER ---\n${sample}`,
    },
  ];
}
