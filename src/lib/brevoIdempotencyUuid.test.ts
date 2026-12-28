import { describe, expect, it, vi } from 'vitest';
import {
  brevoIdempotencyUuid,
  logFailure,
} from '../../worker/emergency-email/src/index.js';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('brevoIdempotencyUuid (Brevo requires a UUID)', () => {
  it('is a strict v4 UUID even when contactId embeds an email', async () => {
    const uuid = await brevoIdempotencyUuid(
      'test-key-123',
      'amma@example.com',
    );
    expect(uuid).toMatch(UUID_V4);
    // Privacy: neither contactId nor the raw key leaks into the payload.
    expect(uuid).not.toContain('amma');
    expect(uuid).not.toContain('example.com');
    expect(uuid).not.toContain('test-key-123');
  });

  it('is deterministic per recipient, distinct across recipients/keys', async () => {
    const a = await brevoIdempotencyUuid('key-123456', 'c1');
    expect(await brevoIdempotencyUuid('key-123456', 'c1')).toBe(a);
    expect(await brevoIdempotencyUuid('key-123456', 'c2')).not.toBe(a);
    expect(await brevoIdempotencyUuid('key-654321', 'c1')).not.toBe(a);
    expect(a).toMatch(UUID_V4);
  });
});

describe('logFailure privacy', () => {
  it('logs stage + category only, no sensitive strings', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    logFailure('brevo_send', 'brevo_http_400_missing_parameter');
    logFailure('rate_limit', 'recipient_rate_limited');
    const logged = err.mock.calls.flat().join(' ');
    expect(logged).toContain('stage=brevo_send');
    expect(logged).toContain('error=brevo_http_400_missing_parameter');
    expect(logged).not.toContain('@');
    expect(logged).not.toContain('amma');
    expect(logged.toLowerCase()).not.toContain('token');
    err.mockRestore();
  });
});
