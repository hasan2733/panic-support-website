import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { addItem } from '../lib/db';
import { CRISIS_REPLY } from '../lib/offlineGuideScripts';

type Saved = { id: string; role: string; content: string; timestamp: number };
const store = vi.hoisted(() => ({ items: [] as unknown[] }));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: store.items, loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
  getStoredModel: () => 'openrouter/free',
  useSyncedSettings: () => ({ enabled: false, error: '' }),
}));
vi.mock('../lib/db', () => ({
  addItem: vi.fn(async (_uid: string, _name: string, item: object) => {
    const id = `m${store.items.length}`;
    store.items = [
      ...store.items,
      { id, createdAt: store.items.length, ...item },
    ];
    return { id };
  }),
  clearUserCollection: vi.fn(),
}));
vi.mock('../lib/chatProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/chatProvider')>();
  return { ...actual, fetchLiveKeylessModels: vi.fn().mockResolvedValue([]) };
});

beforeEach(() => {
  store.items = [];
  localStorage.clear();
  localStorage.setItem('psw_chat_provider', 'keyless');
  localStorage.setItem('psw_keyless_model', 'local:cbt-coach');
  vi.mocked(addItem).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

async function send(text: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  });
  return (store.items[store.items.length - 1] as Saved).content;
}

it('continues the exercise from the chat, then starts over when it is cleared', async () => {
  const view = render(<AIChat onSettings={() => undefined} />);
  const first = await send('mon khub kharap');
  expect(first).toContain('Depression and exhaustion');
  expect(await send('8')).toContain('8 out of 10');

  store.items = [];
  view.rerender(<AIChat onSettings={() => undefined} />);
  expect(await send('mon khub kharap')).toBe(first);
});

it('regenerates the current step instead of moving on', async () => {
  render(<AIChat onSettings={() => undefined} />);
  await send('I feel sad');
  const step = await send('8');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
  });
  const again = (store.items[store.items.length - 1] as Saved).content;
  expect(again).not.toBe(step);
  expect(again).toContain('8 out of 10');
});

it('continues the exercise when the free models are down', async () => {
  localStorage.setItem('psw_keyless_model', 'llm7:gemma4:31b');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 500 })),
  );
  store.items = [];
  render(<AIChat onSettings={() => undefined} />);
  expect(await send('আমার খুব ভয় লাগছে')).toContain('Anxious thoughts');
});

it('continues the exercise when the browser is offline', async () => {
  localStorage.setItem('psw_keyless_model', 'llm7:gemma4:31b');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const fetched = vi.fn();
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  vi.stubGlobal('fetch', fetched);
  try {
    render(<AIChat onSettings={() => undefined} />);
    expect(await send('mon khub kharap')).toContain('Depression and exhaustion');
    // Cloud sends need a few seconds between them.
    clock.mockReturnValue(start + 60_000);
    expect(await send('8')).toContain('8 out of 10');
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    online.mockRestore();
    clock.mockRestore();
  }
});

it('offline crisis reply is saved once, never double-stacked', async () => {
  render(<AIChat onSettings={() => undefined} />);
  const reply = await send('I want to die');
  expect(reply).toBe(CRISIS_REPLY.en);
  expect(reply.split('09612-119911')).toHaveLength(2);
  expect(reply.indexOf('999')).toBeLessThan(reply.indexOf('09612-119911'));
});
