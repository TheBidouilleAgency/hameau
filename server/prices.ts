// Prices of Claude models, to turn the tokens an agent used into an "API-equivalent" amount: what
// those tokens would have cost billed per token on the Claude API. Many developers are on a
// subscription and pay nothing per token: this is a yardstick, not a bill.
//
// THE ONLY PLACE PRICES LIVE. Copied by hand, never from memory, from Anthropic's official page:
//   https://platform.claude.com/docs/en/about-claude/pricing  (section "Model pricing")
// Read on 2026-12-05. Model ids from https://platform.claude.com/docs/en/about-claude/models/overview
// Fast mode (section "Fast mode pricing", and https://platform.claude.com/docs/en/build-with-claude/fast-mode):
// `usage.speed` is "fast"; input and output have their own price, prompt-caching multipliers apply on top.
// When the page changes, update the table AND the date below, in one commit.
//
// A model missing from the table has no price: its tokens are counted, its amount stays unknown.
// Never guess one from a "similar" model.

export const PRICES_DATE = "2026-12-05";
export const PRICES_SOURCE = "https://platform.claude.com/docs/en/about-claude/pricing";

/** USD per million tokens. $1 / MTok is exactly 1 micro-dollar per token. */
export interface Price {
  input: number;
  /** 5-minute cache write. */
  cacheWrite5m: number;
  /** 1-hour cache write. */
  cacheWrite1h: number;
  /** Cache hit and refresh. */
  cacheRead: number;
  output: number;
}

type Entry = Price & {
  /** "inference_geo: us" multiplies every price by 1.1 on Claude 4.6 and later models. */
  geoUs?: boolean;
  /** Claude Haiku 5.5: a request whose prompt (input + cache reads + cache writes) is over this pays `over`. */
  tier?: { above: number; over: Price };
  /** Fast mode, when the model has it. Other models have no fast price: their fast responses stay unpriced. */
  fast?: Price;
};

/** Fast-mode prices: input and output from the page; cache writes 1.25x / 2x and cache reads at the model's multiplier, on the fast input. */
const fastOf = (input: number, output: number, readMultiplier: number): Price => ({ input, cacheWrite5m: input * 1.25, cacheWrite1h: input * 2, cacheRead: input * readMultiplier, output });

const p = (input: number, cacheWrite5m: number, cacheWrite1h: number, cacheRead: number, output: number): Price => ({ input, cacheWrite5m, cacheWrite1h, cacheRead, output });

const FABLE_52 = { ...p(8, 10, 16, 0.2, 40), geoUs: true, fast: fastOf(16, 80, 0.025) };
const FABLE_51 = { ...p(10, 12.5, 20, 0.25, 50), geoUs: true };
const FABLE_5 = { ...p(10, 12.5, 20, 1, 50), geoUs: true };
const OPUS_5 = { ...p(5, 6.25, 10, 0.5, 25), geoUs: true };
const OPUS_4 = p(15, 18.75, 30, 1.5, 75);
const SONNET_4 = p(3, 3.75, 6, 0.3, 15);

/** Key: the model id without "claude-", date, region prefix or version suffix (see normalizeModel). */
const TABLE: Record<string, Entry> = {
  "fable-5-2": FABLE_52,
  "mythos-5-2": FABLE_52,
  "fable-5-1": FABLE_51,
  "mythos-5-1": FABLE_51,
  "fable-5": FABLE_5,
  "mythos-5": FABLE_5,
  "opus-5-5": { ...p(4, 5, 8, 0.2, 20), geoUs: true, fast: fastOf(8, 40, 0.05) },
  "opus-5": { ...OPUS_5, fast: fastOf(10, 50, 0.1) },
  "opus-4-8": OPUS_5,
  "opus-4-7": OPUS_5,
  "opus-4-6": OPUS_5,
  "opus-4-5": { ...OPUS_5, geoUs: false },
  "opus-4-1": OPUS_4,
  "opus-4": OPUS_4,
  "opus-4-0": OPUS_4,
  "sonnet-5-5": { ...p(2, 2.5, 4, 0.1, 10), geoUs: true },
  "sonnet-5": { ...p(2, 2.5, 4, 0.2, 10), geoUs: true },
  "sonnet-4-6": { ...SONNET_4, geoUs: true },
  "sonnet-4-5": SONNET_4,
  "sonnet-4": SONNET_4,
  "sonnet-4-0": SONNET_4,
  "haiku-5-5": { ...p(0.1, 0.125, 0.2, 0.01, 0.5), geoUs: true, tier: { above: 100_000, over: p(0.5, 0.625, 1, 0.05, 2.5) } },
  "haiku-4-5": p(1, 1.25, 2, 0.1, 5),
};

/** Web search: $10 per 1,000 searches, on top of tokens. */
const WEB_SEARCH_MICROS = 10_000;

/**
 * "claude-opus-4-1-20250805" -> "opus-4-1"; "us.anthropic.claude-haiku-4-5-20251001-v1:0" -> "haiku-4-5";
 * "claude-opus-5-5[1m]" -> "opus-5-5". Anything without "claude-" (e.g. "<synthetic>") -> null.
 */
export function normalizeModel(model: unknown): string | null {
  if (typeof model !== "string") return null;
  let m = model.toLowerCase().trim();
  const at = m.indexOf("claude-");
  if (at < 0) return null;
  m = m.slice(at + "claude-".length);
  m = m.replace(/\[[^\]]*\]$/, "").replace(/-v\d+(:\d+)?$/, "").replace(/[@-]\d{8}$/, "").replace(/-latest$/, "").replace(/-fast$/, "");
  return m || null;
}

/** Fast mode: `usage.speed` says so, or a Microsoft Foundry model id ending in "-fast". */
const isFast = (model: unknown, u: Usage) => u.speed === "fast" || (typeof model === "string" && /-fast(\[[^\]]*\])?$/i.test(model.trim()));

export function priceOf(model: unknown): Entry | null {
  const key = normalizeModel(model);
  return key ? (TABLE[key] ?? null) : null;
}

/** The token counts of one API response, as Claude Code writes them in `message.usage`. */
export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
  server_tool_use?: { web_search_requests?: number };
  inference_geo?: string;
  speed?: string;
}

/** Tokens of one response, by kind. Cache writes without a 5m / 1h split count as 5-minute writes. */
export interface Tokens {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function tokensOf(u: Usage): Tokens {
  const write = n(u.cache_creation_input_tokens);
  const w1h = Math.min(write, n(u.cache_creation?.ephemeral_1h_input_tokens));
  return { input: n(u.input_tokens), output: n(u.output_tokens), cacheWrite5m: write - w1h, cacheWrite1h: w1h, cacheRead: n(u.cache_read_input_tokens) };
}

export const totalTokens = (t: Tokens) => t.input + t.output + t.cacheWrite5m + t.cacheWrite1h + t.cacheRead;

/**
 * API-equivalent cost of one response, in micro-dollars, or null when it can't be known without
 * guessing: a model not in the table, or a fast response from a model with no fast price.
 */
export function costMicros(model: unknown, u: Usage): number | null {
  const entry = priceOf(model);
  if (!entry) return null;
  const fast = isFast(model, u);
  if (fast && !entry.fast) return null;
  const t = tokensOf(u);
  const prompt = t.input + t.cacheWrite5m + t.cacheWrite1h + t.cacheRead;
  const price = fast ? entry.fast! : entry.tier && prompt > entry.tier.above ? entry.tier.over : entry;
  const geo = entry.geoUs && u.inference_geo === "us" ? 1.1 : 1;
  const tokens = t.input * price.input + t.cacheWrite5m * price.cacheWrite5m + t.cacheWrite1h * price.cacheWrite1h + t.cacheRead * price.cacheRead + t.output * price.output;
  return tokens * geo + n(u.server_tool_use?.web_search_requests) * WEB_SEARCH_MICROS;
}
