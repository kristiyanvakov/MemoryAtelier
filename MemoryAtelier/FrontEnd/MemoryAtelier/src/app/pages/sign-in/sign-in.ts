import { Component, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth/auth';
import { CartService } from '../../services/cartService/cartService';
import { safeReturnUrl } from '../../services/auth/return-url';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';
import { PasswordField } from '../../shared/password-field/password-field';

@Component({
  selector: 'app-sign-in',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PasswordField],
  templateUrl: './sign-in.html',
  styleUrl: './sign-in.css'
})
export class SignIn implements OnDestroy {
  email = '';
  password = '';
  code = '';
  // 'credentials' first; 'code' when the server asks for an email code after a long absence
  step = signal<'credentials' | 'code'>('credentials');
  cooldown = signal(0);
  info = signal('');
  private timer: ReturnType<typeof setInterval> | null = null;
  error = signal('');
  loading = signal(false);
  sessionExpired = signal(false);
  // Къде да върнем клиента след вход (напр. /checkout или продукт) — вж. authGuard
  readonly returnUrl: string | null;

  constructor(private authService: AuthService, private router: Router, private route: ActivatedRoute, private cart: CartService, public i18n: I18nService, seo: SeoService) {
    const raw = this.route.snapshot.queryParamMap.get('returnUrl');
    this.returnUrl = raw ? safeReturnUrl(raw, '') || null : null;
    seo.update({ title: 'Вход | Memory Atelier', description: 'Влезте в своя акаунт в Memory Atelier.', path: '/sign-in', noindex: true });

    // Еднократно "изяждаме" флага от AuthService, за да не се показва пак при следваща визита.
    if (this.authService.sessionExpired()) {
      this.sessionExpired.set(true);
      this.authService.sessionExpired.set(false);
    }
  }

  goHome() { this.router.navigate(['/home']); }

  ngOnDestroy() { this.stopTimer(); }

  private stopTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  private startCooldown(seconds = 60) {
    this.stopTimer();
    this.cooldown.set(seconds);
    this.timer = setInterval(() => {
      this.cooldown.update(v => v - 1);
      if (this.cooldown() <= 0) this.stopTimer();
    }, 1000);
  }

  private finish() {
    // количката, събрана като гост, се прехвърля в акаунта, преди да върнем клиента към избраното
    this.cart.mergeGuestCart().subscribe(() => this.router.navigateByUrl(this.returnUrl ?? '/'));
  }

  submit() {
    this.error.set('');
    this.info.set('');
    if (this.step() === 'code' && !/^\d{6}$/.test(this.code.trim())) {
      this.error.set(this.i18n.t('otp.errLength'));
      return;
    }
    this.loading.set(true);
    const code = this.step() === 'code' ? this.code.trim() : undefined;
    this.authService.login({ email: this.email, password: this.password, code }).subscribe({
      next: res => {
        if ('codeRequired' in res) {
          this.step.set('code');
          this.code = '';
          this.loading.set(false);
          this.startCooldown();
          return;
        }
        this.finish();
      },
      error: () => {
        this.error.set(this.step() === 'code' ? this.i18n.t('otp.errInvalid') : this.i18n.t('signin.error'));
        this.loading.set(false);
      }
    });
  }

  resend() {
    if (this.cooldown() > 0 || this.loading()) return;
    this.error.set('');
    this.loading.set(true);
    // Logging in again without a code makes the server send a fresh one.
    this.authService.login({ email: this.email, password: this.password }).subscribe({
      next: () => { this.loading.set(false); this.code = ''; this.info.set(this.i18n.t('otp.resent')); this.startCooldown(); },
      error: () => { this.loading.set(false); this.error.set(this.i18n.t('otp.errSend')); }
    });
  }

  back() { this.step.set('credentials'); this.code = ''; this.error.set(''); this.info.set(''); this.password = ''; }
}
