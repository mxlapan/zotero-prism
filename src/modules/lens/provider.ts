/**
 * Model access.
 *
 * Three transports cover essentially every setup users have:
 *  - `openai`    — any OpenAI-compatible /chat/completions endpoint
 *                  (OpenAI, DeepSeek, SiliconFlow, Moonshot, Zhipu, vLLM,
 *                   Ollama, LM Studio, or a relay).
 *  - `anthropic` — the /v1/messages API.
 *  - `bridge`    — no API key at all: the answer is produced by a web chat the
 *                  user already has open, relayed by the Prism browser add-on.
 */

import { getPref, getJSONPref, setJSONPref, setPref } from "../../utils/prefs";
import {
  AbortLike,
  errorText,
  HTTPError,
  parseSSE,
  request,
  streamPost,
} from "../../utils/http";
import { bridgeChat, bridgeAvailable } from "./bridge";
import { bi } from "../../utils/locale";

export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
  /** data: URLs or http(s) URLs for vision-capable models */
  images?: string[];
}

export interface ChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortLike;
  onToken?: (delta: string, whole: string) => void;
  /** force a transport regardless of the configured default */
  transport?: "auto" | "api" | "bridge";
  /**
   * "low" for work that gains nothing from a chain of thought, such as
   * translation: thinking is switched off, or turned down where it cannot be,
   * on the models whose parameter for it is known (see `lowReasoning`).
   */
  reasoning?: "low";
  /**
   * Called when the answer was cut off at the max-tokens limit. The note that
   * otherwise ends such an answer is left out: a caller that parses the answer
   * would take it for content.
   */
  onTruncated?: () => void;
}

export interface ProviderProfile {
  name: string;
  provider: string;
  baseURL: string;
  apiKey: string;
  model: string;
  fullURL?: boolean;
  temperature?: number;
}

export function currentProfile(): ProviderProfile {
  return {
    name: "current",
    provider: getPref<string>("lens.provider", "openai"),
    baseURL: getPref<string>("lens.baseURL", "https://api.openai.com"),
    apiKey: getPref<string>("lens.apiKey", ""),
    model: getPref<string>("lens.model", "gpt-4o-mini"),
    fullURL: getPref<boolean>("lens.fullURL", false),
    temperature: Number(getPref("lens.temperature", 0.5)),
  };
}

export function listProfiles(): ProviderProfile[] {
  return getJSONPref<ProviderProfile[]>("lens.profiles", []);
}

export function saveProfile(name: string) {
  const profiles = listProfiles().filter((p) => p.name !== name);
  profiles.push({ ...currentProfile(), name });
  setJSONPref("lens.profiles", profiles);
}

export function applyProfile(name: string) {
  const profile = listProfiles().find((p) => p.name === name);
  if (!profile) return false;
  setPref("lens.provider", profile.provider);
  setPref("lens.baseURL", profile.baseURL);
  setPref("lens.apiKey", profile.apiKey);
  setPref("lens.model", profile.model);
  setPref("lens.fullURL", !!profile.fullURL);
  if (profile.temperature !== undefined) {
    setPref("lens.temperature", profile.temperature);
  }
  return true;
}

export function deleteProfile(name: string) {
  setJSONPref(
    "lens.profiles",
    listProfiles().filter((p) => p.name !== name),
  );
}

function joinURL(base: string, path: string): string {
  const trimmed = (base || "").replace(/\/+$/, "");
  if (getPref<boolean>("lens.fullURL", false)) return trimmed;
  if (/\/v\d+$/.test(trimmed)) return `${trimmed}${path.replace(/^\/v\d+/, "")}`;
  return `${trimmed}${path}`;
}

export function chatEndpoint(): string {
  const profile = currentProfile();
  if (profile.provider === "anthropic") {
    return joinURL(profile.baseURL || "https://api.anthropic.com", "/v1/messages");
  }
  return joinURL(profile.baseURL, "/v1/chat/completions");
}

function headers(): Record<string, string> {
  const profile = currentProfile();
  if (profile.provider === "anthropic") {
    return {
      "Content-Type": "application/json",
      "x-api-key": profile.apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    };
  }
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${profile.apiKey}`,
  };
}

function toOpenAIMessages(messages: ChatMessage[]) {
  return messages.map((message) => {
    if (!message.images?.length) {
      return { role: message.role, content: message.content };
    }
    return {
      role: message.role,
      content: [
        { type: "text", text: message.content },
        ...message.images.map((url) => ({
          type: "image_url",
          image_url: { url },
        })),
      ],
    };
  });
}

function toAnthropicMessages(messages: ChatMessage[]) {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const rest = messages
    .filter((m) => m.role !== "system")
    .map((message) => {
      if (!message.images?.length) {
        return { role: message.role, content: message.content };
      }
      return {
        role: message.role,
        content: [
          ...message.images.map((url) => {
            const match = /^data:(.+?);base64,(.*)$/.exec(url);
            return match
              ? {
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: match[1],
                    data: match[2],
                  },
                }
              : { type: "image", source: { type: "url", url } };
          }),
          { type: "text", text: message.content },
        ],
      };
    });
  return { system, messages: rest };
}

export function isConfigured(): boolean {
  const profile = currentProfile();
  if (getPref<boolean>("lens.bridgeEnabled", false) && bridgeAvailable()) return true;
  return !!profile.apiKey || /localhost|127\.0\.0\.1/.test(profile.baseURL);
}

/**
 * Every AI feature funnels through `chat`, so this is the one place that knows
 * a key is missing. It used to throw the bare string "PRISM_NO_KEY", which only
 * the chat panel recognised — everywhere else (AI outline, AI annotate, claim
 * matrix, annotation explain, AI translation) that opaque token was what the
 * user saw. The message is readable now; the `code` is what callers match on.
 */
export function maxTokensError(): Error {
  const error = new Error(
    bi(
      "The model reached max_tokens during reasoning and produced no answer. Increase Max tokens in Settings → Prism → AI.",
      "模型在推理阶段已达到 max_tokens 上限，未生成回答。请在「设置 → Prism → AI」中调大最大 tokens。",
    ),
  );
  (error as any).code = "PRISM_MAX_TOKENS";
  return error;
}

/**
 * Why a 200 response held no answer. Some gateways report errors with status
 * 200, and a base URL that points at a website rather than its API answers
 * every path with the site's own HTML page.
 */
function notAnAnswer(body: string, url: string): Error {
  const text = (body || "").trim();
  if (/^</.test(text)) {
    return new Error(
      bi(
        `${url} returned a web page instead of an API response. The base URL may be incorrect, for example a missing /v1, or a website address instead of the API address.`,
        `${url} 返回了网页而非接口响应。接口地址可能有误，例如漏写了 /v1，或误填为官网地址。`,
      ),
    );
  }
  const errorBody = parseSSE(text)[0] ?? text;
  if (/"error"|"code"\s*:\s*[1-9]/.test(errorBody)) {
    const status = Number(/"(?:status|code)"\s*:\s*(\d{3})/.exec(errorBody)?.[1]) || 400;
    return new HTTPError(status, errorBody, undefined, url);
  }
  return new Error(
    bi(
      `The model returned an empty response. Check the model name${getPref<boolean>("lens.stream", true) ? " and whether the endpoint supports streaming" : ""}.`,
      `模型返回了空回答。请检查模型名称${getPref<boolean>("lens.stream", true) ? "，以及接口是否支持流式输出" : ""}。`,
    ),
  );
}

export function noKeyError(): Error {
  const error = new Error(
    bi(
      "No AI model configured yet. Open Settings → Prism → AI and set a base URL, API key and model.",
      "尚未配置 AI 模型。请在「设置 → Prism → AI」中填写接口地址、API 密钥和模型名称。",
    ),
  );
  (error as any).code = "PRISM_NO_KEY";
  return error;
}

/* ------------------------------------------------------ request parameters */

/** A request field a model may refuse, and that can be left out. */
type Optional = "temperature" | "max_tokens" | "reasoning";

/**
 * What each model has refused so far, by endpoint and model name. Newer models
 * (Claude since 4.7, OpenAI's reasoning models) answer any temperature but
 * their default with a 400, and which ones do changes with every release and
 * every relay — so it is learnt from the refusal rather than listed here.
 */
const refused = new Map<string, Set<Optional>>();

/**
 * The fields that keep a model from thinking at length, or null where none is
 * known. The switch has no common name: DeepSeek, Doubao, GLM and Kimi take
 * `thinking`, Qwen and SiliconFlow `enable_thinking`, OpenAI an effort. Claude
 * 5 models refuse to have thinking disabled and take a lower effort instead;
 * earlier ones do not think unless asked to.
 */
export function lowReasoning(
  provider: string,
  baseURL: string,
  model: string,
): Record<string, unknown> | null {
  const name = model.toLowerCase();
  if (provider === "anthropic") {
    const major = Number(/claude-[a-z]+-(\d+)/.exec(name)?.[1] ?? 0);
    return major >= 5 ? { output_config: { effort: "low" } } : null;
  }
  if (/siliconflow|dashscope|aliyuncs/i.test(baseURL) || /qwen/.test(name)) {
    return { enable_thinking: false };
  }
  if (/deepseek|doubao|glm|kimi/.test(name)) return { thinking: { type: "disabled" } };
  if (/(^|\/)(gpt-[5-9]|o[1-9])/.test(name)) return { reasoning_effort: "low" };
  return null;
}

/** The field a 400 is about, among the ones that were sent. */
export function refusedField(error: unknown, sent: Optional[]): Optional | null {
  if (!(error instanceof HTTPError) || ![400, 422].includes(error.status)) return null;
  const body = error.body;
  if (sent.includes("temperature") && /temperature/i.test(body)) return "temperature";
  // Only when the replacement is named: "max_tokens is too large" is about the
  // value, and leaving the limit out would hide that from the user.
  if (sent.includes("max_tokens") && /max_completion_tokens/i.test(body)) return "max_tokens";
  // Prism adds this one unasked, so any refusal it might have caused is tried
  // again without it, whether or not the message names it.
  if (sent.includes("reasoning") && !["auth", "quota", "context"].includes(error.kind)) {
    return "reasoning";
  }
  return null;
}

/**
 * Send a request, leaving out what the model refuses. `run` gets the fields to
 * omit; what turned out to be refused is remembered once a request without it
 * has gone through, so a failure with another cause teaches nothing.
 */
async function withoutRefused<T>(
  key: string,
  optional: Optional[],
  run: (omit: Set<Optional>) => Promise<T>,
): Promise<T> {
  const omit = new Set(refused.get(key));
  for (;;) {
    try {
      const result = await run(omit);
      if (omit.size) refused.set(key, new Set([...(refused.get(key) || []), ...omit]));
      return result;
    } catch (e) {
      const field = refusedField(e, optional.filter((name) => !omit.has(name)));
      if (!field) throw e;
      Zotero.debug(`[Prism] ${key} refused ${field}; sending without it`);
      omit.add(field);
    }
  }
}

/**
 * Run a chat completion. Streams through `onToken` when the transport and the
 * user's preferences allow it, and always resolves with the full answer.
 */
export async function chat(
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<string> {
  const useBridge =
    options.transport === "bridge" ||
    (options.transport !== "api" &&
      getPref<boolean>("lens.bridgeEnabled", false) &&
      bridgeAvailable());
  if (useBridge) {
    const answer = await bridgeChat(messages, options);
    if (!answer.trim() && !options.signal?.aborted) {
      throw new Error(
        bi(
          "No answer was received from the connected web chat. Check whether the chat page responded.",
          "未从网页联动获取到回答。请检查聊天网页是否正常回复。",
        ),
      );
    }
    return answer;
  }

  const profile = currentProfile();
  if (!profile.apiKey && !/localhost|127\.0\.0\.1/.test(profile.baseURL)) {
    throw noKeyError();
  }

  const model = options.model || profile.model;
  const temperature = options.temperature ?? profile.temperature ?? 0.5;
  const maxTokens = options.maxTokens ?? Number(getPref("lens.maxTokens", 4096));
  const stream = getPref<boolean>("lens.stream", true) && !!options.onToken;
  const url = chatEndpoint();
  const reasoning =
    options.reasoning === "low" ? lowReasoning(profile.provider, profile.baseURL, model) : null;
  const optional: Optional[] = ["temperature"];
  if (profile.provider !== "anthropic") optional.push("max_tokens");
  if (reasoning) optional.push("reasoning");
  const key = `${url} ${model}`;

  const bodyWithout = (omit: Set<Optional>) => {
    const common = {
      model,
      ...(omit.has("temperature") ? {} : { temperature }),
      ...(reasoning && !omit.has("reasoning") ? reasoning : {}),
      stream,
    };
    if (profile.provider === "anthropic") {
      const { system, messages: rest } = toAnthropicMessages(messages);
      return JSON.stringify({
        ...common,
        system: system || undefined,
        messages: rest,
        max_tokens: maxTokens,
      });
    }
    return JSON.stringify({
      ...common,
      messages: toOpenAIMessages(messages),
      [omit.has("max_tokens") ? "max_completion_tokens" : "max_tokens"]: maxTokens,
    });
  };

  if (!stream) {
    const { text } = await withoutRefused(key, optional, (omit) =>
      request("POST", url, {
        headers: headers(),
        body: bodyWithout(omit),
        signal: options.signal,
        timeout: 900_000,
      }),
    );
    let answer = extractWhole(text, profile.provider);
    // Streaming already refuses an empty answer; this path used to hand "" to
    // callers that then wrote it into a note.
    if (!answer.trim() && !options.signal?.aborted) {
      throw stopReason(text, profile.provider) ? maxTokensError() : notAnAnswer(text, url);
    }
    if (answer && stopReason(text, profile.provider)) {
      if (options.onTruncated) options.onTruncated();
      else answer += truncationNote();
    }
    options.onToken?.(answer, answer);
    return answer;
  }

  let answer = "";
  let carry = "";
  let truncated = false;
  const onChunk = (delta: string) => {
    carry += delta;
    // keep the trailing partial event in `carry` until it completes
    const boundary = carry.lastIndexOf("\n");
    if (boundary < 0) return;
    const ready = carry.slice(0, boundary);
    carry = carry.slice(boundary + 1);
    for (const payload of parseSSE(ready)) {
      if (payload === "[DONE]") continue;
      if (stopReason(payload, profile.provider)) truncated = true;
      const piece = extractDelta(payload, profile.provider);
      if (piece) {
        answer += piece;
        options.onToken?.(piece, answer);
      }
    }
  };
  const raw = await withoutRefused(key, optional, (omit) => {
    // The body of a refused request arrives as a chunk as well.
    carry = "";
    return streamPost(url, {
      headers: headers(),
      body: bodyWithout(omit),
      signal: options.signal,
      timeout: 900_000,
      onChunk,
    });
  });
  if (carry.trim()) {
    for (const payload of parseSSE(carry)) {
      if (payload === "[DONE]") continue;
      if (stopReason(payload, profile.provider)) truncated = true;
      const piece = extractDelta(payload, profile.provider);
      if (piece) {
        answer += piece;
        options.onToken?.(piece, answer);
      }
    }
  }
  if (!answer.trim()) {
    if (options.signal?.aborted) return answer;
    throw truncated ? maxTokensError() : notAnAnswer(raw, url);
  }
  if (truncated && options.onTruncated) options.onTruncated();
  else if (truncated) {
    answer += truncationNote();
    options.onToken?.("", answer);
  }
  return answer;
}

/** "length" when the model stopped because it ran into max_tokens. */
export function stopReason(payload: string, provider: string): string {
  try {
    const data = JSON.parse(payload);
    if (provider === "anthropic") {
      const reason = data.delta?.stop_reason ?? data.stop_reason;
      return reason === "max_tokens" ? "length" : "";
    }
    return data.choices?.[0]?.finish_reason === "length" ? "length" : "";
  } catch {
    return "";
  }
}

/**
 * Said at the end of an answer that was cut off. Without it the reply simply
 * stopped mid-formula, and nothing told the user why — reasoning models spend
 * much of the budget thinking before they write a word.
 */
function truncationNote(): string {
  return `\n\n> ${bi(
    "The answer was cut off at the max-tokens limit (Settings → Prism → AI → Max tokens). Reasoning models spend part of that limit thinking.",
    "回答已达到 max_tokens 上限，内容不完整。可在「设置 → Prism → AI」中调高「最大 tokens」；推理模型的思考过程也计入该上限。",
  )}`;
}

export function extractDelta(payload: string, provider: string): string {
  try {
    const data = JSON.parse(payload);
    if (provider === "anthropic") {
      if (data.type === "content_block_delta") return data.delta?.text || "";
      if (data.type === "message_delta") return "";
      return "";
    }
    const choice = data.choices?.[0];
    // Reasoning models (DeepSeek, Qwen, relays of o-series…) stream their
    // thinking as `reasoning_content` with `content: null`. That is not the
    // answer — falling back to it pasted the whole chain of thought in front.
    if (choice?.delta && choice.delta.content == null) return "";
    return (
      choice?.delta?.content ??
      choice?.message?.content ??
      choice?.text ??
      ""
    );
  } catch {
    return "";
  }
}

function extractWhole(text: string, provider: string): string {
  try {
    const data = JSON.parse(text);
    if (provider === "anthropic") {
      return (data.content || [])
        .filter((block: any) => block.type === "text")
        .map((block: any) => block.text)
        .join("");
    }
    return (
      data.choices?.[0]?.message?.content ??
      data.choices?.[0]?.text ??
      ""
    );
  } catch {
    return text;
  }
}

/** Ask the endpoint which models it serves. */
export async function listModels(): Promise<string[]> {
  const profile = currentProfile();
  try {
    if (profile.provider === "anthropic") {
      const { text } = await request(
        "GET",
        joinURL(profile.baseURL || "https://api.anthropic.com", "/v1/models"),
        { headers: headers(), timeout: 20000 },
      );
      return (JSON.parse(text).data || []).map((m: any) => m.id);
    }
    const { text } = await request("GET", joinURL(profile.baseURL, "/v1/models"), {
      headers: headers(),
      timeout: 20000,
    });
    return (JSON.parse(text).data || [])
      .map((m: any) => m.id)
      .sort((a: string, b: string) => a.localeCompare(b));
  } catch (e) {
    Zotero.debug(`[Prism] listModels failed: ${errorText(e)}`);
    return [];
  }
}

export async function testConnection(): Promise<{
  ok: boolean;
  message: string;
  ms: number;
}> {
  const started = Date.now();
  try {
    const reply = await chat(
      [{ role: "user", content: "Reply with the single word: ready" }],
      // Room to think first: 16 tokens were gone before a reasoning model had
      // written a word, and a working setup was reported as a failure.
      { maxTokens: 1024, temperature: 0, transport: "api", reasoning: "low" },
    );
    return {
      ok: true,
      message: reply.trim().slice(0, 120) || "(empty reply)",
      ms: Date.now() - started,
    };
  } catch (e) {
    return { ok: false, message: errorText(e), ms: Date.now() - started };
  }
}

/** Embeddings. Returns [] when no embedding endpoint is configured. */
export async function embed(
  texts: string[],
  signal?: AbortLike,
): Promise<number[][]> {
  const url = getPref<string>("lens.embedBaseURL", "");
  const key = getPref<string>("lens.embedApiKey", "") || currentProfile().apiKey;
  const model = getPref<string>("lens.embedModel", "text-embedding-3-small");
  if (!url || !texts.length) return [];
  const endpoint = /embeddings?$/.test(url)
    ? url
    : `${url.replace(/\/+$/, "")}/v1/embeddings`;

  const out: number[][] = [];
  const batchSize = 16;
  for (let i = 0; i < texts.length; i += batchSize) {
    if (signal?.aborted) break;
    const batch = texts.slice(i, i + batchSize);
    const { text } = await request("POST", endpoint, {
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: batch }),
      signal,
      timeout: 120000,
    });
    const data = JSON.parse(text);
    const vectors = (data.data || [])
      .sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0))
      .map((d: any) => d.embedding as number[]);
    if (vectors.length !== batch.length) {
      throw new Error(
        bi("Embedding endpoint returned an unexpected number of vectors", "Embedding 接口返回的向量数量与请求不符"),
      );
    }
    out.push(...vectors);
  }
  return out;
}

export function embeddingsConfigured(): boolean {
  return !!getPref<string>("lens.embedBaseURL", "");
}
