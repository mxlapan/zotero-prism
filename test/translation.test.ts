/**
 * GitHub #5: request parameters a model refuses.
 */
import { classifyHTTP, HTTPError } from "../src/utils/http";
import { chat, lowReasoning, refusedField, testConnection } from "../src/modules/lens/provider";
import { translateBatch } from "../src/modules/refract/engines";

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
