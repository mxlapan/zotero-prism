/**
 * GitHub #5: request parameters a model refuses, and what an AI translation is
 * made of when something goes wrong.
 */
import { classifyHTTP, HTTPError } from "../src/utils/http";
import { chat, lowReasoning, refusedField, testConnection } from "../src/modules/lens/provider";
import { cacheKey, ENGINES, isFree, translateBatch } from "../src/modules/refract/engines";
import { carryEdits, type Block } from "../src/modules/refract/saved";
import { missingCount, translateMissing } from "../src/modules/refract/fulltext";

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

const block = (original: string, translated: string, extra: Partial<Block> = {}): Block => ({
  box: [0, 0, 1, 1], lines: [], original, translated, fontSize: 10, kind: "body", ...extra,
});
/* ---- hand edits survive a failed paragraph ---- */
{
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
