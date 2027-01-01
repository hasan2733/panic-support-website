import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReaderSection } from '../data/learning';
import LearningDiagram from './LearningDiagram';

const section: ReaderSection = {
  id: 'alarm-system',
  titleEn: 'Alarm system',
  titleBn: 'অ্যালার্ম ব্যবস্থা',
  paragraphsEn: ['The body alarm can ring loudly.'],
  paragraphsBn: ['শরীরের অ্যালার্ম জোরে বাজতে পারে।'],
};

describe('LearningDiagram accessibility', () => {
  it.each([
    ['en', 'The body alarm', 'The alarm can ring at full volume'],
    ['bn', 'শরীরের অ্যালার্ম', 'বিপদ ছাড়াও অ্যালার্ম বাজতে পারে'],
  ] as const)(
    'keeps title, ordered steps and caption reachable in %s',
    (lang, title, caption) => {
      render(
        <LearningDiagram docId="cci-panic" section={section} lang={lang} />,
      );

      const figure = screen.getByRole('figure');
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(within(figure).getByRole('list')).toBeInTheDocument();
      expect(figure).toHaveTextContent(caption);
      expect(figure).not.toHaveAttribute('role', 'img');
      expect(figure).toHaveAttribute('aria-labelledby');
      expect(figure).toHaveAttribute('aria-describedby');
    },
  );
});
