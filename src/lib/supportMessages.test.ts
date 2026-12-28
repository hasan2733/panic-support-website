import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUPPORT_MESSAGES,
  sanitizeSupportMessages,
  supportMessageLabel,
  supportMessageSubject,
  supportMessageText,
} from './supportMessages';

describe('sanitizeSupportMessages', () => {
  it('drops messages with empty or whitespace-only text', () => {
    const valid = { id: 'keep', label: 'Check in', text: 'Can we talk?' };

    expect(
      sanitizeSupportMessages([
        { id: 'empty', label: 'Empty', text: '' },
        valid,
        { id: 'blank', label: 'Blank', text: ' \t\n ' },
      ]),
    ).toEqual([valid]);
  });

  it('trims the label and text while preserving the existing id', () => {
    const messages = sanitizeSupportMessages([
      { id: 'm1', label: '  Check in  ', text: '\tCan we talk?\n' },
    ]);

    expect(messages).toEqual([
      { id: 'm1', label: 'Check in', text: 'Can we talk?' },
    ]);
  });

  it('numbers blank labels by position after empty messages are removed', () => {
    const messages = sanitizeSupportMessages([
      { id: 'm1', label: 'Skip', text: '' },
      { id: 'm2', label: '', text: 'Please call me.' },
      { id: 'm3', label: '   ', text: 'Can we talk?' },
    ]);

    expect(messages.map((message) => message.label)).toEqual([
      'Message 1',
      'Message 2',
    ]);
  });

  it('generates an id when the supplied id is empty', () => {
    const messages = sanitizeSupportMessages([
      { id: '', label: 'Check in', text: 'Can we talk?' },
    ]);

    expect(messages[0].id).toMatch(/^msg-\d+-0$/);
  });
});

describe('support message Bangla display', () => {
  it('defaults carry labelBn/textBn and stored EN is unchanged', () => {
    expect(DEFAULT_SUPPORT_MESSAGES[0].label).toBe('Panic wave');
    expect(supportMessageLabel(DEFAULT_SUPPORT_MESSAGES[0], 'bn')).toBe(
      'প্যানিকের ঢেউ',
    );
    expect(supportMessageText(DEFAULT_SUPPORT_MESSAGES[0], 'bn')).toContain(
      'প্যানিকের ঢেউ চলছে',
    );
    expect(supportMessageText(DEFAULT_SUPPORT_MESSAGES[0], 'en')).toContain(
      'panic wave',
    );
  });

  it('auto fallback label shows as বার্তা N in Bangla only', () => {
    const tpl = { id: 'm', label: 'Message 2', text: 'hi' };
    expect(supportMessageLabel(tpl, 'bn')).toBe('বার্তা 2');
    expect(supportMessageLabel(tpl, 'en')).toBe('Message 2');
    expect(
      supportMessageLabel({ id: 'x', label: 'Mine', text: 'hi' }, 'bn'),
    ).toBe('Mine');
  });

  it('email subject is shared by mailto and auto-email, EN/BN', () => {
    expect(supportMessageSubject('Panic wave', 'en')).toBe(
      'Please check on me now: Panic wave',
    );
    expect(
      supportMessageSubject(
        supportMessageLabel(DEFAULT_SUPPORT_MESSAGES[0], 'bn'),
        'bn',
      ),
    ).toBe('দয়া করে এখনই আমার খোঁজ নিন: প্যানিকের ঢেউ');
  });
});
