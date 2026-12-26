// ActVault JavaScript SDK – zero-dependency ESM client for Node.js 18+ (built-in fetch).
// Usage:
//   import { ActVaultClient } from './actvault.mjs';
//   const vault = new ActVaultClient({ apiKey: process.env.ACTVAULT_API_KEY });
//   await vault.logEvent({ agent_id: 'support-agent', input: '...', output: '...' });

export const DEFAULT_BASE_URL = 'https://actvault-eu.fly.dev';

export class ActVaultError extends Error {
  constructor(message, { status, code, body } = {}) {
    super(message);
    this.name = 'ActVaultError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export class ActVaultClient {
  /**
   * @param {object} opts
   * @param {string} opts.apiKey   Tenant API key (av_...)
   * @param {string} [opts.baseUrl] Defaults to https://actvault-eu.fly.dev
   * @param {number} [opts.timeoutMs] Request timeout (default 30000)
   * @param {typeof fetch} [opts.fetch] Custom fetch implementation
   */
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, timeoutMs = 30000, fetch: fetchImpl } = {}) {
    if (!apiKey) throw new ActVaultError('apiKey is required');
    this.apiKey = apiKey;
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl || globalThis.fetch;
    if (typeof this.fetch !== 'function') throw new ActVaultError('fetch is not available – use Node.js 18 or newer');
  }

  async request(method, path, { body, raw = false, query } = {}) {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const headers = { Authorization: 'Bearer ' + this.apiKey, Accept: raw ? '*/*' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await this.fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      throw new ActVaultError('ActVault request failed: ' + e.message, { code: 'network_error' });
    }
    if (!res.ok) {
      const text = await res.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { parsed = { message: text }; }
      throw new ActVaultError(parsed?.message || ('HTTP ' + res.status), { status: res.status, code: parsed?.error, body: parsed });
    }
    if (raw) return res;
    return res.json();
  }

  /** Append an event to the hash chain. Throws ActVaultError with status 429 / code quota_exceeded when the monthly quota is used up. */
  logEvent(event) {
    if (!event || !event.agent_id) throw new ActVaultError('agent_id is required');
    return this.request('POST', '/v1/events', { body: event });
  }

  /** Record a human approval / rejection / modification (EU AI Act Art. 14 human oversight). */
  logHumanApproval({ agent_id, human_approver, decision = 'approved', related_event_id, comment, risk_level = 'high', ...rest } = {}) {
    if (!human_approver) throw new ActVaultError('human_approver is required');
    return this.logEvent({
      ...rest,
      agent_id,
      event_type: 'human_approval',
      human_approver,
      risk_level,
      ai_act_article: rest.ai_act_article || 'Art. 14',
      input: rest.input ?? (related_event_id ? 'Review of ' + related_event_id : undefined),
      output: rest.output ?? comment,
      metadata: { decision, related_event_id: related_event_id || null, oversight: 'human-in-the-loop', ...(rest.metadata || {}) },
    });
  }

  /** List events with optional filters: agent_id, risk_level, event_type, q, from, to, limit, offset, order. */
  listEvents(filters = {}) {
    return this.request('GET', '/v1/events', { query: filters });
  }

  /** Verify sequence continuity, hash links and Ed25519 signatures of the tenant chain. */
  verifyChain() {
    return this.request('GET', '/v1/verify');
  }

  /** Monthly usage: { plan, month_utc, events_used, events_limit, percent_used, retention_months }. */
  getUsage() {
    return this.request('GET', '/v1/usage');
  }

  /**
   * Download the signed evidence package.
   * Returns a Uint8Array (ZIP) by default, or the parsed JSON when options.format === 'json'.
   */
  async exportBundle(options = {}) {
    const { format = 'zip', ...filters } = options;
    if (format === 'json') return this.request('POST', '/v1/exports', { body: { ...filters, format: 'json' } });
    const res = await this.request('POST', '/v1/exports', { body: { ...filters, format }, raw: true });
    return new Uint8Array(await res.arrayBuffer());
  }
}

export default ActVaultClient;
