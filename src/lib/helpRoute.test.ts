import { describe, expect, it } from 'vitest';
import { isHelpLocation } from './helpRoute';

describe('help route', () => {
  it('accepts /help and #/help but not unrelated routes', () => {
    expect(isHelpLocation({ pathname: '/help', hash: '' })).toBe(true);
    expect(isHelpLocation({ pathname: '/', hash: '#/help' })).toBe(true);
    expect(isHelpLocation({ pathname: '/about', hash: '' })).toBe(false);
    expect(isHelpLocation({ pathname: '/', hash: '' })).toBe(false);
  });
});
