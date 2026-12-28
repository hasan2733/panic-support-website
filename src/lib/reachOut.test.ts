import { describe, expect, it, vi } from 'vitest';
import firebaseJsonRaw from '../../firebase.json?raw';
import emergencyNotificationRaw from '../components/EmergencyNotification.tsx?raw';
import {
  buildMailtoAllLink,
  buildMailtoLink,
  buildSmsLink,
  buildWhatsAppLink,
  readEmailJsConfig,
  readWorkerEndpoint,
  sendAutoEmail,
  sendAutoEmailToContacts,
  WORKER_TIMEOUT_MS,
} from './reachOut';
import { isValidEmail } from './trustedContacts';

const input = {
  toEmail: 'mom@example.com',
  toName: 'Mom',
  senderName: 'Abid',
  subject: 'Support check-in: Panic wave',
  message: 'Please call me.',
};

const jsonResponse = (body: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }) as Response;

describe('isValidEmail', () => {
  it('accepts ordinary addresses and rejects typos', () => {
    expect(isValidEmail('mom@example.com')).toBe(true);
    expect(isValidEmail(' first.last+tag@sub.example.co.bd ')).toBe(true);
    for (const bad of [
      '',
      'mom',
      'mom@',
      '@example.com',
      'mom@example',
      'mom @example.com',
      'mom@@example.com',
      'mom@example.c',
      '.mom@example.com',
      'mom@-example.com',
      'mom@example..com',
      undefined,
      null,
    ]) {
      expect(isValidEmail(bad)).toBe(false);
    }
  });
});

describe('readEmailJsConfig', () => {
  it('is null unless all three VITE_EMAILJS_* values are present', () => {
    expect(readEmailJsConfig({})).toBeNull();
    expect(
      readEmailJsConfig({
        VITE_EMAILJS_SERVICE_ID: 'svc',
        VITE_EMAILJS_TEMPLATE_ID: 'tpl',
      }),
    ).toBeNull();
    expect(
      readEmailJsConfig({
        VITE_EMAILJS_SERVICE_ID: ' svc ',
        VITE_EMAILJS_TEMPLATE_ID: 'tpl',
        VITE_EMAILJS_PUBLIC_KEY: 'pk',
      }),
    ).toEqual({ serviceId: 'svc', templateId: 'tpl', publicKey: 'pk' });
  });
});

describe('sendAutoEmail via FormSubmit (no EmailJS config)', () => {
  it('posts to formsubmit.co/ajax/<email> and only claims sent on API confirmation', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        success: 'true',
        message: 'The form was submitted successfully.',
      }),
    );
    const result = await sendAutoEmail(input, { fetchFn, emailJsConfig: null });
    expect(result).toEqual({ status: 'sent', provider: 'formsubmit' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://formsubmit.co/ajax/mom@example.com');
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    expect(body._subject).toBe(input.subject);
    expect(body.message).toBe(input.message);
    expect(body.name).toBe('Abid');
    expect(body.email).toBeUndefined();
    expect(body._captcha).toBe('false');
    expect(body._honey).toBe('');
    // _url substitutes for a stripped Referer (FormSubmit help).
    expect(body._url).toMatch(/^https?:\/\//);
  });

  it('reports first-send activation instead of sent', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        success: 'false',
        message:
          "This form needs Activation. We've sent you an email containing an 'Activate Form' link. Just click it and your form will be activated!",
      }),
    );
    const result = await sendAutoEmail(input, { fetchFn, emailJsConfig: null });
    expect(result.status).toBe('activation-needed');
  });

  it('never claims sent on success:false, non-2xx, or unparseable body', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => jsonResponse({ success: 'false', message: 'nope' }),
      async () => jsonResponse({ success: 'true' }, 500),
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new Error('not json');
          },
        }) as unknown as Response,
    ];
    for (const impl of cases) {
      const result = await sendAutoEmail(input, {
        fetchFn: vi.fn(impl),
        emailJsConfig: null,
      });
      expect(result.status).toBe('failed');
    }
  });

  it('reports network failure and timeout without throwing', async () => {
    const network = await sendAutoEmail(input, {
      fetchFn: vi.fn(async () => {
        throw new TypeError('offline');
      }),
      emailJsConfig: null,
    });
    expect(network).toEqual({ status: 'failed', reason: 'network' });

    const hanging = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    const timedOut = await sendAutoEmail(input, {
      fetchFn: hanging as unknown as typeof fetch,
      emailJsConfig: null,
      timeoutMs: 5,
    });
    expect(timedOut).toEqual({ status: 'failed', reason: 'timeout' });
  });

  it('does not call fetch at all for an invalid email', async () => {
    const fetchFn = vi.fn();
    const result = await sendAutoEmail(
      { ...input, toEmail: 'not-an-email' },
      { fetchFn, emailJsConfig: null },
    );
    expect(result).toEqual({ status: 'failed', reason: 'invalid-email' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('includes a valid sender email as reply-to only', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ success: true }));
    await sendAutoEmail(
      { ...input, senderEmail: 'abid@example.com' },
      { fetchFn, emailJsConfig: null },
    );
    const body = JSON.parse(
      String(
        (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body,
      ),
    ) as Record<string, string>;
    expect(body._replyto).toBe('abid@example.com');
  });
});

describe('sendAutoEmail via EmailJS (configured)', () => {
  const config = { serviceId: 'svc', templateId: 'tpl', publicKey: 'pk' };

  it('posts template_params with to_email and skips FormSubmit on success', async () => {
    const fetchFn = vi.fn(async () => jsonResponse('OK'));
    const result = await sendAutoEmail(input, {
      fetchFn,
      emailJsConfig: config,
    });
    expect(result).toEqual({ status: 'sent', provider: 'emailjs' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://api.emailjs.com/api/v1.0/email/send');
    const body = JSON.parse(String(init.body)) as {
      service_id: string;
      template_params: Record<string, string>;
    };
    expect(body.service_id).toBe('svc');
    expect(body.template_params.to_email).toBe('mom@example.com');
    expect(body.template_params.message).toBe(input.message);
  });

  it('falls back to FormSubmit when EmailJS rejects', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'bad template' }, 400))
      .mockResolvedValueOnce(jsonResponse({ success: 'true' }));
    const result = await sendAutoEmail(input, {
      fetchFn,
      emailJsConfig: config,
    });
    expect(result).toEqual({ status: 'sent', provider: 'formsubmit' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('sendAutoEmailToContacts', () => {
  it('skips invalid/duplicate emails and reports each recipient separately', async () => {
    const fetchFn = vi.fn(async (url: string) =>
      url.includes('sara')
        ? jsonResponse({
            success: 'false',
            message: 'This form needs Activation.',
          })
        : jsonResponse({ success: 'true' }),
    );
    const results = await sendAutoEmailToContacts(
      [
        { id: '1', name: 'Mom', email: 'mom@example.com' },
        { id: '2', name: 'Mom again', email: 'MOM@example.com' },
        { id: '3', name: 'Sara', email: 'sara@example.com' },
        { id: '4', name: 'Bad', email: 'nope' },
        { id: '5', name: 'Phone only', phone: '+8801000000000' },
      ],
      () => ({
        senderName: 'Abid',
        subject: input.subject,
        message: input.message,
      }),
      { fetchFn: fetchFn as unknown as typeof fetch, emailJsConfig: null },
    );
    expect(results.map((r) => [r.name, r.result.status])).toEqual([
      ['Mom', 'sent'],
      ['Sara', 'activation-needed'],
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('fallback links', () => {
  it('builds encoded mailto/SMS/WhatsApp links, empty when unusable', () => {
    expect(buildMailtoLink('mom@example.com', 'Hi there', 'a & b')).toBe(
      'mailto:mom@example.com?subject=Hi%20there&body=a%20%26%20b',
    );
    expect(buildMailtoLink('nope', 's', 'm')).toBe('');
    expect(buildMailtoAllLink(['a@example.com', 'bad'], 's', 'm')).toContain(
      'mailto:a@example.com?',
    );
    expect(buildSmsLink('+880 1000-000001', 'hi there')).toBe(
      'sms:+8801000000001?body=hi%20there',
    );
    expect(buildWhatsAppLink('+8801000000001', 'hi')).toBe(
      'https://wa.me/8801000000001?text=hi',
    );
    expect(buildSmsLink(undefined, 'hi')).toBe('');
    expect(buildWhatsAppLink('12', 'hi')).toBe('');
  });
});

describe('FormSubmit endpoint + response classification', () => {
  it('keeps + tags literal in the path and honours an explicit pageUrl', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ success: 'true' }));
    await sendAutoEmail(
      { ...input, toEmail: 'mom+panic@example.com' },
      { fetchFn, emailJsConfig: null, pageUrl: 'https://example.org/app' },
    );
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://formsubmit.co/ajax/mom+panic@example.com');
    expect(JSON.parse(String(init.body))._url).toBe('https://example.org/app');
  });

  it('classifies bad-recipient and blocked-page refusals (HTTP 200, success:"false")', async () => {
    const bad = await sendAutoEmail(input, {
      fetchFn: vi.fn(async () =>
        jsonResponse({
          success: 'false',
          message:
            'Check email address. Email address is not formatted correctly',
        }),
      ),
      emailJsConfig: null,
    });
    expect(bad).toMatchObject({ status: 'failed', reason: 'bad-recipient' });

    const blocked = await sendAutoEmail(input, {
      fetchFn: vi.fn(async () =>
        jsonResponse({
          success: 'false',
          message:
            'Unable to submit form. Make sure you open this page through a web server, FormSubmit will not work in pages browsed as HTML files.',
        }),
      ),
      emailJsConfig: null,
    });
    expect(blocked).toMatchObject({ status: 'failed', reason: 'blocked-page' });
  });

  it('parses a JSON body even when served as plain text, and "True" confirms', async () => {
    const fetchFn = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          text: async () => '{"success":"True","message":"ok"}',
          json: async () => {
            throw new Error('wrong content type');
          },
        }) as unknown as Response,
    );
    await expect(
      sendAutoEmail(input, { fetchFn, emailJsConfig: null }),
    ).resolves.toEqual({ status: 'sent', provider: 'formsubmit' });
  });

  it('hosting CSP allows both auto-email providers (original bug)', () => {
    const csp = /connect-src ([^;"]*)/.exec(firebaseJsonRaw)?.[1] ?? '';
    expect(csp).toContain('https://formsubmit.co');
    expect(csp).toContain('https://api.emailjs.com');
  });
});

describe('sendAutoEmail via free Worker/Brevo (configured + signed in)', () => {
  const endpoint = 'https://panic-emergency-email.example.workers.dev';
  const workerInput = {
    ...input,
    contactId: 'c1',
    worker: { templateId: 'panic' as const, lang: 'en' as const },
  };
  const getIdToken = async () => 'id-token';

  it('readWorkerEndpoint accepts only http(s) URLs', () => {
    expect(readWorkerEndpoint({})).toBeNull();
    expect(
      readWorkerEndpoint({ VITE_EMERGENCY_EMAIL_ENDPOINT: 'not a url' }),
    ).toBeNull();
    expect(
      readWorkerEndpoint({
        VITE_EMERGENCY_EMAIL_ENDPOINT: `${endpoint}/`,
      }),
    ).toBe(endpoint);
  });

  it('posts contact ID + token only (never the recipient address) and claims sent on Brevo confirmation', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        results: [{ contactId: 'c1', status: 'sent', provider: 'brevo' }],
      }),
    );
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
      idempotencyKey: 'test-key-123',
    });
    expect(result).toEqual({ status: 'sent', provider: 'brevo' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(endpoint);
    expect(
      (init.headers as Record<string, string>).Authorization,
    ).toBe('Bearer ' + 'id-token');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.contactIds).toEqual(['c1']);
    expect(body.templateId).toBe('panic');
    expect(body.idempotencyKey).toBe('test-key-123');
    // No free-form subject/message, no recipient address (anti-relay).
    expect(body.subject).toBeUndefined();
    expect(body.message).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('mom@example.com');
  });

  it('falls back to FormSubmit on a definitive worker failure', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: 'email_not_configured',
            results: [
              {
                contactId: 'c1',
                status: 'failed',
                provider: 'brevo',
                error: 'email_not_configured',
              },
            ],
          },
          503,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ success: 'true' }));
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
    });
    expect(result).toEqual({ status: 'sent', provider: 'formsubmit' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not fall back on worker network failure (may already have sent)', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
    });
    expect(result).toEqual({ status: 'failed', reason: 'network' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not fall back on per-recipient Brevo timeout (unconfirmed)', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        results: [
          { contactId: 'c1', status: 'unconfirmed', provider: 'brevo', error: 'brevo_timeout' },
        ],
      }),
    );
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
    });
    expect(result).toEqual({
      status: 'failed', reason: 'timeout', detail: 'brevo_timeout',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1); // zero fallback sends
  });

  it('unconfirmed detail is allowlist-sanitized (no arbitrary strings)', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        results: [
          {
            contactId: 'c1',
            status: 'unconfirmed',
            provider: 'brevo',
            error: 'bad detail with spaces@example.com',
          },
        ],
      }),
    );
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
    });
    expect(result).toEqual({ status: 'failed', reason: 'timeout' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each(['brevo_unconfirmed', 'brevo_http_503'])(
    'does not fall back on per-recipient unconfirmed (%s)',
    async (error) => {
      const fetchFn = vi.fn(async () =>
        jsonResponse({
          results: [{ contactId: 'c1', status: 'unconfirmed', provider: 'brevo', error }],
        }),
      );
      const result = await sendAutoEmail(workerInput, {
        fetchFn: fetchFn as unknown as typeof fetch,
        emailJsConfig: null,
        workerEndpoint: endpoint,
        getIdToken,
      });
      expect(result).toEqual({
        status: 'failed', reason: 'timeout', detail: error,
      });
      expect(fetchFn).toHaveBeenCalledTimes(1); // zero fallback sends
    },
  );

  it('worker timeout budget is 30s, double the 15s fallback default', () => {
    expect(WORKER_TIMEOUT_MS).toBe(30_000);
  });

  it('fallback timeout preserves safe worker error category (brevo_http_*)', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              contactId: 'c1',
              status: 'failed',
              provider: 'brevo',
              error: 'brevo_http_400',
            },
          ],
        }),
      )
      .mockImplementationOnce(
        (...args: unknown[]) =>
          new Promise<Response>((resolve, reject) => {
            void resolve;
            const init = args[1] as RequestInit | undefined;
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      );
    const result = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken,
      timeoutMs: 5,
    });
    expect(result).toEqual({
      status: 'failed',
      reason: 'timeout',
      detail: 'worker:brevo_http_400',
    });
  });

  it('skips the worker without a token or contact ID (guest path unchanged)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ success: 'true' }));
    const noToken = await sendAutoEmail(workerInput, {
      fetchFn: fetchFn as unknown as typeof fetch,
      emailJsConfig: null,
      workerEndpoint: endpoint,
      getIdToken: async () => null,
    });
    expect(noToken).toEqual({ status: 'sent', provider: 'formsubmit' });
    const [url] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('formsubmit.co');
  });
});

describe('Worker classification + fallback safety', () => {
  const endpoint = 'https://panic-emergency-email.example.workers.dev';
  const workerInput = {
    ...input,
    contactId: 'c1',
    worker: { templateId: 'panic' as const, lang: 'en' as const },
  };
  const getIdToken = async () => 'id-token';
  const opts = {
    emailJsConfig: null,
    workerEndpoint: endpoint,
    getIdToken,
  };

  it.each([401, 403, 429, 503])(
    'falls back on definitive worker HTTP %s',
    async (status) => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ error: 'nope' }, status))
        .mockResolvedValueOnce(jsonResponse({ success: 'true' }));
      const result = await sendAutoEmail(workerInput, {
        ...opts,
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      expect(result).toEqual({ status: 'sent', provider: 'formsubmit' });
      expect(fetchFn).toHaveBeenCalledTimes(2);
    },
  );

  it('malformed worker 200 is unconfirmed with no fallback (no double-send)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ hello: 'world' }));
    const result = await sendAutoEmail(workerInput, {
      ...opts,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ status: 'failed', reason: 'unconfirmed' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('409 duplicate-in-progress is unconfirmed with no fallback', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ error: 'duplicate_in_progress' }, 409),
    );
    const result = await sendAutoEmail(workerInput, {
      ...opts,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result.status).toBe('failed');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('getIdToken failure falls back to FormSubmit', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ success: 'true' }));
    const result = await sendAutoEmail(workerInput, {
      ...opts,
      fetchFn: fetchFn as unknown as typeof fetch,
      getIdToken: async () => {
        throw new Error('no token');
      },
    });
    expect(result).toEqual({ status: 'sent', provider: 'formsubmit' });
  });

  it('partial per-contact results: worker sent + unknown-ID fallback', async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === endpoint) {
        const body = JSON.parse(String(init?.body)) as {
          contactIds: string[];
        };
        return body.contactIds[0] === 'c1'
          ? jsonResponse({
              results: [{ contactId: 'c1', status: 'sent', provider: 'brevo' }],
            })
          : jsonResponse({
              results: [
                {
                  contactId: 'c2',
                  status: 'failed',
                  provider: 'brevo',
                  error: 'unknown_contact',
                },
              ],
            });
      }
      return jsonResponse({ success: 'true' });
    });
    const results = await sendAutoEmailToContacts(
      [
        { id: 'c1', name: 'Mom', email: 'mom@example.com' },
        { id: 'c2', name: 'Sara', email: 'sara@example.com' },
      ],
      () => ({
        senderName: 'Abid',
        subject: input.subject,
        message: input.message,
        worker: { templateId: 'panic' as const, lang: 'en' as const },
      }),
      { ...opts, fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(results.map((r) => [r.name, r.result])).toEqual([
      ['Mom', { status: 'sent', provider: 'brevo' }],
      ['Sara', { status: 'sent', provider: 'formsubmit' }],
    ]);
  });

  it('reuses a supplied idempotency key and generates fresh keys otherwise', async () => {
    const keys: string[] = [];
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      keys.push(
        (JSON.parse(String(init?.body)) as { idempotencyKey: string })
          .idempotencyKey,
      );
      return jsonResponse({
        results: [{ contactId: 'c1', status: 'sent', provider: 'brevo' }],
      });
    });
    const base = { ...opts, fetchFn: fetchFn as unknown as typeof fetch };
    await sendAutoEmail(workerInput, { ...base, idempotencyKey: 'same-key-123' });
    await sendAutoEmail(workerInput, { ...base, idempotencyKey: 'same-key-123' });
    await sendAutoEmail(workerInput, base);
    await sendAutoEmail(workerInput, base);
    expect(keys[0]).toBe('same-key-123');
    expect(keys[1]).toBe('same-key-123');
    expect(keys[2]).not.toBe(keys[3]);
  });
});

describe('Worker privacy copy (EN/BN)', () => {
  it('names Cloudflare/Brevo processing in both languages, no activation wording', () => {
    expect(emergencyNotificationRaw).toContain('Cloudflare and the free Brevo');
    expect(emergencyNotificationRaw).toContain('Cloudflare ও ফ্রি Brevo');
    const workerCopy = emergencyNotificationRaw.slice(
      emergencyNotificationRaw.indexOf('workerEmailConfigured && user'),
      emergencyNotificationRaw.indexOf('emailJsConfigured ?'),
    );
    expect(workerCopy.toLowerCase()).not.toContain('activation');
  });
});
