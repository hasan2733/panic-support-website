/** Lightweight line icons — calmer than emoji, consistent stroke. */
export function Icon({
  children,
  className = 'w-5 h-5',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconHome({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
    </Icon>
  );
}

export function IconJournal({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M7 3.5h9.5A1.5 1.5 0 0 1 18 5v14a1.5 1.5 0 0 1-1.5 1.5H7A2.5 2.5 0 0 1 4.5 18V6A2.5 2.5 0 0 1 7 3.5z" />
      <path d="M8 8h7M8 12h7M8 16h4" />
    </Icon>
  );
}

export function IconLeaf({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M5 19c8-1 13-8 14-15-7 1-14 6-14 15z" />
      <path d="M5 19c3-5 8-9 14-11" />
    </Icon>
  );
}

/** Open book — Learn. Deliberately unlike the closed, lined Notes journal. */
export function IconBook({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 6.2C10.2 4.8 7.8 4.2 4 4.2v13.6c3.8 0 6.2.6 8 2 1.8-1.4 4.2-2 8-2V4.2c-3.8 0-6.2.6-8 2z" />
      <path d="M12 6.2v13.6" />
    </Icon>
  );
}

export function IconChat({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M5 17.5 3.5 21l3.8-1.4A8.5 8.5 0 1 0 5 17.5z" />
      <circle cx="8.6" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12.2" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.8" cy="12" r="1.15" fill="currentColor" stroke="none" />
    </Icon>
  );
}

/** Calendar with a tick — Daily check-in (Practice keeps the leaf). */
export function IconCalendarCheck({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="4" y="5.5" width="16" height="15" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      <path d="m9.2 15.4 2.1 2.1 3.6-4" />
    </Icon>
  );
}

/** Map pin with a cross — Nearby hospitals (not a globe). */
export function IconHospitalPin({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4.3a6.5 6.5 0 0 1 6.5 6.5C18.5 15.6 12 21 12 21z" />
      <path d="M12 8.2v5.2M9.4 10.8h5.2" />
    </Icon>
  );
}

/** Adjustment sliders — Settings (the old gear read as a sun). */
export function IconSliders({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 7h8.5M17.5 7H20" />
      <circle cx="15" cy="7" r="2.2" />
      <path d="M4 12h2.5M11.5 12H20" />
      <circle cx="9" cy="12" r="2.2" />
      <path d="M4 17h10.5M19.5 17H20" />
      <circle cx="17" cy="17" r="2.2" />
    </Icon>
  );
}

export function IconMore({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </Icon>
  );
}

/** Episode tracker — axis plus solid-feeling bars, readable at nav size. */
export function IconChart({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 4v15.5A.5.5 0 0 0 4.5 20H20" />
      <rect x="7.2" y="11.5" width="3" height="6.5" rx="1" />
      <rect x="12" y="7" width="3" height="11" rx="1" />
      <rect x="16.8" y="9.5" width="3" height="8.5" rx="1" />
    </Icon>
  );
}

/**
 * Faith corner — two cupped palms holding a small heart. Inclusive on
 * purpose: no crescent, no droplet (the old glyph read as a water drop).
 */
export function IconHands({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 9.4c-.6-1.1-2.1-1.4-2.9-.5-.7.8-.4 1.9.4 2.6l2.5 2.2 2.5-2.2c.8-.7 1.1-1.8.4-2.6-.8-.9-2.3-.6-2.9.5z" />
      <path d="m3.8 13.2 3-3.1M20.2 13.2l-3-3.1" />
      <path d="M3.8 13.2c.7 4 4 6.8 8.2 6.8s7.5-2.8 8.2-6.8" />
      <path d="M7.2 14.6c1 2.2 2.7 3.4 4.8 3.4s3.8-1.2 4.8-3.4" />
    </Icon>
  );
}

/**
 * @deprecated Settings now uses {@link IconSliders}; this alias keeps any
 * not-yet-migrated surface (e.g. Dashboard cards) on the new glyph instead
 * of the old sun-like gear. Prefer IconSliders in new code.
 */
export function IconGear({ className }: { className?: string }) {
  return <IconSliders className={className} />;
}

export function IconSpark({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 3.5 13.6 9 19 10.5 13.6 12 12 17.5 10.4 12 5 10.5 10.4 9z" />
    </Icon>
  );
}

export function IconHelp({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 16.2v.4" />
      <path d="M9.6 9.4a2.4 2.4 0 1 1 3.7 2c-.8.5-1.3 1-1.3 2v.3" />
    </Icon>
  );
}

export function IconClose({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

export function IconSend({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 12 20 5l-6.5 14-2.2-6.3z" />
    </Icon>
  );
}

/** A single checkmark — used to show a user message has been sent. */
export function IconSent({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M5 12.5l4 4L19 7" />
    </svg>
  );
}

export function IconCheck({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M5 12.5 10 17l9-10" />
    </Icon>
  );
}

export function IconWave({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M3 14c2.5-4 5-4 7.5 0s5 4 7.5 0 5-4 7.5 0" />
    </Icon>
  );
}

export function IconGround({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.8 3.6 5.6 3.6 8.5S14.4 17.7 12 20.5C9.6 17.7 8.4 14.9 8.4 12S9.6 6.3 12 3.5z" />
    </Icon>
  );
}

export function IconHeart({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 19s-6.5-4.2-8.2-7.6C2.4 8.8 4 6 6.8 6c1.6 0 3 1 3.7 2.4C11.2 7 12.6 6 14.2 6c2.8 0 4.4 2.8 3 5.4C18.5 14.8 12 19 12 19z" />
    </Icon>
  );
}

export function IconKey({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="8" cy="12" r="3.5" />
      <path d="M11.5 12H20v2.5M16.5 12v2.5" />
    </Icon>
  );
}

export function IconStar({
  className,
  filled,
}: {
  className?: string;
  filled?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? 'w-5 h-5'}
      aria-hidden
    >
      <path d="M12 3.8 14.2 9l5.6.5-4.2 3.7 1.3 5.5L12 16.4 7.1 18.7l1.3-5.5L4.2 9.5 9.8 9z" />
    </svg>
  );
}

export function IconHeadphones({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 12v2a3 3 0 0 0 3 3v-5M17 12v2a3 3 0 0 0 3 3v-5" />
      <path d="M12 2C8 2 5 5 5 8v4a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8c0-3-3-6-7-6z" />
    </Icon>
  );
}

/** A gentle face used by the one-tap mood check-in. */
export function IconMood({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 14.5c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2" />
      <path d="M9.3 9.5h.01M14.7 9.5h.01" />
    </Icon>
  );
}

/** Magnifier used by the technique search field. */
export function IconSearch({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </Icon>
  );
}

/** Microphone for opt-in push-to-talk voice input in the AI chat. */
export function IconMic({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </Icon>
  );
}

/** Speaker for optional spoken AI replies. */
export function IconSpeaker({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 10v4h3.5L12 18V6l-4.5 4H4z" />
      <path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10" />
    </Icon>
  );
}

/** Capsule — Medicine & routine reminders. */
export function IconPill({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z" />
      <path d="m8.5 8.5 7 7" />
    </Icon>
  );
}

/** Sidebar panel toggle (replaces the old "(=)" placeholder glyph). */
export function IconPanelLeft({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.5 4.5v15" />
    </Icon>
  );
}

/** Sun — switch to a light (day) theme from the header. */
export function IconSun({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5 5l1.6 1.6M17.4 17.4 19 19M19 5l-1.6 1.6M6.6 17.4 5 19" />
    </Icon>
  );
}

/** Moon — switch to a dark (night) theme from the header. */
export function IconMoon({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />
    </Icon>
  );
}

/** Telephone handset — emergency quick call. */
export function IconPhone({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M5 4h4l1.5 4.5L8 10a12 12 0 0 0 6 6l1.5-2.5L20 15v4a2 2 0 0 1-2.2 2A17 17 0 0 1 3 6.2 2 2 0 0 1 5 4z" />
    </Icon>
  );
}

/** Circled i — collapsed chat privacy / model info. */
export function IconInfo({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.6v.4" />
    </Icon>
  );
}

/** Trash can — clear chat history. */
export function IconTrash({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4.5 6.5h15M9.5 6V4.5A1.5 1.5 0 0 1 11 3h2a1.5 1.5 0 0 1 1.5 1.5V6M6.5 6.5l1 13a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-13M10 10.5v6M14 10.5v6" />
    </Icon>
  );
}

/** Speech bubble with lines — emergency quick message. */
export function IconMessage({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9A1.5 1.5 0 0 1 18.5 16H9l-5 4z" />
      <path d="M7.5 8.5h9M7.5 11.5h6" />
    </Icon>
  );
}

/** Chevron right — subtle "more" affordance. */
/** Two people — community. */
export function IconUsers({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
      <path d="M15.5 5.4a3.2 3.2 0 0 1 0 5.9M17.8 15.3c1.6.7 2.5 2.1 2.8 4.2" />
    </Icon>
  );
}

export function IconChevronRight({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="m9 5 7 7-7 7" />
    </Icon>
  );
}
