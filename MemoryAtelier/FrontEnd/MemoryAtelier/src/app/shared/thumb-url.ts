import { Pipe, PipeTransform } from '@angular/core';

const OBJECT_MARKER = '/storage/v1/object/public/';

/** URL на companion версия ("-thumb", "-medium") до Supabase снимка; не-Supabase URL-и се връщат непроменени. */
function companionUrl(url: string, suffix: string): string {
  const markerIdx = url.indexOf(OBJECT_MARKER);
  if (markerIdx === -1) return url;

  const dot = url.lastIndexOf('.');
  const slash = url.lastIndexOf('/');
  if (dot === -1 || dot < slash) return url;

  return url.slice(0, dot) + suffix + url.slice(dot);
}

/**
 * Извежда URL-а на "-thumb" companion версията, която бекендът генерира до всяка Supabase снимка
 * (виж SupabaseStorageService) — Supabase-ият image-transformation endpoint не е наличен
 * за проекта, затова смалените варианти се пазят като отделни статични файлове до оригинала.
 */
export function thumbnailUrl(url: string): string {
  return companionUrl(url, '-thumb');
}

/**
 * URL-ът на "-medium" версията (до 1000px) — за голямата снимка на продуктовата страница и слайдшоуто,
 * така че браузърът да не тегли оригинала от 1920px. Ако файлът липсва (стари снимки), страниците
 * падат обратно на оригинала при (error).
 */
export function mediumUrl(url: string): string {
  return companionUrl(url, '-medium');
}

@Pipe({ name: 'thumbUrl', standalone: true })
export class ThumbUrlPipe implements PipeTransform {
  transform(url: string | null | undefined): string {
    return url ? thumbnailUrl(url) : (url ?? '');
  }
}

@Pipe({ name: 'mediumUrl', standalone: true })
export class MediumUrlPipe implements PipeTransform {
  transform(url: string | null | undefined): string {
    return url ? mediumUrl(url) : (url ?? '');
  }
}
