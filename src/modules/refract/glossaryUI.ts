/**
 * The glossary's windows: adding a term from the reader, picking from the
 * terms a model extracted from a paper, and importing or exporting the
 * glossary as a file.
 *
 * Like the translation editor, the cards open in the window that holds the
 * reader rather than inside the PDF page, where the viewer would take the
 * keyboard (see editor.ts).
 */

import { el, makeDraggable, makeResizable } from "../../utils/dom";
import { bi } from "../../utils/locale";
import { getPref } from "../../utils/prefs";
import { injectAssets } from "../lens/ui";
import { chat } from "../lens/provider";
import { getFullText, getItem, toRegularItem } from "../../utils/item";
import { LANGUAGES, translateText } from "./engines";
import {
  addTerm,
  extractionMessages,
  findTerm,
  glossaryTerms,
  importTerms,
  loadGlossary,
  parseExtracted,
  parseTermFile,
  serializeTerms,
  termProblem,
  type TermInput,
} from "./glossary";
import { glossaryStale, hasOverlay, paragraphsWith, updateForGlossary } from "./fulltext";
import type { Rect } from "../lens/resultPanel";

let currentCard: (() => void) | null = null;

/** The longest selection offered as a term; anything longer is a passage. */
export const TERM_MAX = 120;

function hostWindow(reader: any): Window {
  return (reader?._window as Window | undefined) || (Zotero.getMainWindow() as unknown as Window);
}

function head(doc: Document, title: string, close: () => void): HTMLElement {
  return el(
    doc,
    "div",
    { class: "prism-head" },
    el(doc, "span", { class: "prism-logo" }),
    el(doc, "span", { class: "prism-title", text: title }),
    el(
      doc,
      "div",
      { class: "prism-head-actions" },
      el(doc, "button", { class: "prism-icon-btn", text: "✕", title: "Esc", on: { click: close } }),
    ),
  );
}

function placeNear(root: HTMLElement, win: Window, near?: Rect | null) {
  const box = root.getBoundingClientRect();
  const pad = 8;
  let left = (win.innerWidth - box.width) / 2;
  let top = win.innerHeight * 0.2;
  if (near) {
    left = near.left + near.width + 12;
    if (left + box.width > win.innerWidth - pad) left = near.left - box.width - 12;
    top = near.top;
  }
  left = Math.min(Math.max(pad, left), Math.max(pad, win.innerWidth - box.width - pad));
  top = Math.min(Math.max(pad, top), Math.max(pad, win.innerHeight - box.height - pad));
  root.style.left = `${Math.round(left)}px`;
  root.style.top = `${Math.round(top)}px`;
}

/* ----------------------------------------------------------- add one term */

/**
 * The card for adding a term, prefilled with the selection. When the term is
 * already in the glossary its rendering is shown for editing; otherwise the
 * translation engine's rendering is offered until something is typed. With a
 * translated paper open, saving can update the paragraphs that contain it.
 */
export async function openTermCard(options: { reader: any; source: string; near?: Rect | null }) {
  await loadGlossary();
  currentCard?.();
  const win = hostWindow(options.reader);
  const doc = win.document;
  injectAssets(doc);

  const source = el(doc, "input", {
    class: "prism-search",
    attrs: { type: "text", spellcheck: "false" },
  }) as HTMLInputElement;
  source.value = options.source.replace(/\s+/g, " ").trim();
  const target = el(doc, "input", {
    class: "prism-search",
    attrs: { type: "text", spellcheck: "false", placeholder: bi("Rendering to use", "指定译法") },
  }) as HTMLInputElement;
  const note = el(doc, "input", {
    class: "prism-search",
    attrs: { type: "text", placeholder: bi("Note (optional)", "备注（可选）") },
  }) as HTMLInputElement;
  const status = el(doc, "div", { class: "prism-term-status" });
  const update = el(doc, "input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
  const updateLabel = el(doc, "span");
  const updateRow = el(doc, "label", { class: "prism-term-check" }, update, updateLabel);
  updateRow.hidden = true;

  const save = el(doc, "button", { class: "prism-btn prism-btn-primary", text: bi("Save", "保存") }) as HTMLButtonElement;
  const cancel = el(doc, "button", { class: "prism-btn", text: bi("Cancel", "取消") });

  const close = () => {
    root.remove();
    if (currentCard === close) currentCard = null;
  };
  const root = el(
    doc,
    "div",
    { class: "prism-panel prism-term-card" },
    head(doc, bi("Add to glossary", "加入术语库"), close),
    el(
      doc,
      "div",
      { class: "prism-term-body" },
      el(doc, "label", { class: "prism-editor-label", text: bi("Term", "术语") }),
      source,
      el(doc, "label", { class: "prism-editor-label", text: bi("Rendering", "译法") }),
      target,
      note,
      status,
      updateRow,
    ),
    el(
      doc,
      "div",
      { class: "prism-editor-foot" },
      el(doc, "span", { class: "prism-editor-hint", text: bi("Enter to save · Esc to cancel", "Enter 保存 · Esc 取消") }),
      cancel,
      save,
    ),
  );
  root.style.visibility = "hidden";
  (doc.body || doc.documentElement).append(root);
  placeNear(root, win, options.near);
  root.style.visibility = "";
  makeDraggable(root.querySelector(".prism-head") as HTMLElement, root);
  currentCard = close;

  let typed = false;
  let suggestionFor = "";
  const refresh = () => {
    const existing = findTerm(source.value);
    const problem = termProblem({ source: source.value, target: target.value });
    save.disabled = !!problem;
    status.textContent = existing
      ? bi(`Already in the glossary as "${existing.target}"; saving replaces it.`, `术语库中已有此术语，译法为「${existing.target}」，保存后将替换。`)
      : problem === "long"
        ? bi("Too long for a term.", "内容过长，不宜作为术语。")
        : "";
    const count = hasOverlay(options.reader) ? paragraphsWith(options.reader, source.value) : 0;
    updateRow.hidden = !count;
    updateLabel.textContent = bi(
      ` Update the ${count} paragraph(s) of this translation that contain it`,
      ` 保存后更新本文译文中包含该术语的 ${count} 段`,
    );
  };

  /** The term's rendering as it stands, or the engine's, until the user types one. */
  const suggest = async () => {
    const term = source.value.trim();
    if (typed || !term || term === suggestionFor) return;
    suggestionFor = term;
    const existing = findTerm(term);
    if (existing) {
      target.value = existing.target;
      note.value = existing.note || "";
      refresh();
      return;
    }
    target.value = "";
    target.placeholder = bi("Fetching a suggestion…", "正在获取参考译法…");
    try {
      const suggestion = (await translateText(term)).trim();
      if (!typed && source.value.trim() === term && suggestion && suggestion !== term) {
        target.value = suggestion;
        target.select();
      }
    } catch {
      /* no suggestion; the field stays empty */
    } finally {
      target.placeholder = bi("Rendering to use", "指定译法");
      refresh();
    }
  };

  source.addEventListener("input", refresh);
  source.addEventListener("change", () => void suggest());
  target.addEventListener("input", () => {
    typed = true;
    refresh();
  });
  update.checked = true;

  save.addEventListener("click", async () => {
    const input: TermInput = { source: source.value, target: target.value, note: note.value };
    if (termProblem(input)) return;
    addTerm(input);
    const refreshParagraphs = !updateRow.hidden && update.checked;
    close();
    if (refreshParagraphs) {
      try {
        await updateForGlossary(options.reader);
      } catch (e) {
        Zotero.debug(`[Prism] glossary update failed: ${e}`);
      }
    } else {
      new ztoolkit.ProgressWindow(bi("Glossary", "术语库"))
        .createLine({ text: `${input.source.trim()} → ${input.target.trim()}`, type: "success" })
        .show(2500);
    }
  });
  cancel.addEventListener("click", close);
  root.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (
      event.key === "Enter" &&
      !event.isComposing &&
      // localName: the main window is an XHTML document, where tagName keeps
      // the lower case it was created with.
      (event.target as HTMLElement)?.localName === "input" &&
      (event.target as HTMLInputElement).type === "text"
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!save.disabled) save.click();
    }
  });

  refresh();
  void suggest();
  win.setTimeout(() => {
    target.focus();
    target.select();
  }, 0);
}

/* ------------------------------------------------------- extract with AI */

interface Candidate extends TermInput {
  pick: HTMLInputElement;
  targetInput: HTMLInputElement;
}

/**
 * Ask the chat model for the paper's terms and show them for review: nothing
 * enters the glossary until it is ticked and added. Terms already in the
 * glossary are left out of the request; any the model returns anyway are
 * shown unticked, with their current rendering.
 */
export async function extractTerms(reader: any) {
  await loadGlossary();
  currentCard?.();
  const win = hostWindow(reader);
  const doc = win.document;
  injectAssets(doc);

  const statusLine = el(doc, "span", { class: "prism-sub", text: bi("Reading the paper…", "正在读取全文…") });
  const list = el(doc, "div", { class: "prism-term-list" });
  const all = el(doc, "input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
  all.checked = true;
  const add = el(doc, "button", { class: "prism-btn prism-btn-primary", text: bi("Add to glossary", "加入术语库") }) as HTMLButtonElement;
  add.disabled = true;
  const refreshButton = el(doc, "button", { class: "prism-btn" }) as HTMLButtonElement;
  refreshButton.hidden = true;

  const close = () => {
    root.remove();
    if (currentCard === close) currentCard = null;
  };
  const header = head(doc, bi("Extract terms", "提取术语"), close);
  header.insertBefore(statusLine, header.querySelector(".prism-head-actions"));
  const grip = el(doc, "div", { class: "prism-grip", title: bi("Drag to resize", "拖动调整大小") });
  const root = el(
    doc,
    "div",
    { class: "prism-panel prism-terms" },
    header,
    el(
      doc,
      "div",
      { class: "prism-term-hint" },
      bi(
        "Check the renderings, untick what you do not want, then add. Renderings can be edited here.",
        "请核对译法，取消勾选不需要的术语后加入术语库。译法可在此直接修改。",
      ),
    ),
    list,
    el(
      doc,
      "div",
      { class: "prism-result-foot" },
      el(doc, "label", { class: "prism-term-check prism-result-hint" }, all, ` ${bi("All", "全选")}`),
      refreshButton,
      add,
    ),
    grip,
  );
  root.style.width = `${Math.min(560, win.innerWidth - 16)}px`;
  root.style.height = `${Math.min(520, win.innerHeight - 16)}px`;
  root.style.visibility = "hidden";
  (doc.body || doc.documentElement).append(root);
  placeNear(root, win, null);
  root.style.visibility = "";
  makeDraggable(header, root);
  makeResizable(root, grip);
  currentCard = close;
  root.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });

  const candidates: Candidate[] = [];
  const count = () => {
    const picked = candidates.filter((c) => c.pick.checked).length;
    add.textContent = `${bi("Add to glossary", "加入术语库")} (${picked})`;
    add.disabled = !picked;
  };
  all.addEventListener("change", () => {
    for (const candidate of candidates) candidate.pick.checked = all.checked;
    count();
  });

  try {
    const item = toRegularItem(getItem(reader.itemID));
    const text = await getFullText(item, { maxChars: 40_000 });
    if (!text.trim()) throw new Error(bi("No text could be read from this paper.", "无法读取本文的文字。"));
    const to = getPref<string>("refract.targetLang", "zh-CN");
    const language = LANGUAGES.find((entry) => entry.code === to)?.label || to;
    statusLine.textContent = bi("Extracting terms…", "正在提取术语…");
    const known = glossaryTerms().map((term) => term.source);
    const answer = await chat(extractionMessages(text, language, known), { temperature: 0.1 });
    if (!root.isConnected) return;
    const found = parseExtracted(answer);
    if (!found.length) {
      throw new Error(
        bi(
          `The model returned no usable terms. Response begins: ${answer.slice(0, 120)}`,
          `模型未返回可用的术语。返回内容开头：${answer.slice(0, 120)}`,
        ),
      );
    }
    for (const entry of found) {
      const existing = findTerm(entry.source);
      const pick = el(doc, "input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
      pick.checked = !existing;
      pick.addEventListener("change", count);
      const targetInput = el(doc, "input", {
        class: "prism-search",
        attrs: { type: "text", spellcheck: "false" },
      }) as HTMLInputElement;
      targetInput.value = entry.target;
      list.append(
        el(
          doc,
          "div",
          { class: "prism-term-row" },
          pick,
          el(
            doc,
            "div",
            { class: "prism-term-main" },
            el(doc, "div", { class: "prism-term-source", text: entry.source }),
            entry.note || existing
              ? el(doc, "div", {
                  class: "prism-term-note",
                  text: [
                    entry.note || "",
                    existing ? bi(`In the glossary as "${existing.target}"`, `术语库中已有：${existing.target}`) : "",
                  ]
                    .filter(Boolean)
                    .join(" · "),
                })
              : null,
          ),
          targetInput,
        ),
      );
      candidates.push({ ...entry, pick, targetInput });
    }
    statusLine.textContent = bi(`${found.length} found`, `共 ${found.length} 条`);
    count();
  } catch (e: any) {
    statusLine.textContent = bi("Failed", "失败");
    list.append(el(doc, "div", { class: "prism-term-error", text: String(e?.message || e) }));
    return;
  }

  add.addEventListener("click", () => {
    const picked = candidates.filter((c) => c.pick.checked);
    const result = importTerms(
      picked.map((c) => ({ source: c.source, target: c.targetInput.value, note: c.note })),
    );
    for (const candidate of picked) candidate.pick.checked = false;
    count();
    add.textContent = bi(
      `Added ${result.added}, updated ${result.updated}`,
      `已加入 ${result.added} 条，更新 ${result.updated} 条`,
    );
    const stale = hasOverlay(reader) ? glossaryStale(reader) : 0;
    if (stale) {
      refreshButton.hidden = false;
      refreshButton.textContent = bi(`Update ${stale} paragraph(s)`, `更新 ${stale} 段译文`);
      refreshButton.onclick = () => {
        refreshButton.hidden = true;
        void updateForGlossary(reader).catch((e) => Zotero.debug(`[Prism] glossary update failed: ${e}`));
      };
    }
  });
}

/* ----------------------------------------------------- import and export */

const FILE_FILTERS: [string, string][] = [
  ["CSV / TSV / JSON", "*.csv; *.tsv; *.txt; *.json"],
];

/** Pick a glossary file and merge it in; resolves to a summary, or "" if cancelled. */
export async function importGlossaryFile(win: Window): Promise<string> {
  await loadGlossary();
  const path = await new ztoolkit.FilePicker(
    bi("Import glossary", "导入术语表"),
    "open",
    FILE_FILTERS,
    undefined,
    win,
  ).open();
  if (!path) return "";
  const text = await IOUtils.readUTF8(path);
  const entries = parseTermFile(text, path);
  if (!entries.length) {
    return bi("No entries found in the file.", "文件中没有找到术语。");
  }
  const result = importTerms(entries);
  return bi(
    `Imported: ${result.added} added, ${result.updated} updated, ${result.unchanged} unchanged, ${result.skipped} skipped.`,
    `导入完成：新增 ${result.added} 条，更新 ${result.updated} 条，未变 ${result.unchanged} 条，跳过 ${result.skipped} 条。`,
  );
}

/** Save the glossary as CSV, or JSON when the name ends in .json. */
export async function exportGlossaryFile(win: Window): Promise<string> {
  const terms = await loadGlossary();
  if (!terms.length) return bi("The glossary is empty.", "术语库为空。");
  let path = await new ztoolkit.FilePicker(
    bi("Export glossary", "导出术语表"),
    "save",
    [
      ["CSV", "*.csv"],
      ["JSON", "*.json"],
    ],
    "prism-glossary.csv",
    win,
  ).open();
  if (!path) return "";
  if (!/\.(csv|json)$/i.test(path)) path += ".csv";
  await IOUtils.writeUTF8(path, serializeTerms(terms, /\.json$/i.test(path) ? "json" : "csv"));
  return bi(`Exported ${terms.length} entries to ${path}`, `已导出 ${terms.length} 条至 ${path}`);
}
