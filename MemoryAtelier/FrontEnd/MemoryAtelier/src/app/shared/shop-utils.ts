import { Category, Product } from '../services/auth/auth-types';
import { Lang } from '../services/i18n/i18n';

/* ---------- Имена ---------- */

const BG_NAME_PREFIX = /^\s*ръчно\s+(изработен[аоие]?|декориран[аоие]?)\s+/i;
const EN_NAME_PREFIX = /^\s*(handmade|handcrafted|hand-decorated)\s+/i;

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Нормализира кавичките и излишните интервали: `" Дядо Колед "` -> `„Дядо Колед“`. */
function tidyQuotes(s: string, lang: Lang): string {
  const open = lang === 'bg' ? '„' : '“';
  const close = lang === 'bg' ? '“' : '”';
  return s
    .replace(/["„“]\s*([^"„“”]+?)\s*["“”]/g, `${open}$1${close}`)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Кратко име за карта/списък: махаме общото "Ръчно изработена…" (целият магазин е ръчна изработка),
 * за да се вижда същинското име на продукта. Пълното име остава на страницата на продукта.
 */
export function shortName(name: string, lang: Lang = 'bg'): string {
  const stripped = (name ?? '').replace(lang === 'bg' ? BG_NAME_PREFIX : EN_NAME_PREFIX, '');
  return capitalize(tidyQuotes(stripped, lang));
}

/** Пълното име с изчистени интервали/кавички (за заглавието на продукта). */
export function cleanName(name: string, lang: Lang = 'bg'): string {
  return tidyQuotes(name ?? '', lang);
}

/* ---------- Цена ---------- */

export interface PriceBucket {
  id: string;
  min: number;
  max: number; // изключително; Infinity = без горна граница
}

export const PRICE_BUCKETS: PriceBucket[] = [
  { id: 'lt2', min: 0, max: 2 },
  { id: '2-5', min: 2, max: 5 },
  { id: '5-10', min: 5, max: 10 },
  { id: 'gt10', min: 10, max: Infinity }
];

export function inBucket(price: number, bucketId: string): boolean {
  const b = PRICE_BUCKETS.find(x => x.id === bucketId);
  return !b || (price >= b.min && price < b.max);
}

export function formatPrice(price: number): string {
  return '€' + price.toFixed(2);
}

/* ---------- Категории: тип / повод ---------- */

export interface FilterOption {
  id: string;
  label: string;
  /** id-та на категорията и всичките ѝ подкатегории */
  ids: Set<string>;
}

export interface FilterOptions {
  types: FilterOption[];
  occasions: FilterOption[];
}

const OCCASION_ROOT = /подаръци за празници|gifts for holidays/i;
// Корени, чиито подкатегории са теми, а не видове продукт — ползваме самия корен като вид.
const THEME_ROOT = /детско творчество|children'?s creativity/i;
const NOT_AN_OCCASION = /други уникални|other unique/i;

function collectIds(cat: Category, out: Set<string>): Set<string> {
  out.add(cat.id);
  cat.children.forEach(c => collectIds(c, out));
  return out;
}

function shortCategoryLabel(name: string, lang: Lang, occasion: boolean): string {
  let s = name.trim();
  if (lang === 'bg') {
    s = s.replace(/^ръчно изработени\s+/i, '');
    if (occasion) s = s.replace(/^подаръци(\s+и\s+мартеници)?(\s+за)?\s+/i, '');
  } else {
    s = s.replace(/^handmade\s+/i, '');
    if (occasion) s = s.replace(/^gifts(\s+and\s+martenitsa)?(\s+for)?\s+/i, '');
  }
  return capitalize(s);
}

/** Вид продукт и повод, изведени от съществуващото дърво с категории (няма отделни полета в каталога). */
export function buildFilterOptions(categories: Category[], lang: Lang): FilterOptions {
  const types: FilterOption[] = [];
  const occasions: FilterOption[] = [];
  const pick = (c: Category) => (lang === 'en' && c.nameEn ? c.nameEn : c.name);

  for (const root of categories.filter(c => !c.isHidden)) {
    const rootName = root.name;
    if (OCCASION_ROOT.test(rootName) || OCCASION_ROOT.test(root.nameEn ?? '')) {
      for (const child of root.children.filter(c => !c.isHidden)) {
        if (NOT_AN_OCCASION.test(child.name) || NOT_AN_OCCASION.test(child.nameEn ?? '')) continue;
        occasions.push({ id: child.id, label: shortCategoryLabel(pick(child), lang, true), ids: collectIds(child, new Set()) });
      }
    } else if (THEME_ROOT.test(rootName) || THEME_ROOT.test(root.nameEn ?? '') || root.children.length === 0) {
      types.push({ id: root.id, label: shortCategoryLabel(pick(root), lang, false), ids: collectIds(root, new Set()) });
    } else {
      for (const child of root.children.filter(c => !c.isHidden)) {
        types.push({ id: child.id, label: shortCategoryLabel(pick(child), lang, false), ids: collectIds(child, new Set()) });
      }
    }
  }
  return { types, occasions };
}

export function productInIds(p: Product, ids: Set<string>): boolean {
  return p.categories.some(c => ids.has(c.id));
}

export function collectCategoryProducts(cat: Category, products: Product[]): Product[] {
  const ids = collectIds(cat, new Set());
  return products.filter(p => productInIds(p, ids));
}

export function findCategory(list: Category[], id: string): Category | null {
  for (const cat of list) {
    if (cat.id === id) return cat;
    const found = findCategory(cat.children, id);
    if (found) return found;
  }
  return null;
}

export function categorySubtreeIds(list: Category[], id: string): Set<string> {
  const root = findCategory(list, id);
  return root ? collectIds(root, new Set()) : new Set([id]);
}

/* ---------- Сезонна колекция ---------- */

// Месец (1–12) -> регулярен израз за името на повода. Празнуваме "кога е релевантно", не всичко наведнъж.
const SEASONS: { months: number[]; match: RegExp }[] = [
  { months: [11, 12], match: /коледни подаръци|christmas gifts/i },
  { months: [2], match: /свети валентин|valentine/i },
  { months: [3], match: /8-ми март|march 8/i },
  { months: [4], match: /великденски|easter/i },
  { months: [5, 6], match: /абитуриентски|prom/i },
  { months: [7, 8, 9], match: /сватба|wedding/i },
  { months: [10], match: /хелоуин|halloween/i }
];

export function seasonalOccasion(options: FilterOption[], rawNames: Map<string, string>, date = new Date()): FilterOption | null {
  const month = date.getMonth() + 1;
  const season = SEASONS.find(s => s.months.includes(month));
  if (!season) return null;
  return options.find(o => season.match.test(rawNames.get(o.id) ?? '')) ?? null;
}

/* ---------- Варианти ---------- */

export interface ListingItem {
  /** Основният продукт, който представя листинга (първият наличен вариант). */
  product: Product;
  /** Всички варианти на един и същ продукт (включително основния); 1 = без варианти. */
  variants: Product[];
}

/** Групира продукти със същата `variantGroup`; продукти без група остават самостоятелни. Запазва реда на първата поява. */
export function groupVariants(products: Product[]): ListingItem[] {
  const out: ListingItem[] = [];
  const byGroup = new Map<string, ListingItem>();
  for (const p of products) {
    const key = p.variantGroup?.trim();
    if (!key) {
      out.push({ product: p, variants: [p] });
      continue;
    }
    const existing = byGroup.get(key);
    if (existing) {
      existing.variants.push(p);
      if (existing.product.stock <= 0 && p.stock > 0) existing.product = p;
    } else {
      const item: ListingItem = { product: p, variants: [p] };
      byGroup.set(key, item);
      out.push(item);
    }
  }
  return out;
}

export function variantLabel(p: Product, lang: Lang): string {
  return (lang === 'en' && p.variantLabelEn ? p.variantLabelEn : p.variantLabel) ?? '';
}

/* ---------- Ключови факти от описанието ---------- */

export interface ProductFact { label: string; value: string; }

// Само редове във формат "Етикет: стойност" с етикет от този списък — нищо не се измисля от свободния текст.
const FACT_LABELS_BG = /^(размери?|височина|диаметър|тегло|материал(и)?|аромат(и)?|восък|време на горене)\s*:\s*(.+)$/i;
const FACT_LABELS_EN = /^(dimensions?|size|height|diameter|weight|materials?|scents?|wax|burn time)\s*:\s*(.+)$/i;

export function extractFacts(description: string | null | undefined, lang: Lang): ProductFact[] {
  const facts: ProductFact[] = [];
  const re = lang === 'en' ? FACT_LABELS_EN : FACT_LABELS_BG;
  for (const raw of (description ?? '').split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+:/, ':');
    const m = re.exec(line);
    if (!m) continue;
    const value = m[m.length - 1].trim();
    if (value.length > 120) continue;
    const label = capitalize(m[1].toLowerCase());
    if (!facts.some(f => f.label === label)) facts.push({ label, value });
  }
  return facts;
}

/**
 * Описанието без редовете, които вече са показани като ключови факти и без повтарящото се заглавие
 * (първият ред често повтаря името на продукта).
 */
export function bodyDescription(description: string | null | undefined, name: string, lang: Lang): string {
  const re = lang === 'en' ? FACT_LABELS_EN : FACT_LABELS_BG;
  const norm = (s: string) => s.toLowerCase().replace(/["„“”'\s–—-]+/g, ' ').trim();
  const lines = (description ?? '').split(/\r?\n/);
  const result: string[] = [];
  let skippedTitle = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (re.test(line.replace(/\s+:/, ':'))) continue;
    if (!skippedTitle && line) {
      skippedTitle = true;
      const n = norm(line);
      const nn = norm(name);
      if (n === nn || n.startsWith(nn)) continue; // заглавието се повтаря от <h1>
    }
    result.push(raw);
  }
  return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
