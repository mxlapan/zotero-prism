/** Wiring for the settings pane. */

import { config, version, author, homepage } from "../../package.json";
import { bi, isZH } from "../utils/locale";
import { clear, el } from "../utils/dom";
import { getPref, setPref, getJSONPref, setJSONPref } from "../utils/prefs";
import {
  listModels,
  listProfiles,
  saveProfile,
  applyProfile,
  deleteProfile,
  testConnection,
} from "./lens/provider";
import { bridgeStatus } from "./lens/bridge";
import { clearIndex, indexItems, indexStats } from "./lens/rag";
import { loadPrompts, savePrompt, deletePrompt, resetPrompts, type PromptDef } from "./lens/prompts";
import {
  ENGINES,
  LANGUAGES,
  engineByID,
  engineKeys,
  glossarySupport,
  missingKeys,
  testEngine,
  textOf,
} from "./refract/engines";
import {
  addTerm,
  findTerm,
  glossaryTerms,
  loadGlossary,
  onGlossaryChange,
  removeTerm,
  termProblem,
  updateTerm,
  type Term,
} from "./refract/glossary";
import { exportGlossaryFile, importGlossaryFile } from "./refract/glossaryUI";
import { errorText } from "../utils/http";
import { knownRankFields } from "./spectrum/ranks";
import { LABEL_NAMES } from "./spectrum/graph";
import { LABEL_MODES } from "../lib/forcegraph";
import { openColorEditor } from "./spectrum/colors";
import { deckStats } from "./beam/review";
import { listWatches, removeWatch, runWatches } from "./beam/watchlist";
import { SHORTCUTS } from "./keys";
import { contextItems } from "../utils/item";

/** `register` resolves with the pane id, which `openPreferences` needs. */
export async function registerPrefsPane() {
  try {
    addon.data.prefsPaneID = await Zotero.PreferencePanes.register({
      pluginID: config.addonID,
      // Without an id Zotero generates a random one on every launch, so the
      // settings window's "reopen the pane you were on" never finds ours again.
      id: "prism-prefpane",
      src: `${rootURI}content/preferences.xhtml`,
      label: "Prism",
      image: `chrome://${config.addonRef}/content/icons/favicon.png`,
    });
  } catch (e) {
    Zotero.debug(`[Prism] preference pane registration failed: ${e}`);
  }
}

/**
 * Unpack the companion browser add-on next to the Zotero data directory so the
 * user can load it unpacked in Chrome or Edge.
 */
export async function materialiseBridgeExtension(): Promise<string> {
  const files = [
    "manifest.json",
    "background.js",
    "content.js",
    "popup.html",
    "popup.js",
  ];
  const dir = PathUtils.join(Zotero.DataDirectory.dir, "prism", "browser-extension");
  try {
    await IOUtils.makeDirectory(dir, { ignoreExisting: true, createAncestors: true });
    for (const name of files) {
      const source = await Zotero.File.getContentsFromURLAsync(
        `chrome://${config.addonRef}/content/browser-extension/${name}`,
      );
      await IOUtils.writeUTF8(PathUtils.join(dir, name), source);
    }
    return dir;
  } catch (e) {
    Zotero.debug(`[Prism] could not unpack the browser add-on: ${e}`);
    return "";
  }
}

const TABS: Array<[string, string]> = [
  ["general", bi("General", "通用")],
  ["ai", bi("AI", "AI")],
  ["translate", bi("Translation", "翻译")],
  ["library", bi("Library", "文库")],
  ["lab", bi("Lab", "实验室")],
];

/** A tab, and optionally a section in it, to show when the settings open. */
let pending: { tab: string; anchor?: string } | null = null;

/** Open the settings at one tab, e.g. from the reader's "Glossary…". */
export function openSettingsAt(tab: string, anchor?: string) {
  pending = { tab, anchor };
  const open = addon.data.prefs?.window;
  try {
    (Zotero.Utilities.Internal as any).openPreferences(addon.data.prefsPaneID);
  } catch (e) {
    Zotero.debug(`[Prism] could not open the settings: ${e}`);
  }
  // A settings window already showing the pane does not load it again.
  try {
    if (open && !open.closed && open.document.getElementById("prism-tabs")) {
      open.setTimeout(() => showPending(open.document), 100);
    }
  } catch {
    /* the window has gone */
  }
}

function showPending(doc: Document) {
  const target = pending;
  if (!target) return;
  pending = null;
  (doc.querySelector(`#prism-tabs [data-tab="${target.tab}"]`) as HTMLElement | null)?.click();
  if (target.anchor) doc.getElementById(target.anchor)?.scrollIntoView({ block: "start" });
}

export function onPrefsLoad(win: Window) {
  addon.data.prefs = { window: win };
  const doc = win.document;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
    doc.getElementById(id) as T | null;

  localise($("prism-prefs-root"));

  /* ---- tab strip ---- */
  const strip = $("prism-tabs");
  const sections = Array.from(
    doc.querySelectorAll("[data-prism-tab]"),
  ) as HTMLElement[];
  if (strip) {
    clear(strip);
    for (const [id, label] of TABS) {
      strip.append(
        el(doc, "div", {
          class: "prism-tag",
          text: label,
          attrs: { "data-tab": id },
          on: {
            click: () => {
              for (const section of sections) {
                section.hidden = section.dataset.prismTab !== id;
              }
              for (const chip of Array.from(strip.children) as HTMLElement[]) {
                const active = chip.getAttribute("data-tab") === id;
                chip.style.background = active ? "var(--prism-accent)" : "";
                chip.style.color = active ? "#fff" : "";
              }
            },
          },
        }),
      );
    }
    (strip.firstElementChild as HTMLElement)?.click();
  }

  const about = $("prism-about");
  if (about) {
    clear(about);
    about.append(
      el(doc, "div", {
        text: bi(
          "Library visuals, an AI copilot and full-text translation.",
          "为 Zotero 提供文库可视化、AI 问答、全文翻译与阅读管理。",
        ),
      }),
      el(
        doc,
        "div",
        { style: "margin-top:4px" },
        bi("Version ", "版本 ") + version + bi(" · by ", " · 作者 ") + author + " · ",
        el(doc, "a", {
          text: homepage.replace(/^https:\/\//, ""),
          attrs: { href: homepage },
          style: "cursor:pointer;text-decoration:underline",
          on: {
            click: (event: Event) => {
              event.preventDefault();
              Zotero.launchURL(homepage);
            },
          },
        }),
      ),
      el(doc, "div", {
        style: "margin-top:4px;font-weight:600",
        text: bi(
          "Free and open source, published and used free of charge. Not for sale.",
          "本插件免费开源，发布和使用均不收取任何费用，严禁出售。",
        ),
      }),
    );
  }

  const shortcuts = $("prism-shortcuts");
  if (shortcuts) {
    clear(shortcuts);
    for (const [keys, en, zh] of SHORTCUTS) {
      shortcuts.append(
        el(doc, "dt", { text: keys }),
        el(doc, "dd", { text: bi(en, zh) }),
      );
    }
  }

  wireAI(win, doc, $);
  wireTranslate(win, doc, $);
  void wireGlossary(win, doc, $);
  wireLibrary(win, doc, $);
  wireLab(win, doc, $);
  showPending(doc);
}

/**
 * preferences.xhtml is written in English and carries its Chinese beside each
 * string: `data-zh` for text, `data-zh-label` / `data-zh-placeholder` for those
 * attributes, and `data-lang` on paragraphs that contain markup.
 */
function localise(root: HTMLElement | null) {
  if (!root) return;
  const zh = isZH();
  const all = (selector: string) => Array.from(root.querySelectorAll(selector)) as HTMLElement[];
  for (const node of all("[data-lang]")) {
    node.hidden = node.getAttribute("data-lang") !== (zh ? "zh" : "en");
  }
  if (!zh) return;
  for (const node of all("[data-zh]")) {
    node.textContent = node.getAttribute("data-zh");
  }
  for (const attr of ["label", "placeholder"]) {
    for (const node of all(`[data-zh-${attr}]`)) {
      node.setAttribute(attr, node.getAttribute(`data-zh-${attr}`)!);
    }
  }
}

type Getter = <T extends HTMLElement = HTMLElement>(id: string) => T | null;

function wireAI(win: Window, doc: Document, $: Getter) {
  const result = $("prism-test-result");

  $("prism-test")?.addEventListener("click", async () => {
    if (result) result.textContent = bi("testing…", "正在测试…");
    const outcome = await testConnection();
    if (result) {
      result.textContent = outcome.ok
        ? `✓ ${outcome.message} (${outcome.ms} ms)`
        : `✗ ${outcome.message}`;
      result.style.color = outcome.ok ? "#5fb236" : "#d64d4d";
    }
  });

  $("prism-model-list")?.addEventListener("click", async () => {
    if (result) result.textContent = bi("fetching models…", "正在获取模型列表…");
    const models = await listModels();
    if (!models.length) {
      if (result) result.textContent = bi("No models returned.", "接口未返回任何模型。");
      return;
    }
    const index = { value: 0 };
    const ok = Services.prompt.select(
      win as any,
      config.addonName,
      bi("Choose a model:", "选择模型："),
      models,
      index,
    );
    if (ok) {
      setPref("lens.model", models[index.value]);
      const input = $<HTMLInputElement>("prism-model-input");
      if (input) input.value = models[index.value];
      if (result) result.textContent = models[index.value];
    }
  });

  const profiles = $<any>("prism-profiles");
  const refreshProfiles = () => {
    if (!profiles) return;
    const popup = profiles.querySelector("menupopup");
    if (!popup) return;
    clear(popup as any);
    for (const profile of listProfiles()) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", `${profile.name} · ${profile.model}`);
      item.setAttribute("value", profile.name);
      popup.append(item);
    }
  };
  refreshProfiles();
  profiles?.addEventListener("command", () => {
    const name = profiles.value;
    if (name && applyProfile(name)) {
      if (result) result.textContent = `${bi("applied", "已应用")} ${name}`;
    }
  });
  $("prism-profile-save")?.addEventListener("click", () => {
    const value = { value: getPref<string>("lens.model", "profile") };
    if (
      Services.prompt.prompt(
        win as any,
        config.addonName,
        bi("Profile name:", "配置名称："),
        value,
        "",
        { value: false },
      )
    ) {
      saveProfile(value.value);
      refreshProfiles();
    }
  });
  $("prism-profile-delete")?.addEventListener("click", () => {
    if (profiles?.value) {
      deleteProfile(profiles.value);
      refreshProfiles();
    }
  });

  /* index */
  const stats = $("prism-index-stats");
  const showStats = async () => {
    const info = await indexStats();
    if (stats) {
      stats.textContent = `${info.items} ${bi("items", "个条目")} · ${info.chunks} ${bi(
        "chunks",
        "个片段",
      )} · ${info.vectors} ${bi("with vectors", "个已向量化")}${
        info.model ? ` · ${info.model}` : ""
      }`;
    }
  };
  void showStats();
  $("prism-index-build")?.addEventListener("click", async () => {
    const items = contextItems();
    if (!items.length) {
      if (stats) stats.textContent = bi("Select items first.", "请先选中条目。");
      return;
    }
    await indexItems(items, {
      force: true,
      onProgress: (progress) => {
        if (stats) {
          stats.textContent = `${progress.done}/${progress.total} — ${progress.item}`;
        }
      },
    });
    await showStats();
  });
  $("prism-index-all")?.addEventListener("click", async () => {
    const all = (await Zotero.Items.getAll(
      Zotero.Libraries.userLibraryID,
      true,
    )) as Zotero.Item[];
    const items = all.filter((item) => item.isRegularItem?.());
    await indexItems(items, {
      onProgress: (progress) => {
        if (stats) {
          stats.textContent = `${progress.done}/${progress.total} — ${progress.item}`;
        }
      },
    });
    await showStats();
  });
  $("prism-index-clear")?.addEventListener("click", async () => {
    await clearIndex();
    await showStats();
  });

  /* bridge */
  const badge = $("prism-bridge-status");
  const refreshBridge = () => {
    if (!badge) return;
    const status = bridgeStatus();
    badge.textContent = status.connected
      ? `${bi("connected", "已连接")} · ${status.target}`
      : bi("not connected", "未连接");
    badge.style.color = status.connected ? "#5fb236" : "";
  };
  refreshBridge();
  const bridgeTimer = win.setInterval(refreshBridge, 4000);
  win.addEventListener(
    "unload",
    () => {
      try {
        win.clearInterval(bridgeTimer);
      } catch {
        /* already torn down */
      }
    },
    { once: true },
  );
  $("prism-bridge-reveal")?.addEventListener("click", async () => {
    const path = await materialiseBridgeExtension();
    if (path) {
      try {
        Zotero.File.reveal(path);
      } catch {
        if (badge) badge.textContent = path;
      }
    }
  });

  /* prompts */
  const list = $("prism-prompt-list");
  const renderPrompts = () => {
    if (!list) return;
    clear(list);
    for (const prompt of loadPrompts()) {
      const row = el(doc, "div", {
        class: "prism-anno",
        style: { borderInlineStartColor: prompt.color || "#999", display: "flex", gap: "8px" },
      });
      row.append(
        el(doc, "div", {
          style: { flex: "1", cursor: "pointer" },
          text: `${prompt.name}${prompt.trigger ? `  /${prompt.trigger}` : ""}  · ${prompt.context}`,
          on: { click: () => editPrompt(win, prompt, renderPrompts) },
        }),
      );
      if (!prompt.builtin) {
        row.append(
          el(doc, "span", {
            text: "✕",
            style: { cursor: "pointer", opacity: "0.6" },
            on: {
              click: () => {
                deletePrompt(prompt.id);
                renderPrompts();
              },
            },
          }),
        );
      }
      list.append(row);
    }
  };
  renderPrompts();
  $("prism-prompt-add")?.addEventListener("click", () =>
    editPrompt(
      win,
      {
        id: `user-${Date.now().toString(36)}`,
        name: bi("New prompt", "新提示词"),
        scope: ["panel"],
        context: "fulltext",
        body: "",
        color: "#2ea8e5",
        order: 500,
      },
      renderPrompts,
    ),
  );
  $("prism-prompt-reset")?.addEventListener("click", () => {
    resetPrompts();
    renderPrompts();
  });
}

function editPrompt(win: Window, prompt: PromptDef, done: () => void) {
  const dialog = new ztoolkit.Dialog(7, 2);
  dialog
    .addCell(0, 0, { tag: "label", properties: { innerHTML: bi("Name", "名称") } })
    .addCell(0, 1, {
      tag: "input",
      attributes: { "data-bind": "name", "data-prop": "value", type: "text" },
      styles: { width: "360px" },
    })
    .addCell(1, 0, { tag: "label", properties: { innerHTML: bi("Trigger", "触发词") } })
    .addCell(1, 1, {
      tag: "input",
      attributes: { "data-bind": "trigger", "data-prop": "value", type: "text" },
    })
    .addCell(2, 0, { tag: "label", properties: { innerHTML: bi("Context", "上下文") } })
    .addCell(2, 1, {
      tag: "input",
      attributes: { "data-bind": "context", "data-prop": "value", type: "text" },
    })
    .addCell(3, 0, { tag: "label", properties: { innerHTML: bi("Shown in", "出现位置") } })
    .addCell(3, 1, {
      tag: "input",
      attributes: { "data-bind": "scope", "data-prop": "value", type: "text" },
    })
    // The chip in the panel is painted with `prompt.color`, and every prompt the
    // user made came out the same blue because the editor had no field for it.
    .addCell(4, 0, { tag: "label", properties: { innerHTML: bi("Colour", "颜色") } })
    .addCell(4, 1, {
      tag: "input",
      attributes: { "data-bind": "color", "data-prop": "value", type: "color" },
      styles: { width: "60px", height: "24px", padding: "0" },
    })
    .addCell(5, 0, { tag: "label", properties: { innerHTML: bi("Prompt", "提示词") } })
    .addCell(5, 1, {
      tag: "textarea",
      attributes: { "data-bind": "body", "data-prop": "value", rows: "14" },
      styles: { width: "520px", fontFamily: "monospace" },
    })
    .addCell(6, 1, {
      tag: "div",
      properties: {
        innerHTML: bi(
          "Use ${P.question}, ${await P.fullText()}, ${P.selection}, ${await P.search(...)} …",
          "可使用 ${P.question}、${await P.fullText()}、${P.selection}、${await P.search(...)} 等变量",
        ),
      },
      styles: { opacity: "0.65", fontSize: "11px" },
    })
    .setDialogData({
      name: prompt.name,
      trigger: prompt.trigger || "",
      context: prompt.context,
      scope: prompt.scope.join(","),
      color: prompt.color || "#2ea8e5",
      body: prompt.body,
    })
    .addButton(bi("Save", "保存"), "save")
    .addButton(bi("Cancel", "取消"), "cancel")
    .open(config.addonName, { width: 720, height: 560, resizable: true });

  void dialog.dialogData.unloadLock?.promise.then(() => {
    if (dialog.dialogData._lastButtonId !== "save") return;
    savePrompt({
      ...prompt,
      name: String(dialog.dialogData.name || prompt.name),
      trigger: String(dialog.dialogData.trigger || "") || undefined,
      context: String(dialog.dialogData.context || "none") as PromptDef["context"],
      scope: String(dialog.dialogData.scope || "panel")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as PromptDef["scope"],
      color: String(dialog.dialogData.color || prompt.color || "#2ea8e5"),
      body: String(dialog.dialogData.body || ""),
      builtin: false,
    });
    done();
  });
  void win;
}

/**
 * Fill a `menulist` and restore its bound preference.
 *
 * Zotero binds `preference="…"` when the pane loads, which is before these
 * popups have any items — so the selection is dropped and the control comes up
 * blank unless the value is applied again afterwards.
 */
function fillMenulist(
  doc: Document,
  list: any,
  entries: Array<{ label: string; value: string }>,
  current: string,
) {
  const popup = list?.querySelector("menupopup");
  if (!popup) return;
  clear(popup as any);
  for (const entry of entries) {
    const item = doc.createXULElement("menuitem");
    item.setAttribute("label", entry.label);
    item.setAttribute("value", entry.value);
    popup.append(item);
  }
  const known = entries.some((entry) => entry.value === current);
  list.value = known ? current : entries[0]?.value || "";
}

function wireTranslate(win: Window, doc: Document, $: Getter) {
  const engineList = $<any>("prism-engine");
  fillMenulist(
    doc,
    engineList,
    ENGINES.map((engine) => ({ label: engine.label, value: engine.id })),
    getPref<string>("refract.engine", "google"),
  );
  fillMenulist(
    doc,
    $<any>("prism-lang"),
    LANGUAGES.map((language) => ({ label: language.label, value: language.code })),
    getPref<string>("refract.targetLang", "zh-CN"),
  );
  // The source language had a default and a reader, but nowhere to set it: an
  // engine that guesses wrong on a mixed-language paper could not be corrected.
  fillMenulist(
    doc,
    $<any>("prism-source-lang"),
    [
      { label: bi("Detect", "自动检测"), value: "auto" },
      ...LANGUAGES.map((language) => ({ label: language.label, value: language.code })),
    ],
    getPref<string>("refract.sourceLang", "auto"),
  );
  // How finely the bilingual note pairs the two languages. The request itself
  // is one per paragraph either way — see alignPairs in refract/fulltext.ts.
  fillMenulist(
    doc,
    $<any>("prism-alignment"),
    [
      { label: bi("Paragraph", "逐段"), value: "paragraph" },
      { label: bi("Sentence", "逐句"), value: "sentence" },
    ],
    getPref<string>("refract.alignment", "paragraph"),
  );

  const keysBox = $("prism-engine-keys");
  /* Read afresh on every keystroke. The box used to keep the snapshot it was
     drawn from, so filling in Baidu's APP ID and then its key saved the key
     over a copy without the APP ID — and the APP ID was gone on reopening. */
  const saveKey = (id: string, name: string, value: string) => {
    const all = getJSONPref<Record<string, Record<string, string>>>("refract.engineKeys", {});
    const keys = { ...(all[id] || {}) };
    if (value) keys[name] = value;
    else delete keys[name];
    setJSONPref("refract.engineKeys", { ...all, [id]: keys });
  };
  /* The rows are built the way preferences.xhtml builds its own — an hbox, a
     120px html:label, a native html:input — and inserted beside them rather
     than into a wrapper, so they pick up exactly the pane's styling: the same
     input boxes as the AI tab, and the same built-in 👁 on a password field.
     The first version used the add-on's own panel classes and a bordered card,
     and next to the native rows it looked like a different program. */
  let keyRows: Element[] = [];
  const add = (node: Element) => {
    keysBox?.before(node);
    keyRows.push(node);
    return node;
  };
  const row = (label: string, ...children: Array<Node | string | null>) => {
    const box = doc.createXULElement("hbox");
    box.setAttribute("align", "center");
    box.append(
      el(doc, "label", { text: label, style: "width:120px" }),
      ...children.filter((child): child is Node | string => child !== null),
    );
    return add(box);
  };
  /** A grey note under the input column, inset by the input boxes' margin. */
  const note = (...children: Array<Node | string | null>) =>
    row(
      "",
      el(doc, "div", { class: "prism-stat-label", style: "flex:1;margin-inline-start:4px" }, ...children),
    );

  /* The line under the notes: what is still missing, until the Test button on
     the engine row puts its result there. Rebuilt with the rows; empty hides
     it. Editing a field puts the status back, since an earlier result says
     nothing about the new key. */
  let report: (text: string, color?: string) => void = () => {};
  let showStatus = () => {};

  const renderKeys = () => {
    if (!keysBox) return;
    for (const node of keyRows) node.remove();
    keyRows = [];
    const id = getPref<string>("refract.engine", "google");
    const engine = engineByID(id);
    const fields = engine.fields || [];

    const stored = engineKeys(id);
    for (const field of fields) {
      const input = el(doc, "input", {
        attrs: {
          type: field.secret ? "password" : "text",
          placeholder: textOf(field.placeholder),
          spellcheck: "false",
          autocomplete: "off",
        },
        style: "flex:1",
        on: {
          input: (event: Event) => {
            // Keys are pasted, and a pasted key often brings a space or a
            // newline with it that the server then rejects.
            saveKey(id, field.name, (event.target as HTMLInputElement).value.trim());
            showStatus();
          },
        },
      }) as HTMLInputElement;
      input.value = stored[field.name] || "";
      row(textOf(field.label), input);
      if (field.hint) note(textOf(field.hint));
    }

    if (engine.help) {
      let text = textOf(engine.help.text);
      if (id === "llm") {
        text += ` ${bi("Current model:", "当前模型：")}${getPref<string>("lens.model", "") || "—"}`;
      }
      const url = engine.help.url;
      note(
        text,
        url
          ? el(doc, "a", {
              text: ` ${bi("Where to get it ↗", "获取方式 ↗")}`,
              attrs: { href: url },
              style: "cursor:pointer;white-space:nowrap",
              on: {
                click: (event: Event) => {
                  event.preventDefault();
                  Zotero.launchURL(url);
                },
              },
            })
          : null,
      );
    }

    const result = el(doc, "div", {
      class: "prism-stat-label",
      style: "flex:1;margin-inline-start:4px",
    });
    const resultRow = row("", result);
    report = (text, color = "") => {
      result.textContent = text;
      result.style.color = color;
      if (text) resultRow.removeAttribute("hidden");
      else resultRow.setAttribute("hidden", "true");
    };
    showStatus = () => {
      const missing = missingKeys(id);
      report(
        missing.length
          ? `${bi("Missing: ", "未填写：")}${missing
              .map((field) => textOf(field.label))
              .join(bi(", ", "、"))}`
          : "",
        "#d64d4d",
      );
    };
    showStatus();
  };

  $("prism-engine-test")?.addEventListener("click", async () => {
    const id = getPref<string>("refract.engine", "google");
    report(bi("testing…", "正在测试…"));
    const started = Date.now();
    let text: string;
    let color: string;
    try {
      text = `✓ ${await testEngine(id)} (${Date.now() - started} ms)`;
      color = "#5fb236";
    } catch (e) {
      text = `✗ ${errorText(e)}`;
      color = "#d64d4d";
    }
    // Switched engines while waiting: the answer is about rows that are gone.
    if (getPref<string>("refract.engine", "google") === id) report(text, color);
  });
  renderKeys();
  engineList?.addEventListener("command", () => win.setTimeout(renderKeys, 60));
}

/**
 * The glossary manager: an entry row, then every entry as editable fields,
 * saved as each field is left. Changes made elsewhere — from the reader —
 * redraw the list; its own do not, so that moving between fields keeps focus.
 */
async function wireGlossary(win: Window, doc: Document, $: Getter) {
  const list = $("prism-glossary-list");
  const addBox = $("prism-glossary-add");
  const search = $<HTMLInputElement>("prism-glossary-search");
  const status = $("prism-glossary-status");
  const support = $("prism-glossary-support");
  if (!list || !addBox) return;
  await loadGlossary();

  const say = (text: string, color = "") => {
    if (!status) return;
    status.textContent = text;
    status.style.color = color;
  };
  const problemText = (problem: string) =>
    problem === "duplicate"
      ? bi("Another entry already has this term.", "已有其他条目使用该术语。")
      : problem === "long"
        ? bi("Too long for a term.", "内容过长，不宜作为术语。")
        : bi("Term and rendering cannot be empty.", "术语和译法均不能为空。");

  /** Mutations made here, which need no redraw. */
  let quiet = false;
  const quietly = <T>(run: () => T): T => {
    quiet = true;
    try {
      return run();
    } finally {
      quiet = false;
    }
  };

  const input = (value: string, placeholder: string, flex: string) => {
    const node = el(doc, "input", {
      attrs: { type: "text", placeholder, spellcheck: "false" },
      style: `flex:${flex};min-width:0`,
    }) as HTMLInputElement;
    node.value = value;
    return node;
  };

  /* the entry row */
  const newSource = input("", bi("Term", "术语（原文）"), "2");
  const newTarget = input("", bi("Rendering", "译法"), "2");
  const newNote = input("", bi("Note (optional)", "备注（可选）"), "1.4");
  const addButton = el(doc, "button", { class: "prism-btn prism-btn-primary", text: bi("Add", "添加") });
  addBox.replaceChildren(newSource, newTarget, newNote, addButton);
  const add = () => {
    const entry = { source: newSource.value, target: newTarget.value, note: newNote.value };
    const problem = termProblem(entry);
    if (problem) {
      say(problemText(problem), "#d64d4d");
      return;
    }
    const existing = findTerm(entry.source);
    quietly(() => addTerm(entry));
    say(
      existing
        ? bi(`Updated the rendering of "${existing.source}".`, `已更新「${existing.source}」的译法。`)
        : bi(`Added "${entry.source.trim()}".`, `已添加「${entry.source.trim()}」。`),
      "#5fb236",
    );
    newSource.value = newTarget.value = newNote.value = "";
    render();
    newSource.focus();
  };
  addButton.addEventListener("click", add);
  for (const field of [newSource, newTarget, newNote]) {
    field.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        add();
      }
    });
  }

  /* the list */
  const LIMIT = 300;
  const count = el(doc, "div", { class: "prism-stat-label" });
  list.before(count);

  const row = (term: Term) => {
    const source = input(term.source, bi("Term", "术语"), "2");
    const target = input(term.target, bi("Rendering", "译法"), "2");
    const note = input(term.note || "", bi("Note", "备注"), "1.4");
    const save = () => {
      const problem = quietly(() =>
        updateTerm(term.id, { source: source.value, target: target.value, note: note.value }),
      );
      if (problem) {
        const stored = glossaryTerms().find((entry) => entry.id === term.id) || term;
        source.value = stored.source;
        target.value = stored.target;
        note.value = stored.note || "";
        say(problemText(problem), "#d64d4d");
      } else {
        say("");
      }
    };
    for (const field of [source, target, note]) field.addEventListener("change", save);
    const remove = el(doc, "span", {
      class: "prism-glossary-remove",
      text: "✕",
      title: bi("Delete", "删除"),
      on: {
        click: () => {
          quietly(() => removeTerm(term.id));
          say(bi(`Deleted "${term.source}".`, `已删除「${term.source}」。`));
          render();
        },
      },
    });
    return el(doc, "div", { class: "prism-glossary-row" }, source, target, note, remove);
  };

  const render = () => {
    clear(list);
    const all = glossaryTerms();
    const query = (search?.value || "").trim().toLowerCase();
    const shown = query
      ? all.filter((term) =>
          [term.source, term.target, term.note || ""].some((value) => value.toLowerCase().includes(query)),
        )
      : all;
    for (const term of shown.slice(0, LIMIT)) list.append(row(term));
    if (!all.length) {
      list.append(
        el(doc, "div", {
          class: "prism-stat-label",
          text: bi("No entries yet.", "暂无术语。"),
        }),
      );
    }
    count.textContent = [
      bi(`${all.length} entries`, `共 ${all.length} 条`),
      query ? bi(`${shown.length} match`, `匹配 ${shown.length} 条`) : "",
      shown.length > LIMIT ? bi(`showing the first ${LIMIT}; search to narrow`, `仅显示前 ${LIMIT} 条，可搜索缩小范围`) : "",
    ]
      .filter(Boolean)
      .join(bi(" · ", "，"));
  };
  search?.addEventListener("input", render);
  render();

  const unsubscribe = onGlossaryChange(() => {
    if (!quiet) render();
  });
  win.addEventListener("unload", () => unsubscribe(), { once: true });

  $("prism-glossary-import")?.addEventListener("click", async () => {
    try {
      const message = await importGlossaryFile(win);
      if (message) say(message, "#5fb236");
    } catch (e) {
      say(`${bi("Import failed: ", "导入失败：")}${errorText(e)}`, "#d64d4d");
    }
  });
  $("prism-glossary-export")?.addEventListener("click", async () => {
    try {
      const message = await exportGlossaryFile(win);
      if (message) say(message, "#5fb236");
    } catch (e) {
      say(`${bi("Export failed: ", "导出失败：")}${errorText(e)}`, "#d64d4d");
    }
  });

  /* how the selected engine applies the glossary */
  const describe = () => {
    if (!support) return;
    const id = getPref<string>("refract.engine", "google");
    const name = engineByID(id).label;
    let text: string;
    if (!getPref<boolean>("refract.glossary", true)) {
      text = bi("The glossary is switched off.", "术语库已停用。");
    } else if (glossarySupport(id) === "prompt") {
      text = bi(
        `${name}: the terms found in each paragraph are sent with it, and the model applies them in context.`,
        `当前引擎「${name}」：段落中出现的术语及译法随请求发送，由模型结合上下文使用。`,
      );
    } else if (id === "deepl") {
      text = bi(
        "DeepL: the glossary is kept as a glossary on your DeepL account and used with each request. With the source language on Detect, it applies to English text only; otherwise it is handled as for an engine without glossary support.",
        "当前引擎「DeepL」：术语库同步为 DeepL 账户中的术语表，随请求使用。源语言为「自动检测」时仅对英文原文生效，其余情况按不支持术语的引擎处理。",
      );
    } else if (glossarySupport(id) === "native") {
      text = bi(
        `${name}: the renderings are sent as dynamic-dictionary markup around each term.`,
        `当前引擎「${name}」：以动态词典标记随请求发送指定译法。`,
      );
    } else if (getPref<boolean>("refract.glossaryReplace", true)) {
      text = bi(
        `${name} takes no glossary: terms are replaced with their renderings in the text before it is sent.`,
        `当前引擎「${name}」不支持术语约束：发送前将原文中的术语替换为指定译法。`,
      );
    } else {
      text = bi(
        `${name} takes no glossary, so the glossary does not apply to it.`,
        `当前引擎「${name}」不支持术语约束，术语库对其不生效。`,
      );
    }
    support.textContent = text;
  };
  describe();
  const later = () => win.setTimeout(describe, 60);
  $("prism-engine")?.addEventListener("command", later);
  for (const key of ["refract.glossary", "refract.glossaryReplace"]) {
    doc.querySelector(`[preference="${key}"]`)?.addEventListener("command", later);
  }
}

function wireLibrary(win: Window, doc: Document, $: Getter) {
  // Which service is asked first. The others still answer if it fails — see
  // fetchCited — but a user who has an S2 key, or who wants Crossref's numbers
  // rather than OpenAlex's, had no way to say so.
  fillMenulist(
    doc,
    $<any>("prism-cited-source"),
    [
      { label: "Semantic Scholar", value: "semanticscholar" },
      { label: "OpenAlex", value: "openalex" },
      { label: "Crossref", value: "crossref" },
    ],
    getPref<string>("spectrum.citedSource", "semanticscholar"),
  );
  fillMenulist(
    doc,
    $<any>("prism-graph-label"),
    LABEL_MODES.map((mode) => ({ label: bi(...LABEL_NAMES[mode]), value: mode })),
    getPref<string>("spectrum.graphLabel", "citation"),
  );
  $("prism-colors")?.addEventListener("click", () => void openColorEditor(win));
  $("prism-known-fields")?.addEventListener("click", () => {
    const out = $("prism-fields-out");
    if (out) out.textContent = knownRankFields().join(", ");
  });
  void doc;
}

function wireLab(win: Window, doc: Document, $: Getter) {
  void deckStats().then((stats) => {
    const node = $("prism-deck-stats");
    if (node) {
      node.textContent = `${stats.total} ${bi("cards", "张卡片")} · ${stats.due} ${bi(
        "due",
        "张待复习",
      )} · ${stats.mature} ${bi("mature", "张已掌握")}`;
    }
  });

  const list = $("prism-watch-list");
  const render = () => {
    if (!list) return;
    clear(list);
    const watches = listWatches();
    if (!watches.length) {
      list.append(
        el(doc, "div", {
          class: "prism-chip",
          text: bi("Nothing watched yet.", "暂无追踪项。"),
        }),
      );
      return;
    }
    for (const watch of watches) {
      list.append(
        el(
          doc,
          "div",
          { class: "prism-anno", style: { display: "flex", gap: "8px" } },
          el(doc, "div", {
            style: { flex: "1" },
            text: `${watch.kind} · ${watch.label}`,
          }),
          el(doc, "span", {
            text: "✕",
            style: { cursor: "pointer", opacity: "0.6" },
            on: {
              click: () => {
                removeWatch(watch.id);
                render();
              },
            },
          }),
        ),
      );
    }
  };
  render();
  $("prism-watch-run")?.addEventListener("click", () => void runWatches({ reveal: true }));
  void win;
}
