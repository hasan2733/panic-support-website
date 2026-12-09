import { describe, expect, it } from 'vitest';
import { cleanExternalText, safeHttpsUrl } from './externalContent';

describe('cleanExternalText', () => {
  it('strips script tags and event-handler markup', () => {
    expect(
      cleanExternalText('<script>alert(1)</script>Hello', 100),
    ).toBe('alert(1) Hello');
    expect(
      cleanExternalText('<img src=x onerror=alert(1)>Calm', 100),
    ).toBe('Calm');
  });

  it('caps oversized payloads and handles non-strings', () => {
    expect(cleanExternalText('a'.repeat(5000), 50)).toHaveLength(50);
    expect(cleanExternalText(null, 50)).toBe('');
    expect(cleanExternalText({ title: 'x' }, 50)).toBe('');
    expect(cleanExternalText(42, 50)).toBe('');
  });
});

describe('safeHttpsUrl', () => {
  it('allows plain https links', () => {
    expect(safeHttpsUrl('https://doi.org/10.1000/xyz')).toBe(
      'https://doi.org/10.1000/xyz',
    );
  });

  it('rejects unsafe schemes and credentials', () => {
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHttpsUrl('http://example.com')).toBeNull();
    expect(safeHttpsUrl('https://user:pass@example.com')).toBeNull();
    expect(safeHttpsUrl('not a url')).toBeNull();
    expect(safeHttpsUrl(null)).toBeNull();
  });

  it('restricts to expected hosts when asked', () => {
    const hosts = ['doi.org', 'pubmed.ncbi.nlm.nih.gov', 'europepmc.org'];
    expect(safeHttpsUrl('https://doi.org/10.1/x', hosts)).not.toBeNull();
    expect(safeHttpsUrl('https://evil.example/phish', hosts)).toBeNull();
  });
});
