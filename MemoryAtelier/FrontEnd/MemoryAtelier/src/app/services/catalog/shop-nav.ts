import { Injectable, signal } from '@angular/core';

/** Помни последните резултати (URL с търсене/филтри), за да може страницата на продукта да върне към тях. */
@Injectable({ providedIn: 'root' })
export class ShopNavService {
  readonly lastResultsUrl = signal<string | null>(null);
}
