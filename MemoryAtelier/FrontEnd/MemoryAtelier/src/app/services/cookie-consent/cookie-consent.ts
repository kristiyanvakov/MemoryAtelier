import { Injectable, signal, computed } from '@angular/core';

export type ConsentCategory = 'necessary' | 'preferences' | 'analytics';

export interface ConsentPrefs {
  preferences: boolean;
  analytics: boolean;
}

interface StoredConsent extends ConsentPrefs {
  v: number;
  necessary: true;
  ts: number;
}

export const CONSENT_COOKIE = 'ma_consent';
export const LANG_COOKIE = 'ma_lang';
const CONSENT_VERSION = 1;
const CONSENT_DAYS = 180;
const LEGACY_ACK_KEY = 'cookie_consent_ack';

/** Reads a cookie by name. Returns null on the server or when it is missing. */
export function readCookie(name: string): string | null {
  try {
    const pair = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
    return pair ? decodeURIComponent(pair.substring(name.length + 1)) : null;
  } catch {
    return null;
  }
}

export function writeCookie(name: string, value: string, days: number): void {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
      `${name}=${encodeURIComponent(value)}; Max-Age=${days * 86400}; Path=/; SameSite=Lax${secure}`;
  } catch {
    /* no DOM or cookies blocked */
  }
}

export function deleteCookie(name: string): void {
  try {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
  } catch {
    /* no DOM */
  }
}

@Injectable({ providedIn: 'root' })
export class CookieConsentService {
  private readonly stored = signal<StoredConsent | null>(this.readStored());
  /** True while the banner / preferences panel is explicitly reopened by the user. */
  readonly panelOpen = signal(false);

  /** The user has made a choice (and it matches the current consent version). */
  readonly decided = computed(() => this.stored() !== null);
  readonly preferences = computed(() => this.stored()?.preferences ?? false);
  readonly analytics = computed(() => this.stored()?.analytics ?? false);

  constructor() {
    // The old one-button banner stored only an acknowledgement flag. It carried no
    // choice, so we drop it and ask again with the new, granular banner.
    try {
      localStorage.removeItem(LEGACY_ACK_KEY);
    } catch {
      /* localStorage unavailable */
    }
  }

  allowed(category: ConsentCategory): boolean {
    if (category === 'necessary') return true;
    return category === 'preferences' ? this.preferences() : this.analytics();
  }

  acceptAll(): void {
    this.save({ preferences: true, analytics: true });
  }

  rejectAll(): void {
    this.save({ preferences: false, analytics: false });
  }

  save(prefs: ConsentPrefs): void {
    const value: StoredConsent = {
      v: CONSENT_VERSION,
      necessary: true,
      preferences: prefs.preferences,
      analytics: prefs.analytics,
      ts: Date.now(),
    };
    writeCookie(CONSENT_COOKIE, JSON.stringify(value), CONSENT_DAYS);
    this.stored.set(value);
    this.panelOpen.set(false);

    // Withdrawing consent removes what the category had stored.
    if (!prefs.preferences) deleteCookie(LANG_COOKIE);
  }

  /** Opens the preferences panel again (footer / privacy page "Cookie settings"). */
  reopen(): void {
    this.panelOpen.set(true);
  }

  private readStored(): StoredConsent | null {
    const raw = readCookie(CONSENT_COOKIE);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredConsent;
      if (parsed?.v !== CONSENT_VERSION) return null;
      return {
        v: CONSENT_VERSION,
        necessary: true,
        preferences: !!parsed.preferences,
        analytics: !!parsed.analytics,
        ts: Number(parsed.ts) || 0,
      };
    } catch {
      return null;
    }
  }
}
