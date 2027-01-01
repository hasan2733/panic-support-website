import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AboutPage from './AboutPage';
import { isAboutLocation } from '../lib/aboutRoute';
import { APP_VERSION } from '../lib/appVersion';

describe('AboutPage (guest accessible)', () => {
  it('renders story, mission and contributors without login', () => {
    render(<AboutPage onExit={vi.fn()} />);
    expect(screen.getByRole('heading', { name: /3 a\.m\. fear/i })).toBeInTheDocument();
    expect(screen.getByText(/beef and khichuri/i)).toBeInTheDocument();
    expect(screen.getByText(/Nobody should face a panic attack/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Akanksha Gupta/i })).toHaveAttribute(
      'href',
      'https://github.com/AkankshaakGupta',
    );
    expect(screen.getByText(/not a substitute for professional care/i)).toBeInTheDocument();
    expect(screen.getByText(/call 999 first \(free, 24\/7\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Kaan Pete Roi 09612-119911/)).toBeInTheDocument();
    expect(screen.getByText(`Version ${APP_VERSION}`)).toBeInTheDocument();
  });

  it('renders the accessibility statement and contributor detail link', () => {
    render(<AboutPage onExit={vi.fn()} />);
    expect(screen.getByRole('heading', { name: /Accessibility statement/i })).toBeInTheDocument();
    expect(screen.getByText(/not a claim of full WCAG conformance/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /contributor accessibility checks/i }),
    ).toHaveAttribute(
      'href',
      'https://github.com/hasan2733/panic-support-website/blob/main/docs/ACCESSIBILITY_CI.md',
    );
  });

  it('primary CTAs use the AA-contrast accent pairing and 44px targets', () => {
    render(<AboutPage onExit={vi.fn()} />);
    // bg-glow-500 + text-white was 3.03:1; bg-glow-400 + text-on-accent is
    // >=5.06:1 in every theme (PrimaryButton pairing in ui.tsx).
    for (const cta of [
      screen.getByRole('link', { name: /Contribute code/i }),
      screen.getByRole('button', { name: /Open your calm space/i }),
    ]) {
      expect(cta.className).toContain('bg-glow-400');
      expect(cta.className).toContain('text-on-accent');
      expect(cta.className).not.toContain('bg-glow-500');
      expect(cta.className).not.toContain('text-white');
    }
    expect(screen.getByRole('link', { name: /Contribute code/i }).className).toContain('min-h-11');
    // Contributor chips and the discussion link are anchors, so the global
    // button min-height does not cover them; they carry min-h-11 themselves.
    expect(screen.getByRole('link', { name: /Akanksha Gupta/i }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: /GitHub discussion #177/i }).className).toContain(
      'min-h-11',
    );
  });

  it('gives every rendered image explicit width/height (#286)', () => {
    const { container } = render(<AboutPage onExit={vi.fn()} />);
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(img.getAttribute('width')).toBeTruthy();
      expect(img.getAttribute('height')).toBeTruthy();
    }
    // Hero logo is LogoMark xl (80px); contributor avatars are 24px.
    const logo = imgs.find((img) => img.getAttribute('src') === '/icon-192.png');
    expect(logo).toHaveAttribute('width', '80');
    expect(logo).toHaveAttribute('height', '80');
    const avatars = imgs.filter((img) => img !== logo);
    expect(avatars.length).toBeGreaterThan(0);
    for (const avatar of avatars) {
      expect(avatar).toHaveAttribute('width', '24');
      expect(avatar).toHaveAttribute('height', '24');
    }
  });

  it('matches /about and #/about routes only', () => {
    expect(isAboutLocation({ pathname: '/about', hash: '' })).toBe(true);
    expect(isAboutLocation({ pathname: '/', hash: '#/about' })).toBe(true);
    expect(isAboutLocation({ pathname: '/', hash: '' })).toBe(false);
    expect(isAboutLocation({ pathname: '/admin', hash: '' })).toBe(false);
  });
});

import AppFooter from './AppFooter';

describe('AppFooter (all pages)', () => {
  it('shows About, contact links and maker credit', () => {
    render(<AppFooter />);
    expect(screen.getByRole('link', { name: /About this app/i })).toHaveAttribute('href', '/about');
    expect(screen.getByRole('link', { name: /Help centre/i })).toHaveAttribute('href', '/help');
    expect(screen.getByRole('link', { name: /GitHub \(opens in a new tab\)/ })).toHaveAttribute(
      'href',
      'https://github.com/hasan2733/panic-support-website',
    );
    expect(screen.getByRole('link', { name: /Abid Hasan \(opens in a new tab\)/ })).toHaveAttribute(
      'href',
      'https://abidhasan27.me',
    );
    expect(screen.getByText(/Built with ❤️ by/i)).toBeInTheDocument();
  });
});

describe('offline Calm-space help text (#437)', () => {
  it('EN explains offline Calm space honestly', () => {
    render(<AboutPage onExit={vi.fn()} />);
    expect(screen.getByText('Offline Calm space')).toBeInTheDocument();
    expect(screen.getByText(/keeps working offline/)).toBeInTheDocument();
    expect(screen.getByText(/Syncing waits until you are back online/)).toBeInTheDocument();
  });
});
