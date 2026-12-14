import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartService } from '../../services/cartService/cartService';
import { I18nService } from '../../services/i18n/i18n';
import { ThumbUrlPipe, thumbnailUrl } from '../thumb-url';
import { ListingItem, formatPrice, shortName } from '../shop-utils';

@Component({
  selector: 'app-product-card',
  standalone: true,
  imports: [RouterLink, ThumbUrlPipe],
  templateUrl: './product-card.html',
  styleUrl: './product-card.css'
})
export class ProductCard {
  readonly item = input.required<ListingItem>();
  /** Вид на продукта (напр. "Ароматни свещи") — помага при сравнение. */
  readonly typeLabel = input<string>('');
  /** Първите карти в решетката се зареждат веднага, останалите лениво. */
  readonly eager = input(false);

  readonly i18n = inject(I18nService);
  private readonly cart = inject(CartService);

  readonly justAdded = signal(false);

  readonly product = computed(() => this.item().product);
  readonly hasVariants = computed(() => this.item().variants.length > 1);
  readonly name = computed(() => shortName(this.i18n.pick(this.product().name, this.product().nameEn), this.i18n.lang()));
  readonly link = computed(() => ['/product', this.product().id, this.product().slug]);
  readonly image = computed(() => this.product().images[0]?.imageUrl ?? '');
  readonly soldOut = computed(() => this.item().variants.every(v => v.stock <= 0));
  readonly isNew = computed(() => (Date.now() - new Date(this.product().createdAt).getTime()) / 86_400_000 <= 14);

  readonly price = computed(() => {
    const prices = this.item().variants.map(v => v.price);
    const min = Math.min(...prices);
    const text = formatPrice(min);
    return Math.max(...prices) > min ? `${this.i18n.t('card.from')} ${text}` : text;
  });

  readonly detail = computed(() => {
    if (this.hasVariants()) return `${this.item().variants.length} ${this.i18n.t('card.variants')}`;
    const stock = this.product().stock;
    if (stock <= 0) return this.i18n.t('card.soldOut');
    if (stock === 1) return this.i18n.t('card.lastOne');
    return '';
  });

  add(): void {
    const p = this.product();
    if (p.stock <= 0) return;
    this.cart.addToCart(p.id, 1, this.name()).subscribe({
      next: () => {
        this.justAdded.set(true);
        setTimeout(() => this.justAdded.set(false), 2200);
      }
    });
  }

  onThumbError(event: Event): void {
    const el = event.target as HTMLImageElement;
    if (this.image() && el.src !== this.image()) el.src = this.image();
  }

  protected readonly thumb = thumbnailUrl;
}
