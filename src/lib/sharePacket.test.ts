import { beforeEach, describe, expect, it } from 'vitest';
import {
  createSharePacket,
  decryptSharePacket,
  parseShareFragment,
  readRevokedIds,
  revokeSharePacket,
  isPacketRevoked,
  listSharePacketMeta,
  recordSharePacketMeta,
  clearSharePacketRegistry,
} from './sharePacket';
import { encodeQrMatrix, qrSvgPath } from './qrSvg';

describe('sharePacket crypto, consent, expiry, revoke, and QR (#387)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearSharePacketRegistry(null);
    clearSharePacketRegistry('user-1');
  });

  it('round-trips consented sections only and excludes unrequested data', async () => {
    const t0 = 1_700_000_000_000;
    const packet = await createSharePacket({
      sections: ['checkIns', 'routine'],
      data: {
        checkIns: [
          {
            date: '2026-12-26',
            mood: 6,
            anxietyAvg: 4,
            sleepHours: 7,
            note: 'একটু শান্ত লাগছিল আজকে',
          },
        ],
        // Must NOT enter payload because `episodes` is NOT consented.
        episodes: [
          {
            date: '2026-12-25',
            classification: 'yes',
            intensity: 9,
            symptoms: ['secret-unconsented-symptom'],
            context: 'Secret place',
            afterwards: '',
            minutesToNormal: 15,
          },
        ],
        routine: [
          {
            name: 'Morning tablet',
            type: 'medicine',
            times: ['08:00'],
            food: 'after',
            enabled: true,
          },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'bn',
      expiresIn: '24h',
      baseUrl: 'https://anotherpanicattack.web.app/',
      nowMs: t0,
    });

    // Envelope never holds plaintext or the decryption key!
    const envJson = JSON.stringify(packet.envelope);
    expect(envJson).not.toContain('Morning tablet');
    expect(envJson).not.toContain('একটু শান্ত');
    expect(envJson).not.toContain(packet.keyBase64Url);

    // URL fragment parses identically to envelope + key.
    const parsed = parseShareFragment(packet.fragment);
    expect(parsed).not.toBeNull();
    expect(parsed!.envelope).toEqual(packet.envelope);
    expect(parsed!.keyBase64Url).toBe(packet.keyBase64Url);

    // Decrypting before expiry returns exact consented sections and zero extra data.
    const ok = await decryptSharePacket(parsed!.envelope, parsed!.keyBase64Url, {
      nowMs: t0 + 1000,
    });
    expect(ok.status).toBe('ok');
    if (ok.status !== 'ok') return;
    expect(ok.payload.data.checkIns).toHaveLength(1);
    expect(ok.payload.data.checkIns?.[0].note).toBe('একটু শান্ত লাগছিল আজকে');
    expect(ok.payload.data.routine).toHaveLength(1);
    expect(ok.payload.data.episodes).toBeUndefined();
    expect(JSON.stringify(ok.payload)).not.toContain('secret-unconsented-symptom');
  });

  it('rejects tampered ciphertext, wrong key, and swapped packet id', async () => {
    const t0 = 1_700_000_000_000;
    const packet = await createSharePacket({
      sections: ['routine'],
      data: {
        routine: [
          { name: 'Breath', type: 'breathing', times: ['09:00'], food: null, enabled: true },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'en',
      expiresIn: '1h',
      nowMs: t0,
    });

    // Flip the first character of the ciphertext. The last characters can
    // carry only base64url padding bits, so flipping them may decode to the
    // identical bytes and decryption legitimately succeeds (flaky test).
    const badCt =
      (packet.envelope.ct.startsWith('A') ? 'B' : 'A') + packet.envelope.ct.slice(1);
    expect(
      (
        await decryptSharePacket(
          { ...packet.envelope, ct: badCt },
          packet.keyBase64Url,
          { nowMs: t0 + 1000 },
        )
      ).status,
    ).toBe('invalid');

    // Swapped id fails AAD authentication
    expect(
      (
        await decryptSharePacket(
          { ...packet.envelope, id: 'forged-id' },
          packet.keyBase64Url,
          { nowMs: t0 + 1000 },
        )
      ).status,
    ).toBe('invalid');

    // Wrong key fails authentication
    expect(
      (
        await decryptSharePacket(
          packet.envelope,
          'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          { nowMs: t0 + 1000 },
        )
      ).status,
    ).toBe('invalid');
  });

  it('enforces expiry and local revocation without exposing data', async () => {
    const t0 = 1_700_000_000_000;
    const packet = await createSharePacket({
      sections: ['routine'],
      data: {
        routine: [
          { name: 'Evening walk', type: 'exercise', times: ['18:00'], food: null, enabled: true },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'en',
      expiresIn: '1h',
      nowMs: t0,
    });

    // Expired after 1h
    const expired = await decryptSharePacket(packet.envelope, packet.keyBase64Url, {
      nowMs: t0 + 60 * 60_000 + 1,
    });
    expect(expired.status).toBe('expired');
    expect('payload' in expired).toBe(false);

    // Revoke stores opaque UUID only (no plaintext or key in localStorage)
    recordSharePacketMeta(packet.meta, 'user-1');
    revokeSharePacket(packet.meta.id, 'user-1');
    expect(isPacketRevoked(packet.meta.id, 'user-1')).toBe(true);
    expect(isPacketRevoked(packet.meta.id, null)).toBe(false);
    expect(listSharePacketMeta('user-1')[0].revoked).toBe(true);

    const revoked = await decryptSharePacket(packet.envelope, packet.keyBase64Url, {
      nowMs: t0 + 1000,
      revokedIds: readRevokedIds('user-1'),
    });
    expect(revoked.status).toBe('revoked');
    expect('payload' in revoked).toBe(false);

    const dump = JSON.stringify(localStorage);
    expect(dump).not.toContain('Evening walk');
    expect(dump).not.toContain(packet.keyBase64Url);
  });

  it('encodes exact share URL into a valid ISO QR SVG matrix (and returns null if oversized)', async () => {
    const packet = await createSharePacket({
      sections: ['routine'],
      data: {
        routine: [
          { name: 'Walk', type: 'exercise', times: ['08:00'], food: null, enabled: true },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'en',
      expiresIn: '24h',
      baseUrl: 'https://anotherpanicattack.web.app/',
    });

    const matrix = encodeQrMatrix(packet.shareUrl);
    expect(matrix).not.toBeNull();
    expect(matrix!.size).toBe(21 + 4 * (matrix!.version - 1));
    // Verify top-left 7x7 finder pattern outer ring is dark.
    expect(matrix!.modules[0][0]).toBe(true);
    expect(matrix!.modules[0][6]).toBe(true);
    expect(matrix!.modules[6][0]).toBe(true);
    expect(matrix!.modules[1][1]).toBe(false);
    expect(matrix!.modules[3][3]).toBe(true);
    const svg = qrSvgPath(matrix!);
    expect(svg.viewBox).toBe(`0 0 ${matrix!.size + 8} ${matrix!.size + 8}`);
    expect(svg.d.length).toBeGreaterThan(100);

    // Oversized payload cleanly returns null instead of truncating.
    expect(encodeQrMatrix('a'.repeat(2000))).toBeNull();
  });
});
