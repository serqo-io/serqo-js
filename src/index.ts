/** Public client for the Serqo Search API. Uses the runtime's built-in fetch. */

export type SearchType = 'web' | 'images' | 'videos' | 'news';
export type SearchEngine = 'google' | 'bing';
export type SearchField =
  | 'organic'
  | 'total_results'
  | 'paa'
  | 'ai_overview'
  | 'featured_snippet'
  | 'knowledge_graph'
  | 'related_searches'
  | 'people_also_search_for'
  | 'short_videos'
  | 'shopping'
  | 'local_pack'
  | 'top_stories'
  | 'inline_images'
  | 'discussions'
  | 'ads'
  | 'news'
  | 'images'
  | 'videos'
  | 'sitelinks';

/** Parameters accepted by `POST /v1/search`. */
export interface SearchRequest {
  q: string;
  engine?: SearchEngine;
  type?: SearchType;
  gl?: string;
  hl?: string;
  /** Only `desktop` is supported; `mobile` returns 422 INVALID_PARAM. */
  device?: 'desktop';
  /** Google location refinement (max 256 UTF-8 bytes). */
  location?: string;
  /** Pre-encoded Google UULE location token (max 512 characters). */
  uule?: string;
  start?: number;
  /** Opaque cursor from `data.pagination.nextCursor`; do not combine with `start`. */
  cursor?: string;
  safe?: 'off' | 'active';
  tbs?: string;
  /** Keep only the listed field groups; unknown names return 422 INVALID_PARAM. */
  fields?: SearchField | SearchField[];
  /** Google web routing preference; defaults to `auto`. */
  mode?: 'auto' | 'fast' | 'rich';
}

export type AutocompleteStrategy = 'normal' | 'direct' | 'alphabet' | 'questions' | 'prepositions' | 'intent' | 'seo_matrix' | 'deep';

export interface AutocompleteRequest {
  q: string;
  strategy?: AutocompleteStrategy;
  gl?: string;
  hl?: string;
  depth?: number;
  limit?: number;
  timeout?: number;
  includeGroups?: boolean;
  noCache?: boolean;
}

export interface AutocompleteSuggestion {
  keyword: string;
  relevance: number;
  type: string;
  sourceType?: string;
  group?: string;
  round?: number;
}

export interface AutocompleteData {
  seedQuery: string;
  suggestions: AutocompleteSuggestion[];
  groups?: Record<string, AutocompleteSuggestion[]>;
  tree?: Record<string, unknown>;
}

/** API response envelope. `data` follows the selected endpoint's schema. */
export interface ApiResponse<T> {
  success: true;
  requestId: string;
  data: T;
  meta?: Record<string, unknown>;
}

export interface SearchData {
  engine: string;
  type: SearchType;
  query: Record<string, unknown>;
  searchInformation: Record<string, unknown>;
  results: Array<Record<string, unknown>>;
  features: Record<string, unknown>;
  pagination: { page: number; start: number; hasNext: boolean; nextStart: number | null; [key: string]: unknown };
  meta: { elapsedMs: number | null; [key: string]: unknown };
  [key: string]: unknown;
}

export interface EngineCapability {
  id: SearchEngine;
  displayName: string;
  verticals: SearchType[];
  pagination: string;
}

/**
 * Account snapshot returned by `GET /v1/me`.
 *
 * `email` and `role` are deprecated fields kept for backward compatibility.
 * `plan` is null when the account has no subscription; `credits.bonus` is
 * present only when unexpired bonus credits remain.
 */
export interface AccountData {
  account: { id: string; email: string; role: string };
  key: { id: string; prefix: string };
  plan: {
    id: string;
    name: string;
    /** One of `active`, `canceled`, `past_due`, `expired`. */
    status: string;
    /** Next renewal time (UTC) for paid plans with auto-renewal on; null otherwise. */
    renewsAt: string | null;
  } | null;
  credits: {
    /** Credits you can spend right now: unexpired credits minus active holds. */
    available: number;
    /** Credits currently held by in-flight searches. */
    reserved: number;
    subscription: {
      included: number;
      /** Usage is not attributed to a credit source; null unless the plan includes no credits. */
      used: number | null;
      remaining: number;
      /** Always null today; subscription credits do not expire. */
      expiresAt: string | null;
    };
    purchased: { remaining: number };
    /** Present only when unexpired bonus credits remain. */
    bonus?: { remaining: number; expiresAt: string | null };
  };
  limits: {
    /** Effective search rate limit for this key; account-level, shared by keys of the same account. */
    requestsPerSecond: number;
    /** Maximum concurrent searches for this account. */
    maxConcurrency: number;
  };
  /** UTC time when this snapshot was generated. */
  updatedAt: string;
}

export interface HealthData { status: 'ok' | string }

export interface SerqoClientOptions {
  /** Secret API key. Keep it on the server; do not expose it in browser code. */
  apiKey: string;
  /** API origin, without a trailing slash. Defaults to `https://api.serqo.io`. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Defaults to 60 seconds. */
  timeoutMs?: number;
  /** Optional fetch implementation for proxies, instrumentation, or runtimes. */
  fetch?: typeof fetch;
}

export interface SearchOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface SerqoErrorBody {
  code?: string;
  message?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  details?: unknown;
}

/** Error returned by the API. `requestId` can be shared with support. */
export class SerqoError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly details?: unknown;

  constructor(status: number, body: SerqoErrorBody, requestId?: string) {
    super(body.message || `Serqo API request failed with HTTP ${status}`);
    this.name = 'SerqoError';
    this.status = status;
    this.code = body.code || 'UNKNOWN_ERROR';
    this.requestId = requestId;
    this.retryable = body.retryable ?? false;
    this.retryAfterMs = body.retryAfterMs;
    this.details = body.details;
  }
}

/**
 * Create a Serqo client. Search calls are not retried automatically because a
 * successful search may consume credits; use an idempotency key for safe retry.
 */
export class Serqo {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: SerqoClientOptions) {
    if (!options.apiKey.trim()) throw new Error('apiKey is required');
    this.baseUrl = (options.baseUrl || 'https://api.serqo.io').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetchImpl = options.fetch ?? fetch;
  }

  /** Run one search. Pass `idempotencyKey` when retrying the same request. */
  search(query: SearchRequest, options: SearchOptions = {}): Promise<ApiResponse<SearchData>> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
    return this.request('/v1/search', { method: 'POST', body: query, headers, signal: options.signal });
  }

  /** Fetch search suggestions or run multi-round keyword expansion strategies. */
  autocomplete(query: AutocompleteRequest, options: SearchOptions = {}): Promise<ApiResponse<AutocompleteData>> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
    return this.request('/v1/autocomplete', { method: 'POST', body: query, headers, signal: options.signal });
  }

  /** Read the current engine and search-type capability list. */
  engines(): Promise<ApiResponse<{ engines: EngineCapability[] }>> {
    return this.request('/v1/engines');
  }

  /**
   * Read the account snapshot associated with this API key: plan, credit
   * balances, and API limits. The request is free and does not consume credits.
   * Credit usage headers (`X-Credits-Used`, `X-Credits-Remaining`) are sent on
   * search, autocomplete and trends responses; this client returns parsed JSON
   * and does not expose response headers, so to read `X-Credits-*` call the API
   * directly with a raw HTTP client.
   */
  me(): Promise<ApiResponse<AccountData>> {
    return this.request('/v1/me');
  }

  /** Check whether the product API responds. This does not test search engines. */
  health(): Promise<ApiResponse<HealthData>> {
    return this.request('/v1/health', { authenticated: false });
  }

  private async request<T>(path: string, options: {
    method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string>;
    signal?: AbortSignal; authenticated?: boolean;
  } = {}): Promise<ApiResponse<T>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('Serqo request timed out')), this.timeoutMs);
    const abortFromCaller = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) abortFromCaller();
    else options.signal?.addEventListener('abort', abortFromCaller, { once: true });
    const headers = new Headers(options.headers);
    if (options.authenticated !== false) headers.set('x-api-key', this.options.apiKey);
    if (options.body !== undefined) headers.set('content-type', 'application/json');
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET', headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: controller.signal,
      });
      const requestId = response.headers.get('x-request-id') ?? undefined;
      let payload: any;
      try { payload = await response.json(); } catch { payload = undefined; }
      if (!response.ok) {
        const error = payload?.error ?? {};
        throw new SerqoError(response.status, error, payload?.requestId ?? requestId);
      }
      if (!payload || payload.success !== true) {
        throw new SerqoError(response.status, { code: 'INVALID_RESPONSE', message: 'Serqo API returned an invalid response' }, requestId);
      }
      return payload as ApiResponse<T>;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortFromCaller);
    }
  }
}
