import { describe, expect, it } from 'vitest';
import { formatDocumentTitle, screenTitleKey } from './screenTitle';
import { translate } from '../i18n/LanguageContext';

const base = { about: false, panic: false, tab: 'home', moreView: null } as const;

describe('screenTitleKey', () => {
  it('leaves the dashboard on the base title', () => {
    expect(screenTitleKey(base)).toBeNull();
  });

  it('names each bottom-bar screen', () => {
    expect(screenTitleKey({ ...base, tab: 'journal' })).toBe('nav.notes');
    expect(screenTitleKey({ ...base, tab: 'practice' })).toBe('nav.practice');
    expect(screenTitleKey({ ...base, tab: 'learn' })).toBe('nav.learn');
    expect(screenTitleKey({ ...base, tab: 'chat' })).toBe('nav.chat');
  });

  it('names the screens opened from More, ahead of the More tab itself', () => {
    expect(screenTitleKey({ ...base, tab: 'more', moreView: 'episodes' })).toBe('nav.episodes');
    expect(screenTitleKey({ ...base, tab: 'more', moreView: 'faith' })).toBe('nav.faith');
    expect(screenTitleKey({ ...base, tab: 'more', moreView: 'routine' })).toBe('nav.routine');
    expect(screenTitleKey({ ...base, tab: 'more', moreView: 'settings' })).toBe('nav.settings');
    expect(screenTitleKey({ ...base, tab: 'more', moreView: 'emergency-map' })).toBe('nav.hospitals');
  });

  it('titles Panic Mode over whatever is behind it', () => {
    expect(screenTitleKey({ ...base, tab: 'chat', panic: true })).toBe('title.panic');
  });

  it('titles the guest about page', () => {
    expect(screenTitleKey({ ...base, about: true })).toBe('title.about');
  });

  it('only returns keys that have English and Bangla strings', () => {
    const states = [
      { ...base, about: true },
      { ...base, panic: true },
      ...(['journal', 'practice', 'learn', 'chat', 'more'] as const).map((tab) => ({ ...base, tab })),
      ...(['episodes', 'faith', 'settings', 'emergency-map', 'routine'] as const).map((moreView) => ({ ...base, tab: 'more' as const, moreView })),
    ];
    for (const state of states) {
      const key = screenTitleKey(state)!;
      expect(translate('en', key), key).not.toBe(key);
      expect(translate('bn', key), key).not.toBe(key);
      expect(translate('bn', key), key).not.toBe(translate('en', key));
    }
  });
});

describe('formatDocumentTitle', () => {
  it('uses the base title when there is no screen name', () => {
    expect(formatDocumentTitle(null, 'Panic Support — My Recovery Space')).toBe('Panic Support — My Recovery Space');
  });

  it('appends the app name to a screen name', () => {
    expect(formatDocumentTitle('Chat', 'base')).toBe('Chat · Panic Support');
  });
});
