import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EpisodeReflectionFlow from './EpisodeReflectionFlow';

vi.mock('../i18n/LanguageContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../i18n/LanguageContext')>();
  return {
    ...actual,
    useLanguage: () => ({
      language: 'en',
      setLanguage: () => {},
      t: (
        k: Parameters<typeof actual.translate>[1],
        vars?: Record<string, string | number>,
      ) => actual.translate('en', k, vars),
      tr: (en: string) => en,
    }),
  };
});

const SYMPTOMS = [
  'Racing or pounding heart',
  'Shortness of breath',
  'Trembling or shaking',
];

function renderFlow(onComplete = vi.fn()) {
  render(
    <EpisodeReflectionFlow
      symptoms={SYMPTOMS}
      symptomOptions={SYMPTOMS}
      symptomLabel={(s) => s}
      context="On the bus"
      afterwards=""
      onComplete={onComplete}
      onCancel={() => {}}
    />,
  );
  return onComplete;
}

describe('EpisodeReflectionFlow', () => {
  it('few taps to a panic-like reflection with feared-vs-happened recap', () => {
    const onComplete = renderFlow();
    fireEvent.click(screen.getByRole('button', { name: 'Suddenly' }));
    fireEvent.click(screen.getByRole('button', { name: 'Within minutes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    // Symptoms prefilled from the form — nothing asked twice.
    expect(
      screen.getByRole('button', { name: 'Racing or pounding heart' }),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '10–30 minutes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'I feared losing control' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Crowd / transport' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sat / lay down' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'It faded on its own' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes, similar' }));
    fireEvent.change(
      screen.getByPlaceholderText(/I sat down, breathed slowly/),
      { target: { value: 'It faded. Nothing bad happened.' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'None of these' }));
    fireEvent.click(screen.getByRole('button', { name: 'See reflection' }));

    expect(
      screen.getByText(/consistent with a panic-like episode/),
    ).toBeInTheDocument();
    expect(screen.getByText(/not a diagnosis/)).toBeInTheDocument();
    expect(screen.getByText(/Feared vs\. happened/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add this to my log' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    const outcome = onComplete.mock.calls[0][0];
    expect(outcome.reflection.result).toBe('panic-like');
    expect(outcome.reflection.thoughts).toEqual(['control']);
    expect(outcome.suggestedClassification).toBe('yes');
    expect(outcome.afterwards).toBe('It faded. Nothing bad happened.');
  });

  it('red flag shows 999-first block and medical-first result', () => {
    const onComplete = renderFlow();
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Chest pain spreading to arm, jaw or back',
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      /medical checking first/,
    );
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    fireEvent.click(screen.getByRole('button', { name: 'See reflection' }));
    expect(
      screen.getByText('Please get medical checking first'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add this to my log' }));
    const outcome = onComplete.mock.calls[0][0];
    expect(outcome.reflection.result).toBe('medical-first');
    // Never suggests labelling a red-flag episode as panic.
    expect(outcome.suggestedClassification).toBe('unsure');
  });

  it('skipping everything stays unclear, never panic-like', () => {
    const onComplete = renderFlow();
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'See reflection' }));
    expect(screen.getByText(/still unclear/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add this to my log' }));
    expect(onComplete.mock.calls[0][0].reflection.result).toBe('unclear');
  });
});
