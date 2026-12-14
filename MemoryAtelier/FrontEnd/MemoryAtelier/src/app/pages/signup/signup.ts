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
  selector: 'app-signup',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PasswordField],
  templateUrl: './signup.html',
  styleUrl: './signup.css'
})
export class Signup implements OnDestroy {
  name = '';
  email = '';
  password = '';
  confirmPassword = '';
  code = '';
  // email -> code -> details (name, password, confirmation)
  step = signal<'email' | 'code' | 'details'>('email');
  cooldown = signal(0);
  info = signal('');
  private verificationToken = '';
  private timer: ReturnType<typeof setInterval> | null = null;
  phone = '';
  birthDate = '';
  error = signal('');
  loading = signal(false);

  readonly returnUrl: string | null;

  constructor(private authService: AuthService, private router: Router, private route: ActivatedRoute, private cart: CartService, public i18n: I18nService, seo: SeoService) {
    const raw = this.route.snapshot.queryParamMap.get('returnUrl');
    this.returnUrl = raw ? safeReturnUrl(raw, '') || null : null;
    seo.update({ title: 'Регистрация | Memory Atelier', description: 'Създайте акаунт в Memory Atelier.', path: '/signup', noindex: true });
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

  private codeError(err: any): string {
    const msg: string = err?.error?.message ?? '';
    if (/already in use/i.test(msg)) return this.i18n.t('signup.errEmailUsed');
    if (/wait a minute/i.test(msg) || err?.status === 429) return this.i18n.t('otp.errWait');
    return this.i18n.t('otp.errSend');
  }

  sendCode(isResend = false) {
    this.error.set('');
    this.info.set('');
    const email = this.email.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      this.error.set(this.i18n.t('signup.errEmail'));
      return;
    }
    this.email = email;
    this.loading.set(true);
    this.authService.sendSignupCode(email).subscribe({
      next: () => {
        this.loading.set(false);
        this.step.set('code');
        this.code = '';
        if (isResend) this.info.set(this.i18n.t('otp.resent'));
        this.startCooldown();
      },
      error: err => {
        this.loading.set(false);
        this.error.set(this.codeError(err));
      }
    });
  }

  verifyCode() {
    this.error.set('');
    this.info.set('');
    if (!/^\d{6}$/.test(this.code.trim())) {
      this.error.set(this.i18n.t('otp.errLength'));
      return;
    }
    this.loading.set(true);
    this.authService.verifySignupCode(this.email, this.code.trim()).subscribe({
      next: res => {
        this.verificationToken = res.verificationToken;
        this.loading.set(false);
        this.step.set('details');
      },
      error: () => {
        this.loading.set(false);
        this.error.set(this.i18n.t('otp.errInvalid'));
      }
    });
  }

  changeEmail() {
    this.step.set('email');
    this.code = '';
    this.verificationToken = '';
    this.error.set('');
    this.info.set('');
  }

  submit() {
    this.error.set('');

    if (!this.name.trim() || !this.password) {
      this.error.set(this.i18n.t('signup.errNameRequired'));
      return;
    }

    if (this.password !== this.confirmPassword) {
      this.error.set(this.i18n.t('signup.errPasswordsMismatch'));
      return;
    }

    if (this.password.length < 6) {
      this.error.set(this.i18n.t('signup.errPasswordTooShort'));
      return;
    }

    this.loading.set(true);
    this.authService.register({
      name: this.name,
      email: this.email,
      password: this.password,
      phoneNumber: this.phone || undefined,
      birthDate: this.birthDate ? new Date(this.birthDate) : undefined,
      verificationToken: this.verificationToken
    }).subscribe({
      next: () => this.cart.mergeGuestCart().subscribe(() => this.router.navigateByUrl(this.returnUrl ?? '/')),
      error: (err) => {
        const expired = /verification expired/i.test(err.error?.message ?? '');
        if (expired) { this.step.set('email'); this.verificationToken = ''; }
        this.error.set(expired ? this.i18n.t('signup.errExpired') : (err.error?.message || this.i18n.t('signup.errGeneric')));
        this.loading.set(false);
      }
    });
  }
}