import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CookieConsentService } from '../../services/cookie-consent/cookie-consent';
import { I18nService } from '../../services/i18n/i18n';

@Component({
  selector: 'app-cookie-banner',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './cookie-banner.html',
  styleUrl: './cookie-banner.css'
})
export class CookieBanner {
  readonly consent = inject(CookieConsentService);
  readonly i18n = inject(I18nService);

  /** Banner is visible until a choice is made, or when the user reopens it. */
  readonly visible = computed(() => !this.consent.decided() || this.consent.panelOpen());
  readonly showDetails = signal(false);
  readonly prefs = signal(false);
  readonly analytics = signal(false);

  constructor() {
    // Reopening from the footer jumps straight to the details, pre-filled with current choices.
    effect(() => {
      if (this.consent.panelOpen()) {
        this.prefs.set(this.consent.preferences());
        this.analytics.set(this.consent.analytics());
        this.showDetails.set(true);
      }
    });
  }

  acceptAll(): void {
    this.consent.acceptAll();
    this.i18n.persistLang();
    this.showDetails.set(false);
  }

  rejectAll(): void {
    this.consent.rejectAll();
    this.showDetails.set(false);
  }

  saveChoices(): void {
    this.consent.save({ preferences: this.prefs(), analytics: this.analytics() });
    this.i18n.persistLang();
    this.showDetails.set(false);
  }
}
