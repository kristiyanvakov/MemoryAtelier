import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, defer, forkJoin, map, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CartItem, FulfillmentChoice, Product } from '../auth/auth-types';
import { AuthService } from '../auth/auth';
import { ProductService } from '../product/product';

const GUEST_KEY = 'ma-guest-cart-v1';
const MAX_QTY = 999;

interface GuestLine {
  productId: string;
  quantity: number;
  fulfillmentChoice: FulfillmentChoice | null;
}

/**
 * Количка за влезли потребители (на сървъра) И за гости (localStorage).
 * Гостът запазва избраните продукти/количества при навигация и презареждане;
 * при вход/регистрация `mergeGuestCart()` ги прехвърля в акаунта му.
 * Всеки ред е по конкретен продукт (id) — вариантите са отделни продукти, така че се пази точният вариант.
 */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly API = `${environment.apiUrl}/cart`;
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly products = inject(ProductService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  cartCount = signal(0);
  /** Последно добавеният продукт — layout-ът го показва като съобщение "Добавено в количката". */
  lastAdded = signal<{ name: string; seq: number } | null>(null);
  private seq = 0;

  /** Извиква се в браузъра след hydration — задава бройката за badge-а (гост или влязъл). */
  init(): void {
    if (!this.isBrowser) return;
    if (this.auth.isLoggedIn()) this.getCount().subscribe({ error: () => {} });
    else this.cartCount.set(this.guestTotal());
  }

  get isGuest(): boolean {
    return !this.auth.isLoggedIn();
  }

  getCart(): Observable<CartItem[]> {
    return this.isGuest ? this.getGuestCart() : this.http.get<CartItem[]>(this.API);
  }

  addToCart(productId: string, quantity: number, productName?: string): Observable<unknown> {
    if (this.isGuest) {
      return defer(() => {
        const lines = this.readGuest();
        const existing = lines.find(l => l.productId === productId);
        if (existing) {
          existing.quantity = Math.min(MAX_QTY, existing.quantity + quantity);
          existing.fulfillmentChoice = null;
        } else {
          lines.push({ productId, quantity: Math.min(MAX_QTY, quantity), fulfillmentChoice: null });
        }
        this.writeGuest(lines);
        this.announce(productName);
        return of(null);
      });
    }
    return this.http.post<CartItem>(this.API, { productId, quantity }).pipe(
      tap(item => {
        this.refreshCount();
        this.announce(productName ?? item?.productName);
      })
    );
  }

  updateCart(id: string, quantity: number, fulfillmentChoice?: FulfillmentChoice | null): Observable<unknown> {
    if (this.isGuest) {
      return defer(() => {
        const lines = this.readGuest();
        const line = lines.find(l => l.productId === id);
        if (line) {
          line.fulfillmentChoice = fulfillmentChoice ?? null;
          line.quantity = Math.max(1, Math.min(MAX_QTY, quantity));
          this.writeGuest(lines);
        }
        return of(null);
      });
    }
    return this.http.put(this.API + '/' + id, { quantity, fulfillmentChoice: fulfillmentChoice ?? null }).pipe(
      tap(() => this.refreshCount())
    );
  }

  removeFromCart(id: string): Observable<unknown> {
    if (this.isGuest) {
      return defer(() => {
        this.writeGuest(this.readGuest().filter(l => l.productId !== id));
        return of(null);
      });
    }
    return this.http.delete(this.API + '/' + id).pipe(tap(() => this.refreshCount()));
  }

  getCount(): Observable<number> {
    if (this.isGuest) return defer(() => of(this.guestTotal())).pipe(tap(n => this.cartCount.set(n)));
    return this.http.get<number>(this.API + '/count').pipe(tap(n => this.cartCount.set(n)));
  }

  /** След успешна поръчка: изчиства бройката (сървърната количка се изчиства от бекенда). */
  clearAfterOrder(): void {
    this.writeGuest([]);
    this.cartCount.set(0);
  }

  hasGuestItems(): boolean {
    return this.readGuest().length > 0;
  }

  /**
   * Прехвърля гостовата количка в акаунта (извиква се веднага след вход/регистрация).
   * Количествата се добавят към вече съществуващото в акаунта; продукти, които вече не се продават, се пропускат.
   */
  mergeGuestCart(): Observable<void> {
    const lines = this.readGuest();
    if (lines.length === 0) {
      this.refreshCount();
      return of(undefined);
    }
    return forkJoin(
      lines.map(l => this.http.post(this.API, { productId: l.productId, quantity: l.quantity }).pipe(
        catchError(() => of(null))
      ))
    ).pipe(
      tap(() => {
        this.writeGuest([]);
        this.refreshCount();
      }),
      map(() => undefined)
    );
  }

  private getGuestCart(): Observable<CartItem[]> {
    const lines = this.readGuest();
    if (lines.length === 0) return of([]);
    return forkJoin(
      lines.map(line => this.products.getById(line.productId).pipe(
        map(p => this.toCartItem(p, line)),
        catchError((err: HttpErrorResponse) => {
          // Продуктът вече не съществува/е скрит — махаме го; при мрежова грешка го пазим за следващия опит.
          if (err.status === 404) this.writeGuest(this.readGuest().filter(l => l.productId !== line.productId));
          return of(null);
        })
      ))
    ).pipe(map(items => items.filter((i): i is CartItem => !!i)));
  }

  private toCartItem(p: Product, line: GuestLine): CartItem {
    return {
      id: p.id,
      productId: p.id,
      productName: p.name,
      productNameEn: p.nameEn,
      variantLabel: p.variantLabel ?? null,
      variantLabelEn: p.variantLabelEn ?? null,
      imageUrl: p.images[0]?.imageUrl ?? '',
      price: p.price,
      quantity: line.quantity,
      total: p.price * line.quantity,
      stock: p.stock,
      fulfillmentChoice: line.fulfillmentChoice
    };
  }

  // презарежда истинската бройка от сървъра, вместо да я смята локално — за да не се натрупва разминаване
  private refreshCount() {
    this.getCount().subscribe({ error: () => {} });
  }

  private announce(name?: string) {
    this.lastAdded.set({ name: name ?? '', seq: ++this.seq });
  }

  private guestTotal(): number {
    return this.readGuest().reduce((s, l) => s + l.quantity, 0);
  }

  private readGuest(): GuestLine[] {
    if (!this.isBrowser) return [];
    try {
      const raw = localStorage.getItem(GUEST_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((l): l is GuestLine => !!l && typeof l.productId === 'string' && Number.isFinite(l.quantity) && l.quantity > 0)
        : [];
    } catch {
      return [];
    }
  }

  private writeGuest(lines: GuestLine[]): void {
    if (!this.isBrowser) return;
    try {
      if (lines.length) localStorage.setItem(GUEST_KEY, JSON.stringify(lines));
      else localStorage.removeItem(GUEST_KEY);
    } catch {
      /* localStorage недостъпен (private mode) — количката просто няма да се запази */
    }
    if (this.isGuest) this.cartCount.set(lines.reduce((s, l) => s + l.quantity, 0));
  }
}
