import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from './ErrorBoundary';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

function Boom(): never {
  throw new Error('boom');
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  it('offers reload plus a calm-space recovery path in English', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(
      screen.getByRole('button', { name: 'Reload app' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open calm space' }));
    expect(
      screen.getByText(/Breathe in gently for 4 seconds/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
  });

  it('try again remounts children without reload; non-Error throws are safe', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;
    function Flaky() {
      if (shouldThrow) throw 'string failure';
      return <p>recovered</p>;
    }
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    shouldThrow = false;
    fireEvent.click(
      screen.getByRole('button', { name: 'Try again without reloading' }),
    );
    expect(screen.getByText('recovered')).toBeInTheDocument();
  });

  it('renders in Bangla when Bangla is the stored language', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(
      screen.getByRole('button', { name: 'অ্যাপ আবার লোড করুন' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'শান্ত জায়গা খুলুন' }));
    expect(screen.getByRole('link', { name: /999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    expect(screen.queryByText('Reload app')).not.toBeInTheDocument();
  });
});
