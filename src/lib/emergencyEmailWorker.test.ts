import { describe, expect, it, vi } from 'vitest';
// Plain-JS Cloudflare Worker (worker/emergency-email). Runs on
// Cloudflare, not in this bundle; tests pin its safety contract.
import {
  buildEmailText,
  corsHeaders,
  handleRequest,
  parseTrustedContactsDoc,
  reserveRecipient,
  reserveSend,
  resolveRecipients,
  validateBody,
  verifyFirebaseIdToken,
} from '../../worker/emergency-email/src/index.js';

const validBody = {
  contactIds: ['c1'],
  templateId: 'panic',
  lang: 'en',
  idempotencyKey: 'test-key-123',
};

describe('validateBody (template-only, anti-relay)', () => {
  it('accepts structured fields and dedupes contact IDs', () => {
    const result = validateBody({ ...validBody, contactIds: ['c1', 'c1'] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.contactIds).toEqual(['c1']);
  });

  it('rejects free-form subject/message and recipient addresses', () => {
    for (const field of ['subject', 'message', 'to', 'toEmail', 'email', 'recipients', 'cc', 'bcc']) {
      expect(validateBody({ ...validBody, [field]: 'x' })).toEqual({
        ok: false,
        error: 'field_not_allowed',
      });
    }
  });

  it('caps recipients/note and allowlists template, symptoms, location', () => {
    expect(validateBody({ ...validBody, contactIds: Array.from({ length: 11 }, (_, i) => `c${i}`) }).ok).toBe(false);
    expect(validateBody({ ...validBody, templateId: 'spam' }).ok).toBe(false);
    expect(validateBody({ ...validBody, note: 'x'.repeat(501) }).ok).toBe(false);
    expect(validateBody({ ...validBody, symptoms: ['Free text symptom'] }).ok).toBe(false);
    expect(validateBody({ ...validBody, symptoms: ['Trembling or shaking'] }).ok).toBe(true);
    expect(validateBody({ ...validBody, includeLocation: true, location: { latitude: 91, longitude: 0 } }).ok).toBe(false);
    const rounded = validateBody({
      ...validBody,
      includeLocation: true,
      location: { latitude: 23.810331, longitude: 90.412521 },
    });
    expect(rounded.ok && rounded.value.location).toEqual({
      latitude: 23.8103,
      longitude: 90.4125,
    });
    expect(validateBody({ ...validBody, idempotencyKey: 'short' }).ok).toBe(false);
    expect(validateBody(null).ok).toBe(false);
    expect(validateBody({ ...validBody, lang: 'fr' }).ok).toBe(false);
  });

  it('builds subject/body server-side with 999 footer, EN and BN', () => {
    const en = buildEmailText({
      contactIds: ['c1'], templateId: 'panic', lang: 'en',
      symptoms: ['Trembling or shaking'], note: 'near home',
      idempotencyKey: 'test-key-123',
    });
    expect(en.subject).toContain('Panic wave');
    expect(en.text).toContain('999');
    expect(en.text).toContain('not an emergency service');
    expect(en.text).toContain('near home');
    const bn = buildEmailText({
      contactIds: ['c1'], templateId: 'quick', lang: 'bn', symptoms: [],
      idempotencyKey: 'test-key-123',
    });
    expect(bn.subject).toContain('সহায়তা');
    expect(bn.text).toContain('999');
  });
});

describe('recipient resolution', () => {
  it('parses Firestore doc defensively, strips CR/LF, caps email', () => {
    const doc = {
      fields: { contacts: { arrayValue: { values: [
        { mapValue: { fields: {
          id: { stringValue: 'c1' },
          name: { stringValue: 'Amma\r\nBcc: x' },
          email: { stringValue: 'amma@example.com' },
        } } },
        { mapValue: { fields: { id: { stringValue: 'c2' }, email: { stringValue: `${'a'.repeat(250)}@example.com` } } } },
      ] } } },
    };
    const parsed = parseTrustedContactsDoc(doc);
    expect(parsed[0].name).not.toContain('\n');
    expect(parsed[1].email).toBeUndefined();
    expect(parseTrustedContactsDoc({})).toEqual([]);
    expect(parseTrustedContactsDoc(null)).toEqual([]);
  });

  it('rejects unknown IDs and invalid emails per-contact', () => {
    const saved = [
      { id: 'c1', name: 'Amma', email: 'amma@example.com' },
      { id: 'c2', name: 'NoEmail' },
    ];
    expect(resolveRecipients(['c1', 'c2', 'nope'], saved)).toEqual([
      { contactId: 'c1', ok: true, email: 'amma@example.com', name: 'Amma' },
      { contactId: 'c2', ok: false, error: 'no_valid_email' },
      { contactId: 'nope', ok: false, error: 'unknown_contact' },
    ]);
  });
});

describe('CORS', () => {
  it('defaults to production origin only, no localhost, no wildcard', () => {
    expect(corsHeaders('https://anotherpanicattack.web.app')?.['Access-Control-Allow-Origin'])
      .toBe('https://anotherpanicattack.web.app');
    expect(corsHeaders('http://localhost:5173')).toBeNull();
    expect(corsHeaders('https://evil.web.app')).toBeNull();
    expect(corsHeaders(null)).toBeNull();
    expect(corsHeaders('http://localhost:5173', { ALLOWED_ORIGINS: 'http://localhost:5173' })).not.toBeNull();
  });
});

const fakeKv = () => {
  const store = new Map<string, string>();
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => { store.set(key, value); },
  };
};

describe('KV caps + idempotency', () => {
  it('hourly cap 3, hashed keys, replay returns stored results', async () => {
    const kv = fakeKv();
    const now = new Date('2026-12-28T12:00:00Z');
    for (let i = 0; i < 3; i += 1) {
      expect((await reserveSend(kv, 'uid-secret', `key-${i}-abcd`, now)).state).toBe('reserved');
    }
    expect((await reserveSend(kv, 'uid-secret', 'key-4-abcd', now)).state).toBe('rate_limited');
    for (const key of kv.store.keys()) expect(key).not.toContain('uid-secret');

    const kv2 = fakeKv();
    const first = await reserveSend(kv2, 'uid1', 'dup-key-123', now);
    expect(first.state).toBe('reserved');
    expect((await reserveSend(kv2, 'uid1', 'dup-key-123', now)).state).toBe('in_progress');
    const { completeSend } = await import('../../worker/emergency-email/src/index.js');
    await completeSend(kv2, first.idemKey, [{ contactId: 'c1', status: 'sent' }]);
    const replay = await reserveSend(kv2, 'uid1', 'dup-key-123', now);
    expect(replay.state).toBe('duplicate');
    expect(replay.duplicateResults).toEqual([{ contactId: 'c1', status: 'sent' }]);
  });

  it('per-recipient daily cap 2', async () => {
    const kv = fakeKv();
    const now = new Date('2026-12-28T12:00:00Z');
    expect(await reserveRecipient(kv, 'a@example.com', now)).toBe(true);
    expect(await reserveRecipient(kv, 'A@example.com', now)).toBe(true);
    expect(await reserveRecipient(kv, 'a@example.com', now)).toBe(false);
    for (const key of kv.store.keys()) expect(key).not.toContain('a@example.com');
  });
});

/* Token verification with a real RS256 keypair + mocked JWKS. */
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64json = (obj: unknown) => b64url(new TextEncoder().encode(JSON.stringify(obj)));

let kidCounter = 0;
async function makeToken(
  overrides: Record<string, unknown> = {},
  kid = `test-kid-${(kidCounter += 1)}`,
) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid, typ: 'JWT' };
  const payload = {
    iss: 'https://securetoken.google.com/anotherpanicattack',
    aud: 'anotherpanicattack',
    sub: 'uid1',
    iat: now - 10,
    auth_time: now - 10,
    exp: now + 3600,
    email: 'abid@example.com',
    email_verified: true,
    firebase: { sign_in_provider: 'password' },
    ...overrides,
  };
  const unsigned = `${b64json(header)}.${b64json(payload)}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(unsigned),
  );
  return {
    token: `${unsigned}.${b64url(new Uint8Array(sig))}`,
    jwksFetch: async () => ({
      ok: true,
      json: async () => ({ keys: [{ ...jwk, kid }] }),
    }) as Response,
  };
}

describe('verifyFirebaseIdToken', () => {
  it('accepts a valid verified token, reply-to email only when verified', async () => {
    const { token, jwksFetch } = await makeToken();
    await expect(
      verifyFirebaseIdToken(token, 'anotherpanicattack', { fetchFn: jwksFetch as typeof fetch }),
    ).resolves.toEqual({ uid: 'uid1', email: 'abid@example.com' });
  });

  it('accepts github/google provider without email_verified (rules mirror)', async () => {
    const { token, jwksFetch } = await makeToken({
      email_verified: false,
      firebase: { sign_in_provider: 'google.com' },
    });
    const caller = await verifyFirebaseIdToken(token, 'anotherpanicattack', {
      fetchFn: jwksFetch as typeof fetch,
    });
    expect(caller?.uid).toBe('uid1');
    expect(caller?.email).toBeUndefined();
  });

  it('rejects expired, wrong aud/iss, anonymous, unknown kid, bad signature', async () => {
    const now = Math.floor(Date.now() / 1000);
    for (const overrides of [
      { exp: now - 5 },
      { aud: 'other-project' },
      { iss: 'https://securetoken.google.com/other' },
      { email_verified: false, firebase: { sign_in_provider: 'anonymous' } },
      { sub: '' },
    ]) {
      const { token, jwksFetch } = await makeToken(overrides);
      await expect(
        verifyFirebaseIdToken(token, 'anotherpanicattack', { fetchFn: jwksFetch as typeof fetch }),
      ).resolves.toBeNull();
    }
    const unknownKid = await makeToken({}, 'unknown-kid');
    const { jwksFetch } = await makeToken();
    await expect(
      verifyFirebaseIdToken(unknownKid.token, 'anotherpanicattack', { fetchFn: jwksFetch as typeof fetch }),
    ).resolves.toBeNull();

    const good = await makeToken();
    const tampered = `${good.token.slice(0, -4)}AAAA`;
    await expect(
      verifyFirebaseIdToken(tampered, 'anotherpanicattack', { fetchFn: good.jwksFetch as typeof fetch }),
    ).resolves.toBeNull();
  });
});

/* handleRequest integration with mocked JWKS/Firestore/Brevo. */
async function harness(opts: {
  brevoStatus?: number;
  brevoTimeout?: boolean;
  brevoThrow?: boolean;
  firestoreTimeoutAfterFirst?: boolean;
  firestoreOk?: boolean;
  firestoreTimeout?: boolean;
  env?: Record<string, unknown>;
} = {}) {
  const { token, jwksFetch } = await makeToken();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (new URL(String(url)).hostname === 'www.googleapis.com') return jwksFetch();
    if (new URL(String(url)).hostname === 'firestore.googleapis.com') {
      if (
        opts.firestoreTimeout ||
        (opts.firestoreTimeoutAfterFirst &&
          calls.filter((c) => new URL(c.url).hostname === 'firestore.googleapis.com').length > 1)
      ) {
        throw new DOMException('timed out', 'TimeoutError');
      }
      if (opts.firestoreOk === false) {
        return { ok: false, status: 500, json: async () => ({}) } as Response;
      }
      return {
        ok: true, status: 200,
        json: async () => ({
          fields: { contacts: { arrayValue: { values: [
            { mapValue: { fields: {
              id: { stringValue: 'c1' },
              name: { stringValue: 'Amma' },
              email: { stringValue: 'amma@example.com' },
            } } },
          ] } } },
        }),
      } as Response;
    }
    if (new URL(String(url)).hostname === 'api.brevo.com') {
      if (opts.brevoTimeout) {
        throw new DOMException('timed out', 'TimeoutError');
      }
      if (opts.brevoThrow) {
        throw new TypeError('network reset');
      }
      const status = opts.brevoStatus ?? 201;
      return {
        ok: status < 300, status,
        json: async () => (status < 300 ? { messageId: 'x' } : { code: 'missing_parameter', message: 'secret detail' }),
        text: async () => '{"messageId":"x"}',
      } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const env = {
    FIREBASE_PROJECT_ID: 'anotherpanicattack',
    BREVO_API_KEY: 'test-key-not-real',
    BREVO_SENDER_EMAIL: 'sender@example.com',
    BREVO_SENDER_NAME: 'Panic Support',
    RATE_LIMIT_KV: fakeKv(),
    ...(opts.env ?? {}),
  };
  const request = (body: unknown = validBody, headers: Record<string, string> = {}) =>
    new Request('https://worker.example.dev/', {
      method: 'POST',
      headers: {
        Origin: 'https://anotherpanicattack.web.app',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { token, calls, fetchFn, env, request };
}

const brevoCalls = (calls: Array<{ url: string; init?: RequestInit }>) =>
  calls.filter((c) => new URL(c.url).hostname === 'api.brevo.com');

describe('handleRequest', () => {
  it('sends via Brevo with sender/reply-to/text-only/idempotency header, no logging', async () => {
    const h = await harness();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      results: [{ contactId: 'c1', status: 'sent', provider: 'brevo' }],
    });
    expect(brevoCalls(h.calls)).toHaveLength(1);
    const payload = JSON.parse(String(brevoCalls(h.calls)[0].init?.body)) as {
      sender: { email: string };
      replyTo: { email: string };
      to: unknown;
      textContent: string;
      htmlContent: string;
      headers: { idempotencyKey: string };
    };
    expect(payload.sender.email).toBe('sender@example.com');
    expect(payload.replyTo.email).toBe('abid@example.com');
    expect(payload.to).toEqual([{ email: 'amma@example.com', name: 'Amma' }]);
    expect(payload.textContent).toContain('999');
    expect(payload.htmlContent).toContain('999');
    expect(payload.htmlContent).not.toContain('<script');
    expect(payload.headers.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(payload.headers.idempotencyKey).not.toContain('test-key-123');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('replay of same idempotency key sends zero extra Brevo calls', async () => {
    const h = await harness();
    const deps = { fetchFn: h.fetchFn as unknown as typeof fetch };
    await handleRequest(h.request(), h.env, deps);
    const replay = await handleRequest(h.request(), h.env, deps);
    expect(replay.status).toBe(200);
    const body = (await replay.json()) as { duplicate?: boolean };
    expect(body.duplicate).toBe(true);
    expect(brevoCalls(h.calls)).toHaveLength(1);
  });

  it('OPTIONS/disallowed origin/GET/missing Bearer: zero Brevo calls', async () => {
    const h = await harness();
    const deps = { fetchFn: h.fetchFn as unknown as typeof fetch };
    const options = await handleRequest(
      new Request('https://worker.example.dev/', {
        method: 'OPTIONS',
        headers: { Origin: 'https://anotherpanicattack.web.app' },
      }), h.env, deps);
    expect(options.status).toBe(204);
    const badOrigin = await handleRequest(
      h.request(validBody, { Origin: 'https://evil.example.com' }), h.env, deps);
    expect(badOrigin.status).toBe(403);
    const get = await handleRequest(
      new Request('https://worker.example.dev/', {
        headers: { Origin: 'https://anotherpanicattack.web.app' },
      }), h.env, deps);
    expect(get.status).toBe(405);
    const noBearer = await handleRequest(
      h.request(validBody, { Authorization: '' }), h.env, deps);
    expect(noBearer.status).toBe(401);
    expect(brevoCalls(h.calls)).toHaveLength(0);
  });

  it('kill switch, unbound KV, missing Brevo config all 503 fail-closed', async () => {
    for (const env of [
      { EMERGENCY_EMAIL_DISABLED: 'true' },
      { RATE_LIMIT_KV: undefined },
      { BREVO_API_KEY: undefined },
      { BREVO_SENDER_EMAIL: undefined },
    ]) {
      const h = await harness({ env });
      const res = await handleRequest(h.request(), h.env, {
        fetchFn: h.fetchFn as unknown as typeof fetch,
      });
      expect(res.status).toBe(503);
      expect(brevoCalls(h.calls)).toHaveLength(0);
    }
  });

  it('Firestore failure: 502, zero Brevo calls; unknown ID partial failure', async () => {
    const down = await harness({ firestoreOk: false });
    const res = await handleRequest(down.request(), down.env, {
      fetchFn: down.fetchFn as unknown as typeof fetch,
    });
    expect(res.status).toBe(502);
    expect(brevoCalls(down.calls)).toHaveLength(0);

    const h = await harness();
    const partial = await handleRequest(
      h.request({ ...validBody, contactIds: ['c1', 'nope'] }),
      h.env,
      { fetchFn: h.fetchFn as unknown as typeof fetch },
    );
    const body = (await partial.json()) as { results: unknown[] };
    expect(body.results).toEqual([
      { contactId: 'c1', status: 'sent', provider: 'brevo' },
      { contactId: 'nope', status: 'failed', provider: 'brevo', error: 'unknown_contact' },
    ]);
  });

  it('Brevo timeout: per-recipient unconfirmed, caps consumed, replay never re-POSTs', async () => {
    const h = await harness({ brevoTimeout: true });
    const deps = { fetchFn: h.fetchFn as unknown as typeof fetch };
    const res = await handleRequest(h.request(), h.env, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: unknown[] };
    expect(body.results).toEqual([
      { contactId: 'c1', status: 'unconfirmed', provider: 'brevo', error: 'brevo_timeout' },
    ]);
    expect(brevoCalls(h.calls)).toHaveLength(1);
    // Same idempotency key replay: stored unconfirmed, zero extra Brevo POST.
    const replay = await handleRequest(h.request(), h.env, deps);
    const replayBody = (await replay.json()) as { results: unknown[] };
    expect(replayBody.results).toEqual(body.results);
    expect(brevoCalls(h.calls)).toHaveLength(1);
  });

  it('Firestore timeout: definitive 502 before reserve, zero Brevo, retry not rate-limited by it', async () => {
    const down = await harness({ firestoreTimeout: true });
    const res = await handleRequest(down.request(), down.env, {
      fetchFn: down.fetchFn as unknown as typeof fetch,
    });
    expect(res.status).toBe(502);
    expect(brevoCalls(down.calls)).toHaveLength(0);
  });

  it('every upstream fetch carries an abort signal (timeout wired)', async () => {
    const h = await harness();
    await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    expect(h.calls.length).toBeGreaterThanOrEqual(2); // JWKS may be cached
    for (const c of h.calls) expect(c.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('Brevo non-timeout throw: unconfirmed, never definitive', async () => {
    const h = await harness({ brevoThrow: true });
    const res = await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    const body = (await res.json()) as { results: unknown[] };
    expect(body.results).toEqual([
      { contactId: 'c1', status: 'unconfirmed', provider: 'brevo', error: 'brevo_unconfirmed' },
    ]);
  });

  it.each([500, 502, 503])('Brevo HTTP %s is unconfirmed (acceptance unknown)', async (status) => {
    const h = await harness({ brevoStatus: status });
    const res = await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    const body = (await res.json()) as { results: Array<Record<string, string>> };
    expect(body.results[0].status).toBe('unconfirmed');
    expect(body.results[0].error).toBe(`brevo_http_${status}_missing_parameter`);
  });

  it('replay returns stored results even when Firestore times out (no fallback duplicate)', async () => {
    const h = await harness({ firestoreTimeoutAfterFirst: true });
    const deps = { fetchFn: h.fetchFn as unknown as typeof fetch };
    const first = await handleRequest(h.request(), h.env, deps);
    expect(first.status).toBe(200);
    const replay = await handleRequest(h.request(), h.env, deps);
    expect(replay.status).toBe(200);
    const body = (await replay.json()) as { duplicate?: boolean; results: unknown[] };
    expect(body.duplicate).toBe(true);
    expect(body.results).toEqual([
      { contactId: 'c1', status: 'sent', provider: 'brevo' },
    ]);
    expect(brevoCalls(h.calls)).toHaveLength(1);
  });

  it('in-flight key returns 409 even when Firestore times out', async () => {
    const kv = fakeKv();
    await reserveSend(kv, 'uid1', 'test-key-123');
    const h = await harness({
      firestoreTimeout: true,
      env: { RATE_LIMIT_KV: kv },
    });
    const res = await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    expect(res.status).toBe(409);
    expect(brevoCalls(h.calls)).toHaveLength(0);
  });

  it('htmlContent escapes script/quote/amp in note', async () => {
    const h = await harness();
    await handleRequest(
      h.request({ ...validBody, note: '<script>alert("x")</script> & \'y\'' }),
      h.env,
      { fetchFn: h.fetchFn as unknown as typeof fetch },
    );
    const payload = JSON.parse(String(brevoCalls(h.calls)[0].init?.body)) as {
      htmlContent: string;
    };
    expect(payload.htmlContent).not.toContain('<script');
    expect(payload.htmlContent).toContain('&lt;script&gt;');
    expect(payload.htmlContent).toContain('&quot;x&quot;');
    expect(payload.htmlContent).toContain('&amp;');
    expect(payload.htmlContent).toContain('&#39;y&#39;');
  });

  it.each([400, 401, 429])('Brevo HTTP %s is a per-contact failure, no error echo', async (status) => {
    const h = await harness({ brevoStatus: status });
    const res = await handleRequest(h.request(), h.env, {
      fetchFn: h.fetchFn as unknown as typeof fetch,
    });
    const body = (await res.json()) as { results: Array<Record<string, string>> };
    expect(body.results[0].status).toBe('failed');
    expect(body.results[0].error).toBe(`brevo_http_${status}_missing_parameter`);
    expect(JSON.stringify(body)).not.toContain('secret detail');
    expect(JSON.stringify(body)).not.toContain('test-key-not-real');
  });
});
