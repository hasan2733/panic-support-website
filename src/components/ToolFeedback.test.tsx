import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import ToolFeedback from './ToolFeedback';
import LocalInsights from './LocalInsights';
import {
  addFeedback,
  clearFeedbackCache,
  readFeedback,
  recordToolUse,
} from '../lib/feedback';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { beforeAll } from 'vitest';

beforeAll(() => installFakeIndexedDb());
import { __resetActiveDataScopeForTests } from '../lib/dataStores';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

describe('ToolFeedback + LocalInsights (F34/F32)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    clearFeedbackCache(null);
    __resetActiveDataScopeForTests();
  });

  it('helpful mark is stored locally with honest copy', () => {
    render(<ToolFeedback tool="breathing" />);
    expect(screen.getByText('Was this helpful?')).toBeInTheDocument();
    expect(
      screen.getByText(/stays on this device — it is not sent anywhere/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Helpful' }));
    expect(screen.getByText(/saved on this device only/)).toBeInTheDocument();
    expect(readFeedback(null).state.entries).toHaveLength(1);
    expect(readFeedback(null).state.entries[0].rating).toBe('helpful');
  });

  it('skip dismisses without storing anything', () => {
    render(<ToolFeedback tool="grounding" />);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByText('Was this helpful?')).not.toBeInTheDocument();
    expect(readFeedback(null).state.entries).toEqual([]);
  });

  it('insights show on-device counts, consent off by default, delete clears', () => {
    recordToolUse('breathing', null);
    addFeedback('breathing', 'helpful', null, 1000);
    render(<LocalInsights />);
    expect(screen.getByText(/Opened 1 · Helpful 1/)).toBeInTheDocument();
    expect(
      screen.getByText(/admins and moderators cannot see it/),
    ).toBeInTheDocument();
    const toggle = screen.getByRole('switch');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete on-device insights' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(readFeedback(null).state.entries).toEqual([]);
    expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
  });
});
