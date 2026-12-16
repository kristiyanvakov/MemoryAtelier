import { Component, DestroyRef, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from '../../services/catalog/catalog';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';
import { Category, Product } from '../../services/auth/auth-types';
import { ProductCard } from '../../shared/product-card/product-card';
import { MediumUrlPipe, ThumbUrlPipe } from '../../shared/thumb-url';
import { HeroImageService } from '../../services/hero-image/hero-image';
import { PRICE_BUCKETS, inBucket, groupVariants, productInIds, collectCategoryProducts, shortName } from '../../shared/shop-utils';

const FEATURED_COUNT = 12;
const SECTION_COUNT = 6;
const SECTION_MAX = 5;
const SLIDE_INTERVAL_MS = 7000;
const SWIPE_MIN_PX = 40;

export interface HeroSlide {
  src: string;
  alt: string;
  /** Подпис и връзка към продукта; липсва за снимки, качени от админ панела. */
  name?: string;
  link?: string[];
}

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [RouterLink, ProductCard, MediumUrlPipe, ThumbUrlPipe],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css'
})
export class HomePage implements OnInit {
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  private readonly seo = inject(SeoService);
  private readonly heroApi = inject(HeroImageService);
  private readonly destroyRef = inject(DestroyRef);

  // ---- Слайдшоу ----
  /** Снимки, качени от клиента в админ панела; когато има такива, те заместват подбраните по-долу. */
  private readonly adminHero = signal<string[]>([]);
  readonly current = signal(0);
  /** Снимки с ширина > височина — на телефон се показват цели, портретните запълват рамката. */
  readonly landscape = signal<ReadonlySet<string>>(new Set());
  readonly currentIsLandscape = computed(() => {
    const s = this.slides()[this.current()];
    return !!s && this.landscape().has(s.src);
  });
  /** Автоматичното превключване е изключено, ако потребителят е поискал по-малко движение. */
  readonly playing = signal(true);
  private reducedMotion = false;
  private hovering = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private touchStartX: number | null = null;

  readonly slides = computed<HeroSlide[]>(() => {
    const own = this.adminHero();
    if (own.length) return own.map(src => ({ src, alt: this.i18n.t('home.hero.alt') }));

    const lang = this.i18n.lang();
    const slides: HeroSlide[] = [{ src: 'hero-home.webp', alt: this.i18n.t('home.hero.alt') }];
    // по една реална продуктова снимка от всяка категория — за разнообразие без нови снимки
    for (const tile of this.tiles()) {
      const p = tile.product;
      if (!p || slides.length >= 4 || slides.some(s => s.src === p.images[0].imageUrl)) continue;
      slides.push({
        src: p.images[0].imageUrl,
        alt: shortName(this.i18n.pick(p.name, p.nameEn), lang),
        name: shortName(this.i18n.pick(p.name, p.nameEn), lang),
        link: ['/product', p.id]
      });
    }
    return slides;
  });

  /** Четирите основни категории — в ясно обозначена решетка веднага под hero-то. */
  readonly rootCategories = computed(() => this.catalog.categories().filter(c => !c.isHidden));

  readonly tiles = computed(() => {
    const products = this.catalog.products();
    // до 3 различни снимки на категория; една и съща снимка не се повтаря в други категории
    const used = new Set<string>();
    return this.rootCategories().map(cat => {
      const inCat = collectCategoryProducts(cat, products).filter(p => p.images.length);
      const ordered = [...inCat.filter(p => p.stock > 0), ...inCat.filter(p => p.stock <= 0)];
      const picks: Product[] = [];
      for (const p of ordered) {
        const url = p.images[0].imageUrl;
        if (used.has(url)) continue;
        used.add(url);
        picks.push(p);
        if (picks.length === 3) break;
      }
      return {
        cat,
        count: collectCategoryProducts(cat, products).length,
        product: picks[0] ?? null
      };
    });
  });

  /** Подбор от цялата колекция: по един продукт от всеки вид на ротация, наличните и най-новите първо. */
  readonly featured = computed(() => {
    const all = this.catalog.products();
    const groupsIn = this.catalog.filterOptions().types;
    if (all.length === 0) return { items: [] as ReturnType<typeof groupVariants>, total: 0 };
    const byNewest = [...all].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || b.createdAt.localeCompare(a.createdAt));
    const grouped = groupVariants(byNewest);
    const buckets = groupsIn
      .map(t => grouped.filter(g => productInIds(g.product, t.ids)))
      .filter(l => l.length);
    const picked: typeof grouped = [];
    const seen = new Set<string>();
    for (let round = 0; picked.length < FEATURED_COUNT && round < FEATURED_COUNT; round++) {
      for (const list of buckets) {
        const g = list[round];
        if (g && !seen.has(g.product.id) && picked.length < FEATURED_COUNT) { seen.add(g.product.id); picked.push(g); }
      }
    }
    return { items: picked, total: grouped.length };
  });

  /** Редове по вид продукт: най-големите видове, по няколко артикула и линк към целия вид. */
  readonly sections = computed(() => {
    const all = this.catalog.products();
    if (all.length === 0) return [];
    const shown = new Set(this.featured().items.map(g => g.product.id));
    const byNewest = [...all].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || b.createdAt.localeCompare(a.createdAt));
    const grouped = groupVariants(byNewest);
    return this.catalog.filterOptions().types
      .map(t => {
        const list = grouped.filter(g => productInIds(g.product, t.ids));
        const fresh = list.filter(g => !shown.has(g.product.id));
        return { id: t.id, label: t.label, total: list.length, items: (fresh.length >= SECTION_COUNT ? fresh : list).slice(0, SECTION_COUNT) };
      })
      .filter(s => s.items.length >= 2)
      .sort((a, b) => b.total - a.total)
      .slice(0, SECTION_MAX);
  });

  /** Подаръци по повод: поводите с най-много продукти, със снимка на един от тях. */
  readonly occasions = computed(() => {
    const all = this.catalog.products();
    if (all.length === 0) return [];
    return this.catalog.filterOptions().occasions
      .map(o => {
        const list = all.filter(p => productInIds(p, o.ids));
        const withImg = list.find(p => p.stock > 0 && p.images.length > 0) ?? list.find(p => p.images.length > 0);
        return { id: o.id, label: o.label, total: groupVariants(list).length, image: withImg?.images[0]?.imageUrl ?? '' };
      })
      .filter(o => o.total > 0 && o.image)
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  });

  /** Подарък по бюджет: колко артикула има във всяка ценова група. */
  readonly budgets = computed(() => {
    const all = this.catalog.products();
    if (all.length === 0) return [];
    // като в магазина: първо цената на всеки вариант, после групиране — броят съвпада с резултатите
    return PRICE_BUCKETS.map(b => ({ id: b.id, total: groupVariants(all.filter(p => inBucket(p.price, b.id))).length }))
      .filter(b => b.total > 0);
  });

  budgetLabel(id: string): string {
    const e = this.i18n.t('shop.euro');
    switch (id) {
      case 'lt2': return this.i18n.pick(`Под 2 ${e}`, `Under ${e}2`);
      case '2-5': return `2 – 5 ${e}`;
      case '5-10': return `5 – 10 ${e}`;
      default: return this.i18n.pick(`10 ${e} и нагоре`, `${e}10 and up`);
    }
  }

  onImgFallback(ev: Event, src: string): void {
    const img = ev.target as HTMLImageElement;
    if (img.src !== src) img.src = src;
  }

  readonly typeLabel = (p: Product) =>
    this.catalog.filterOptions().types.find(t => productInIds(p, t.ids))?.label ?? '';

  constructor() {
    afterNextRender(() => {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (this.reducedMotion) this.playing.set(false);
      this.startTimer();
      // снимка, заредена преди хидратацията, не изпраща (load) — проверяваме вече готовите
      document.querySelectorAll<HTMLImageElement>('.slide img').forEach((img, i) => {
        const s = this.slides()[i];
        if (s && img.complete && img.naturalWidth) this.markOrientation(img, s.src);
      });
    });
    this.destroyRef.onDestroy(() => this.stopTimer());
  }

  private startTimer(): void {
    this.stopTimer();
    if (!this.playing() || this.hovering) return;
    this.timer = setInterval(() => this.go(1), SLIDE_INTERVAL_MS);
  }

  private stopTimer(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  go(step: number): void {
    const n = this.slides().length;
    if (n < 2) return;
    this.current.set((this.current() + step + n) % n);
  }

  goTo(i: number): void {
    this.current.set(i);
    this.startTimer(); // начало на новия интервал, за да не прескочи веднага
  }

  prev(): void { this.go(-1); this.startTimer(); }
  next(): void { this.go(1); this.startTimer(); }

  /** Пауза, докато мишката е върху слайдшоуто или фокусът е в него. */
  hold(on: boolean): void {
    this.hovering = on;
    if (on) this.stopTimer(); else this.startTimer();
  }

  onTouchStart(e: TouchEvent): void { this.touchStartX = e.touches[0]?.clientX ?? null; }

  onTouchEnd(e: TouchEvent): void {
    if (this.touchStartX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? this.touchStartX) - this.touchStartX;
    this.touchStartX = null;
    if (Math.abs(dx) < SWIPE_MIN_PX) return;
    if (dx < 0) this.next(); else this.prev();
  }

  onImgLoad(event: Event, src: string): void {
    this.markOrientation(event.target as HTMLImageElement, src);
  }

  private markOrientation(el: HTMLImageElement, src: string): void {
    if (el.naturalWidth > el.naturalHeight && !this.landscape().has(src)) {
      this.landscape.update(s => new Set(s).add(src));
    }
  }

  /** Липсващ -medium файл (стари снимки) — връщаме оригинала. */
  onImgError(event: Event, original: string): void {
    const el = event.target as HTMLImageElement;
    if (el.src !== original && !el.src.endsWith(original)) el.src = original;
  }

  ngOnInit(): void {
    this.seo.update({
      title: 'Memory Atelier — Ръчно изработени свещи, декор и подаръци',
      description: 'Ръчно изработени свещи, декорации, кашпи и подаръци с любов към детайла. Разгледайте магазина на Memory Atelier.',
      titleEn: 'Memory Atelier — Handmade candles, decor and gifts',
      descriptionEn: 'Handmade candles, home decor, planters and gifts made with love for detail. Browse the Memory Atelier shop.',
      path: '/'
    });
    this.catalog.load();
    this.heroApi.getAll().subscribe({
      next: imgs => this.adminHero.set([...imgs].sort((a, b) => a.sortOrder - b.sortOrder).map(i => i.imageUrl)),
      error: () => { /* без админ снимки — остават подбраните */ }
    });
  }

  catName(c: Category): string {
    return this.i18n.pick(c.name, c.nameEn);
  }
}
