/**
 * GitHub #5: request parameters a model refuses, what an AI translation is
 * made of when something goes wrong, paragraphs cut by a column break in any
 * script, and term notes.
 */
import { classifyHTTP, HTTPError } from "../src/utils/http";
import { chat, lowReasoning, refusedField, testConnection } from "../src/modules/lens/provider";
import { cacheKey, ENGINES, isFree, translateBatch } from "../src/modules/refract/engines";
import {
  assembleUnits,
  flowsInto,
  joinContinuation,
  runsFromTextContent,
  toLines,
  toParagraphs,
  type Paragraph,
  type Placed,
} from "../src/modules/refract/layout";
import { noteMessages, planNotes, withNotes } from "../src/modules/refract/notes";
import { runsOf } from "../src/modules/refract/marks";
import { carryEdits, type Block } from "../src/modules/refract/saved";
import { parseExtracted } from "../src/modules/refract/glossary";
import { missingCount, notesState, translateMissing } from "../src/modules/refract/fulltext";

const fails: string[] = [];
const ok = (n: string, c: boolean, extra = "") => {
  if (!c) fails.push(n);
  console.log(`${c ? "PASS" : "FAIL"}  ${n} ${extra}`);
};
const g = globalThis as any;

/* ---- which 400 is about a parameter ---- */
const refusal = (message: string) => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } });
for (const message of [
  "`temperature` may only be set to 1 for this model.",
  "`temperature` is deprecated for this model.",
  "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
]) {
  ok("a refused parameter is not a wrong model name", classifyHTTP(400, refusal(message)) === "parameter", message);
}
ok("a wrong model name still is", classifyHTTP(400, refusal("Model Not Exist")) === "model");
ok("a full context still is", classifyHTTP(400, refusal("This model's maximum context length is 8192 tokens. Reduce the length of the messages or max_tokens.")) === "context");

const bad = (body: string, status = 400) => new HTTPError(status, body);
ok("temperature named", refusedField(bad(refusal("temperature: Extra inputs are not permitted")), ["temperature", "max_tokens"]) === "temperature");
ok("a max_tokens value out of range is left to the user", refusedField(bad(refusal("max_tokens must be at most 8192")), ["temperature", "max_tokens"]) === null);
ok("an unexplained refusal is tried without the thinking switch", refusedField(bad("bad request"), ["temperature", "reasoning"]) === "reasoning");
ok("a bad key is not", refusedField(bad(refusal("invalid api key"), 401), ["temperature", "reasoning"]) === null);

/* ---- the thinking switch per model ---- */
const reasoning = (provider: string, base: string, model: string) => JSON.stringify(lowReasoning(provider, base, model));
ok("DeepSeek: thinking off", reasoning("openai", "https://api.deepseek.com", "deepseek-v4-pro") === '{"thinking":{"type":"disabled"}}');
ok("SiliconFlow: its own switch", reasoning("openai", "https://api.siliconflow.cn/v1", "deepseek-ai/DeepSeek-V3.2") === '{"enable_thinking":false}');
ok("Claude 5: a lower effort", reasoning("anthropic", "https://api.anthropic.com", "claude-opus-5-6") === '{"output_config":{"effort":"low"}}');
ok("Claude 4 and 3: nothing", lowReasoning("anthropic", "", "claude-opus-4-5-20251101") === null && lowReasoning("anthropic", "", "claude-3-5-sonnet-20241022") === null);
ok("unknown model: nothing", lowReasoning("openai", "https://relay.example", "some-model") === null);

/* ---- joining across a column break ---- */
const para = (text: string, lines: Array<[number, number, number]>, extra: Partial<Paragraph> = {}): Paragraph => ({
  text,
  box: [Math.min(...lines.map((l) => l[0])), lines[lines.length - 1][2], Math.max(...lines.map((l) => l[0] + l[1])), lines[0][2] + 10],
  fontSize: 10,
  kind: "body",
  lines: lines.map(([x, width, y]) => ({ text: "", x, y, width, height: 10, runs: [], column: x > 300 ? 1 : 0 })),
  ...extra,
});
const at = (page: number, paragraph: Paragraph): Placed => ({ page, paragraph });
/** left column full to its edge at the bottom of the page */
const left = (text: string, last = 240, extra: Partial<Paragraph> = {}) =>
  para(text, [[60, 230, 200], [50, 240, 186], [50, 240, 172], [50, last, 158]], extra);
/** top of the right column; `indent` moves its first line in */
const right = (text: string, indent = 0, extra: Partial<Paragraph> = {}) =>
  para(text, [[310 + indent, 240 - indent, 700], [310, 240, 686], [310, 240, 672], [310, 90, 658]], extra);
const joined = (...list: Placed[]) => assembleUnits(list).map((unit) => unit.parts.join("+")).join(" ");

const jaA = "本研究では、森林生態系における炭素循環の動態を明らかにするため、長期観測データを用いて土壌呼吸と気温との関係を解析し、その結果に基";
const jaB = "づいて将来の気候変動が炭素収支に与える影響を評価した。";
ok("Japanese joins", joined(at(0, left(jaA)), at(0, right(jaB))) === "0+1");
ok("without a space", assembleUnits([at(0, left(jaA)), at(0, right(jaB))])[0].text === jaA + jaB);
ok("Korean joins, with a space", assembleUnits([at(0, left("토양 호흡과 기온의 관계를")), at(1, para("분석하였다.", [[50, 80, 700]], { kind: "short" }))])[0].text === "토양 호흡과 기온의 관계를 분석하였다.");
ok("English before a name joins", joined(at(0, left("The method we compare against was first proposed by")), at(0, right("Smith et al. and later extended."))) === "0+1");
ok("a finished sentence does not", joined(at(0, left("これを解析した。")), at(0, right(jaB))) === "0 1");
ok("nor one ending in a citation", joined(at(0, left("Soils respond to warming.[12, 14]")), at(0, right("Forests store carbon."))) === "0 1");
ok("an indented start is a new paragraph", joined(at(0, left(jaA)), at(0, right(jaB, 10))) === "0 1");
ok("a last line that stops short ends the paragraph", joined(at(0, left("表の見出しなどの短い行", 120)), at(0, right(jaB))) === "0 1");
ok("a numbered item starts afresh", joined(at(0, left(jaA)), at(0, right("• 気温の影響を評価した。"))) === "0 1");
ok("another size of type is another text", joined(at(0, left(jaA)), at(0, right(jaB, 0, { fontSize: 8 }))) === "0 1");
ok("a caption in between is passed over", joined(at(0, left(jaA)), at(1, right("図 1 調査地の位置", 0, { kind: "caption" })), at(1, right(jaB))) === "0+2 1");
{
  const caption = at(1, right("図 1 調査地の位置と", 0, { kind: "caption", fontSize: 9 }));
  const tail = at(1, right("観測期間を示す地図である", 0, { fontSize: 9 }));
  ok("so is its second line, which joins nothing", joined(at(0, left(jaA)), caption, tail, at(1, right(jaB))) === "0+3 1 2", joined(at(0, left(jaA)), caption, tail, at(1, right(jaB))));
  const row = right("Vinyals (2014) WSJ only 88.3");
  row.lines[0].cells = 3;
  ok("a table row does not continue a sentence", joined(at(0, left("We used a beam of three. During inference, we")), at(1, row)) === "0 1");
  ok("nor does a numbered heading", joined(at(0, left(jaA)), at(0, right("2.2.3 コンパラブル性の利用"))) === "0 1" && joined(at(0, left(jaA)), at(0, right("3 実験の設定"))) === "0 1");
  ok("nor does a label in a figure", joined(at(0, left("We train a left-to-right language model")), at(0, right("BERT BERT", 0, { kind: "short" }))) === "0 1");
  ok("a number that goes on from the line before does", joined(at(0, left("実験で用いたコーパスの統計と効果確認の結果を表")), at(0, right("2 に示す。"))) === "0+1");
}
ok("a heading in between is not", joined(at(0, left(jaA)), at(1, right("結果", 0, { kind: "heading" })), at(1, right(jaB))) === "0 1 2");
{
  const upper = left(jaA);
  const lower = para(jaB, [[50, 240, 130], [50, 240, 116]]);
  ok("paragraphs of one column stay apart", !flowsInto(at(0, upper), at(0, lower), [at(0, upper), at(0, lower)]));
  const full = para(jaA, [[50, 240, 700], [50, 240, 60]]);
  const beside = para(jaB, [[310, 240, 700], [310, 240, 60]]);
  ok("two columns of the same height join", flowsInto(at(0, full), at(0, beside), [at(0, full), at(0, beside)]));
}
ok("lower case still joins as before", joined(at(0, left("The results of the scheduling algorithm are compared with", 100)), at(0, right("those of the manual schedule.", 10))) === "0+1");

const items = ["本研究では、森林生態系における炭素循環の動", "態を明らかにするため、長期観測データを用い", "て土壌呼吸と気温との関係を解析した結果を示"].map(
  (str, i) => ({ str, transform: [10, 0, 0, 10, 60, 600 - i * 14], width: 210, height: 10 }),
);
const lines = toParagraphs(toLines(runsFromTextContent({ items }), 612), 612);
ok("no spaces at Japanese line ends", lines.length === 1 && !/\s/.test(lines[0].text), JSON.stringify(lines.map((p) => p.text)));
ok("a space between scripts stays", joinContinuation("解析には", "CNN を用いた") === "解析には CNN を用いた");

/* ---- term notes ---- */
const block = (original: string, translated: string, extra: Partial<Block> = {}): Block => ({
  box: [0, 0, 1, 1], lines: [], original, translated, fontSize: 10, kind: "body", ...extra,
});
{
  const heading = block("Priming effect", "激发效应", { kind: "heading" });
  const first = block("Priming effects are strong. Necromass persists in soil.", "激发效应（PE）很强。残体在土壤中持续存在。");
  const second = block("The priming effect and microbial necromass matter.", "激发效应与微生物残体碳都很重要。");
  const plan = planNotes([heading, first, second], [
    { source: "priming effect", target: "激发效应", note: "新碳输入促进旧碳分解" },
    { source: "necromass", target: "坏死物质", note: "死亡生物体的残留" },
    { source: "isotope", target: "同位素", note: "文中没有" },
  ]);
  ok("a note goes to the first paragraph of running text", !plan.inline.has(heading) && plan.inline.get(first)?.length === 1 && !plan.inline.has(second));
  const shown = withNotes(first.translated, plan.inline.get(first));
  ok("after the term and its bracket", shown.text.startsWith("激发效应（PE）〔新碳输入促进旧碳分解〕很强。"), shown.text);
  ok("a rendering not in the text is left to the hover tip", plan.hover.get(first)?.[0].source === "necromass");
  ok("the translation itself is untouched", first.translated === "激发效应（PE）很强。残体在土壤中持续存在。");

  const nested = block("The soil carbon pool is large; soil carbon turns over.", "土壤碳库很大，土壤碳会周转。");
  const inside = planNotes([nested], [
    { source: "soil carbon", target: "土壤碳", note: "甲" },
    { source: "soil carbon pool", target: "土壤碳库", note: "乙" },
  ]);
  ok("a note does not split a longer term", withNotes(nested.translated, inside.inline.get(nested)).text === "土壤碳库〔乙〕很大，土壤碳〔甲〕会周转。", withNotes(nested.translated, inside.inline.get(nested)).text);

  const many = Array.from({ length: 6 }, (_, i) => ({ source: `term${"abcdef"[i]}`, target: `词${"甲乙丙丁戊己"[i]}`, note: "一个相当长的解释文字用来占满空间" }));
  const crowded = block(many.map((n) => n.source).join(" "), many.map((n) => n.target).join("，"));
  const dense = planNotes([crowded], many);
  ok("a crowded paragraph gets only what fits", dense.inline.get(crowded)?.length === 1 && dense.hover.get(crowded)?.length === 5, `${dense.inline.get(crowded)?.length}/${dense.hover.get(crowded)?.length}`);

  const marked = withNotes("甲乙丙丁", [{ at: 2, text: "〔注〕" }], [
    { start: 0, end: 2, color: "#f00", kind: "highlight" },
    { start: 2, end: 4, color: "#0f0", kind: "underline" },
    { start: 1, end: 3, color: "#00f", kind: "highlight" },
  ]);
  const cover = (i: number) => marked.text.slice(marked.marks[i].start, marked.marks[i].end);
  ok("marks move with the text", cover(0) === "甲乙" && cover(1) === "丙丁" && cover(2) === "乙〔注〕丙", JSON.stringify([cover(0), cover(1), cover(2)]));
  ok("the note is a run of its own", runsOf(marked.text, 0, marked.marks).some((run) => run.text === "〔注〕" && run.marks.some((m) => m.kind === "note")));
  ok("the request pairs text and translation", noteMessages([heading, first], "简体中文")[1].content.includes(`${first.original}\n=> ${first.translated}`));
}
ok("a cut-off list keeps its whole entries", parseExtracted('```json\n[{"source":"a b","target":"甲","note":"x"},{"source":"c","tar').length === 1);

/* ---- hand edits survive a failed paragraph, and the change in how Japanese lines are read ---- */
{
  const fresh = new Map([[0, [block("炭素循環の動態を", "机器")]]]);
  const count = carryEdits(fresh, { version: 1, fingerprint: "", engine: "llm", to: "zh-CN", savedAt: 0, pages: [[0, [block("炭素循環の動 態を", "手改", { machine: "旧" })]]] });
  ok("edits are found again without the spaces", count === 1 && fresh.get(0)![0].translated === "手改");
  const pages = new Map<number, Block[]>();
  const missing = new Map([[2, [block("Edited.", ""), block("Not edited.", "")]]]);
  carryEdits(pages, { version: 1, fingerprint: "", engine: "llm", to: "zh-CN", savedAt: 0, pages: [[2, [block("Edited.", "手改", { machine: "旧" })]]] }, missing);
  ok("an edited paragraph that fails keeps its edit", pages.get(2)?.[0].translated === "手改" && pages.get(2)?.[0].machine === "旧" && missing.get(2)?.length === 1);
}

(g as any).__testsDone = (async () => {
  const zotero = g.Zotero;
  const saved = { HTTP: zotero.HTTP, Prefs: zotero.Prefs, getMainWindow: zotero.getMainWindow, refract: g.addon.data.refract, ztoolkit: g.ztoolkit };
  const prefs: Record<string, unknown> = {
    "lens.apiKey": "k",
    "lens.baseURL": "https://relay.example",
    "lens.model": "model-a",
    "refract.targetLang": "zh-CN",
  };
  const calls: Array<{ host: string; body: any }> = [];
  let reply: (body: any, host: string) => { status?: number; body: string } = () => ({ body: "{}" });
  zotero.getMainWindow = () => null;
  zotero.Prefs = {
    get: (key: string) => prefs[key.replace(/^extensions\.zotero\.prism\./, "")],
    set: (key: string, value: unknown) => {
      prefs[key.replace(/^extensions\.zotero\.prism\./, "")] = value;
    },
  };
  zotero.HTTP = {
    request: async (_method: string, url: string, options: any) => {
      const host = new URL(url).host;
      const sent = options.body ? JSON.parse(options.body) : null;
      calls.push({ host, body: sent });
      const { status = 200, body } = reply(sent, host);
      if (status >= 400) throw { xmlhttp: { status, responseText: body } };
      return { status, responseText: body, response: body };
    },
  };
  g.addon.data.refract = { cache: new Map(), overlays: new Map() };
  const says = (content: string, finish = "stop") => ({ body: JSON.stringify({ choices: [{ finish_reason: finish, message: { content } }] }) });
  /** the blocks of a request, by number */
  const asked = (body: any) => [...String(body.messages[1].content).matchAll(/<<(\d+)>>\n([^\n]+)/g)].map((m) => ({ n: m[1], text: m[2] }));
  const translate = (body: any) => asked(body).map((b) => `<<${b.n}>>\n译${b.text}`).join("\n");
  const fresh = () => {
    calls.length = 0;
    g.addon.data.refract.cache.clear();
  };

  try {
    /* refused parameters */
    reply = (body) => ("temperature" in body ? { status: 400, body: refusal("`temperature` may only be set to 1 for this model.") } : says(translate(body)));
    let out = await translateBatch(["Alpha."], { engine: "llm" });
    ok("a refused temperature is left out and the request sent again", out[0] === "译Alpha." && calls.length === 2 && calls.every((c) => c.host === "relay.example"), JSON.stringify(calls.map((c) => c.host)));
    calls.length = 0;
    await translateBatch(["Beta."], { engine: "llm" });
    ok("and not sent to that model again", calls.length === 1 && !("temperature" in calls[0].body));
    reply = (body) => ("temperature" in body ? { status: 400, body: refusal("temperature") } : says("ready"));
    ok("the connection test passes on such a model", (await testConnection()).ok);

    prefs["lens.model"] = "gpt-5-x";
    fresh();
    reply = (body) =>
      "max_tokens" in body
        ? { status: 400, body: refusal("Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.") }
        : "temperature" in body
          ? { status: 400, body: refusal("Unsupported value: 'temperature' does not support 0.1 with this model.") }
          : says(translate(body));
    out = await translateBatch(["Alpha."], { engine: "llm" });
    ok("two refused parameters in a row", out[0] === "译Alpha." && calls.length === 3 && calls[2].body.max_completion_tokens === 4096 && calls[2].body.reasoning_effort === "low");

    prefs["lens.model"] = "deepseek-x";
    fresh();
    reply = (body) => ("thinking" in body ? { status: 400, body: "bad request" } : says(translate(body)));
    out = await translateBatch(["Alpha."], { engine: "llm" });
    ok("an endpoint that rejects the thinking switch still translates", out[0] === "译Alpha." && calls.length === 2 && "temperature" in calls[1].body);
    calls.length = 0;
    reply = () => says("fine");
    await chat([{ role: "user", content: "hi" }]);
    ok("a chat keeps the user's thinking and temperature", !("thinking" in calls[0].body) && "temperature" in calls[0].body);

    /* no other engine's text among the model's */
    prefs["lens.model"] = "model-b";
    fresh();
    reply = (_body, host) => (host === "relay.example" ? { status: 401, body: refusal("invalid api key") } : { body: JSON.stringify([[["谷歌", "x"]]]) });
    let failure = "";
    await translateBatch(["Alpha."], { engine: "llm" }).catch((e) => (failure = String(e.message)));
    ok("a failing model is reported, not replaced", !!failure && calls.every((c) => c.host === "relay.example"), failure);
    ok("only engines without credentials are free", isFree(ENGINES.find((e) => e.id === "google")!) && !isFree(ENGINES.find((e) => e.id === "llm")!) && !isFree(ENGINES.find((e) => e.id === "deepl")!));

    /* skipped and cut-off blocks */
    fresh();
    let first = true;
    reply = (body) => {
      const blocks = asked(body);
      const kept = first ? blocks.filter((b) => b.text !== "Two.") : blocks;
      first = false;
      return says(kept.map((b) => `<<${b.n}>>\n译${b.text}`).join("\n"));
    };
    out = await translateBatch(["One.", "Two.", "Three."], { engine: "llm" });
    ok("a skipped block is asked for again, alone", out.join("|") === "译One.|译Two.|译Three." && calls.length === 2 && asked(calls[1].body).length === 1, JSON.stringify(out));

    fresh();
    reply = (body) => {
      const blocks = asked(body);
      return blocks.length > 2
        ? says(`<<1>>\n译${blocks[0].text}\n<<2>>\n译到一半`, "length")
        : says(translate(body));
    };
    const four = ["One.", "Two.", "Three.", "Four."];
    out = await translateBatch(four, { engine: "llm" });
    ok("a cut-off answer is completed in smaller requests", out.join("|") === four.map((t) => `译${t}`).join("|"), JSON.stringify(out));
    ok("nothing half-done or about max_tokens is cached", ![...g.addon.data.refract.cache.values()].some((v: string) => /一半|max_tokens/.test(v)) && g.addon.data.refract.cache.size === 4);

    fresh();
    reply = (body) => (asked(body).some((b) => b.text === "Long.") ? says(`<<1>>\n半`, "length") : says(translate(body)));
    let why = "";
    out = await translateBatch(["Long.", "Short."], { engine: "llm", onIncomplete: (_n, reason) => (why = reason) });
    ok("a paragraph too long for the limit fails alone, with the reason", out[0] === "" && out[1] === "译Short." && /max_tokens/.test(why), why);

    fresh();
    reply = () => says("I cannot help with that.");
    failure = "";
    await translateBatch(["One.", "Two."], { engine: "llm" }).catch((e) => (failure = String(e.message)));
    ok("an answer without blocks is retried once, then reported", calls.length === 2 && /I cannot help/.test(failure), failure);

    /* cache per model */
    fresh();
    reply = (body) => says(asked(body).map((b) => `<<${b.n}>>\n${body.model}`).join("\n"));
    prefs["lens.model"] = "model-c";
    const one = await translateBatch(["Same."], { engine: "llm" });
    prefs["lens.model"] = "model-d";
    const two = await translateBatch(["Same."], { engine: "llm" });
    prefs["lens.model"] = "model-c";
    const again = await translateBatch(["Same."], { engine: "llm" });
    ok("each model has its own translations", one[0] === "model-c" && two[0] === "model-d" && again[0] === "model-c" && calls.length === 2, JSON.stringify([one, two, again]));
    ok("other engines keep their keys", cacheKey("google", "zh-CN", "x").startsWith("google:zh-CN:"));

    /* the paragraphs that failed */
    fresh();
    reply = (body) => says(translate(body));
    const line = () => ({ changeLine() { return this; }, startCloseTimer() {}, createLine() { return this; }, show() { return this; } });
    g.ztoolkit = { ProgressWindow: class { constructor() { return line() as any; } } };
    prefs["refract.engine"] = "llm";
    const overlay: any = {
      to: "zh-CN",
      engine: "google",
      pages: new Map([[0, [block("Bottom.", "下", { box: [0, 100, 100, 110] })]]]),
      missing: new Map([
        [0, [block("Top.", "", { box: [0, 700, 100, 710] }), block("Cut in", "", { box: [0, 50, 100, 60], unit: "u7", part: 0 })]],
        [1, [block("half.", "", { box: [0, 700, 100, 710], unit: "u7", part: 1 })]],
      ]),
    };
    g.addon.data.refract.overlays.set("r5", overlay);
    const reader = { _instanceID: "r5" };
    ok("missing: a cut paragraph counts once", missingCount(reader) === 2);
    const done = await translateMissing(reader);
    ok("missing: translated with the engine selected now, which is recorded", done === 2 && missingCount(reader) === 0 && overlay.pages.get(0).filter((b: Block) => b.engine === "llm").length === 2);
    ok("missing: put in their place on the page", overlay.pages.get(0).map((b: Block) => b.original).join("|") === "Top.|Bottom.|Cut in", overlay.pages.get(0).map((b: Block) => b.original).join("|"));
    ok("missing: the cut paragraph went out whole", calls.some((c) => asked(c.body).some((b) => b.text === "Cut in half.")));
    ok("notes: off until switched on", notesState(reader) === "off");
    prefs["refract.termNotes"] = true;
    ok("notes: none until made", notesState(reader) === "none");
  } catch (e) {
    ok("translation scenarios run", false, String((e as any)?.stack || e));
  } finally {
    zotero.HTTP = saved.HTTP;
    zotero.Prefs = saved.Prefs;
    zotero.getMainWindow = saved.getMainWindow;
    g.addon.data.refract = saved.refract;
    g.ztoolkit = saved.ztoolkit;
  }
  console.log(fails.length ? `\n${fails.length} FAILURES` : "\nall green");
  if (fails.length) process.exit(1);
})();
