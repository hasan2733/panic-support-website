/**
 * Trusted relatives & friends contacts (phone, WhatsApp, SMS, email).
 * Stored locally per user and synced privately under
 * `users/{uid}/settings/trustedContacts` so phone and desktop stay aligned.
 */
import type { TrustedContact } from '../types';
import { getUserDoc, setUserDoc } from './db';

const CONTACTS_STORAGE_PREFIX = 'psw_trusted_contacts_';
const LEGACY_EMAIL_STORAGE_PREFIX = 'psw_emergency_contacts_';

export function parseLegacyContactsText(value: string): TrustedContact[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const named = line.match(/^(.*?)\s*<([^<>]+)>$/);
      const email = named ? named[2].trim() : line;
      const name = named ? named[1].trim() || email : email;
      return {
        id: `legacy-${index}-${email}`,
        name,
        email,
      };
    })
    .filter((c) => Boolean(c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)));
}

export function readLocalTrustedContacts(uid: string | null): TrustedContact[] {
  const key = `${CONTACTS_STORAGE_PREFIX}${uid ?? 'guest'}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (c): c is TrustedContact =>
            Boolean(c && typeof c === 'object' && typeof (c as TrustedContact).name === 'string'),
        );
      }
    }
    const legacy = localStorage.getItem(`${LEGACY_EMAIL_STORAGE_PREFIX}${uid ?? 'guest'}`);
    if (legacy) return parseLegacyContactsText(legacy);
  } catch {
    /* ignore storage errors */
  }
  return [];
}

export function writeLocalTrustedContacts(uid: string | null, contacts: TrustedContact[]) {
  const key = `${CONTACTS_STORAGE_PREFIX}${uid ?? 'guest'}`;
  try {
    localStorage.setItem(key, JSON.stringify(contacts));
    const emailLines = contacts
      .filter((c) => c.email)
      .map((c) => (c.name ? `${c.name} <${c.email}>` : c.email!))
      .join('\n');
    localStorage.setItem(`${LEGACY_EMAIL_STORAGE_PREFIX}${uid ?? 'guest'}`, emailLines);
    window.dispatchEvent(new Event('psw-contacts-changed'));
  } catch {
    /* ignore storage errors */
  }
}

export async function loadTrustedContacts(uid: string | null): Promise<TrustedContact[]> {
  const local = readLocalTrustedContacts(uid);
  if (!uid) return local;
  try {
    const remote = await getUserDoc<{ contacts?: TrustedContact[] }>(
      uid,
      'settings',
      'trustedContacts',
    );
    if (remote && Array.isArray(remote.contacts)) {
      writeLocalTrustedContacts(uid, remote.contacts);
      return remote.contacts;
    }
    // Migrate local-only legacy contacts into account sync once found.
    if (local.length > 0) {
      await setUserDoc(uid, 'settings', 'trustedContacts', {
        contacts: local,
        updatedAt: Date.now(),
      });
    }
  } catch {
    /* fall back to local cache offline */
  }
  return local;
}

export async function saveTrustedContacts(
  uid: string | null,
  contacts: TrustedContact[],
): Promise<void> {
  writeLocalTrustedContacts(uid, contacts);
  if (!uid) return;
  await setUserDoc(uid, 'settings', 'trustedContacts', {
    contacts,
    updatedAt: Date.now(),
  });
}

export function cleanTelNumber(phone?: string): string {
  if (!phone) return '';
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
  return cleaned.replace(/\D/g, '').length >= 5 ? cleaned : '';
}

export function cleanWhatsAppDigits(phone?: string): string {
  const tel = cleanTelNumber(phone);
  return tel.replace(/\D/g, '');
}

export function buildSupportMessage({
  senderName,
  templateLabel,
  symptoms,
  note,
  location,
}: {
  senderName: string;
  templateLabel: string;
  symptoms: string[];
  note: string;
  location?: { latitude: number; longitude: number; accuracy: number } | null;
}): string {
  const lines = [
    `${senderName} reached out (${templateLabel}).`,
    `Time: ${new Date().toLocaleString()}`,
  ];
  if (symptoms.length > 0) {
    lines.push(`What I'm feeling: ${symptoms.join(', ')}`);
  }
  if (note.trim()) {
    lines.push(`Message: ${note.trim()}`);
  }
  if (location) {
    lines.push(
      `Location (~${Math.round(location.accuracy)}m): https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`,
    );
  }
  lines.push('', 'Please call or message me when you see this.');
  return lines.join('\n');
}
