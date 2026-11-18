import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CookieConsentService } from '../../services/cookie-consent/cookie-consent';
import { I18nService } from '../../services/i18n/i18n';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './footer.html',
  styleUrl: './footer.css'
})
export class Footer {
  readonly i18n = inject(I18nService);
  readonly consent = inject(CookieConsentService);
}
