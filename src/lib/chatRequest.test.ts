import { describe, expect, it } from 'vitest';
import { buildChatRequest } from './chatRequest';

const messages = [{ role: 'user' as const, content: 'hello' }];
const KEY = 'sk-or-test-secret-key';

describe('buildChatRequest provider separation', () => {
  it('keyless request contains no own key anywhere', () => {
    const req = buildChatRequest('keyless', KEY, 'some/model', messages, 'https://example.app');
    expect(req.url).toBe('https://text.pollinations.ai/openai');
    expect(req.url).not.toContain(KEY);
    expect(JSON.stringify(req.init.headers)).not.toContain(KEY);
    expect(String(req.init.body)).not.toContain(KEY);
    expect(req.init.method).toBe('POST');
  });

  it('own-key request sends the key only to OpenRouter, prompt in body', () => {
    const req = buildChatRequest('own-key', KEY, 'some/model', messages, 'https://example.app');
    expect(req.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(req.url).not.toContain('hello');
    expect(req.url).not.toContain(KEY);
    const headers = req.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(String(req.init.body)).toContain('hello');
    expect(String(req.init.body)).not.toContain(KEY);
  });
});
