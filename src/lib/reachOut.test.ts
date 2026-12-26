import { describe, expect, it, vi } from 'vitest';
import firebaseJsonRaw from '../../firebase.json?raw';
import {
  buildMailtoAllLink,
  buildMailtoLink,
  buildSmsLink,
  buildWhatsAppLink,
  readEmailJsConfig,
  sendAutoEmail,
  sendAutoEmailToContacts,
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
