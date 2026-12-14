import { Component, ElementRef, HostListener, computed, inject, input, output, signal } from '@angular/core';

export interface SelectOption {
  value: string;
  label: string;
}

let nextId = 0;

/** Собствено падащо меню (вместо системния <select>): достъпен listbox с управление от клавиатурата. */
@Component({
  selector: 'app-custom-select',
  standalone: true,
  template: `
    <button type="button" class="cs-btn" [id]="id + '-btn'"
            aria-haspopup="listbox" [attr.aria-expanded]="open()" [attr.aria-controls]="id + '-list'"
            [attr.aria-labelledby]="labelId() ? labelId() + ' ' + id + '-btn' : null"
            (click)="toggle()" (keydown)="onButtonKey($event)">
      <span class="cs-value">{{ selectedLabel() }}</span>
      <svg class="cs-chevron" [class.up]="open()" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>
    @if (open()) {
      <ul class="cs-list" role="listbox" [id]="id + '-list'" tabindex="-1"
          [attr.aria-activedescendant]="id + '-opt-' + active()">
        @for (o of options(); track o.value; let i = $index) {
          <li role="option" class="cs-opt" [id]="id + '-opt-' + i"
              [class.selected]="o.value === value()" [class.active]="i === active()"
              [attr.aria-selected]="o.value === value()"
              (mousedown)="$event.preventDefault()" (click)="choose(o.value)" (mousemove)="active.set(i)">
            <span>{{ o.label }}</span>
            @if (o.value === value()) {
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: [`
    :host { display: block; position: relative; }
    .cs-btn {
      width: 100%; min-height: 44px; padding: 0 12px; box-sizing: border-box;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      background: #fff; color: #2c1810; border: 1.5px solid #cdb5a5; border-radius: 10px;
      font: 15px 'Lato', sans-serif; text-align: left; cursor: pointer;
      transition: border-color .15s, box-shadow .15s;
    }
    .cs-btn:hover { border-color: #a2501f; }
    .cs-btn[aria-expanded="true"] { border-color: #a2501f; box-shadow: 0 0 0 3px rgba(162,80,31,.15); }
    .cs-value { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cs-chevron { flex: 0 0 auto; color: #6b4a3a; transition: transform .2s; }
    .cs-chevron.up { transform: rotate(180deg); }
    .cs-list {
      position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 6px);
      margin: 0; padding: 6px; list-style: none; max-height: 280px; overflow-y: auto;
      background: #fff; border: 1.5px solid #e6d3c5; border-radius: 12px;
      box-shadow: 0 12px 32px rgba(44,24,16,.16);
    }
    .cs-opt {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      min-height: 40px; padding: 8px 10px; border-radius: 8px; cursor: pointer;
      font: 15px 'Lato', sans-serif; color: #2c1810;
    }
    .cs-opt.active { background: #fbeadf; }
    .cs-opt.selected { font-weight: 700; color: #8f4318; }
    @media (prefers-reduced-motion: reduce) { .cs-chevron, .cs-btn { transition: none; } }
  `]
})
export class CustomSelect {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly options = input.required<SelectOption[]>();
  readonly value = input<string>('');
  /** id на външния <label>, за да се оповестява името на полето. */
  readonly labelId = input<string>('');
  readonly changed = output<string>();

  readonly id = `cs-${nextId++}`;
  readonly open = signal(false);
  readonly active = signal(0);

  readonly selectedLabel = computed(() => this.options().find(o => o.value === this.value())?.label ?? '');

  toggle(): void {
    this.open() ? this.open.set(false) : this.openList();
  }

  private openList(): void {
    const i = this.options().findIndex(o => o.value === this.value());
    this.active.set(i < 0 ? 0 : i);
    this.open.set(true);
  }

  choose(value: string): void {
    this.open.set(false);
    if (value !== this.value()) this.changed.emit(value);
  }

  onButtonKey(e: KeyboardEvent): void {
    const n = this.options().length;
    if (!n) return;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        if (!this.open()) { this.openList(); return; }
        this.active.update(i => (e.key === 'ArrowDown' ? Math.min(i + 1, n - 1) : Math.max(i - 1, 0)));
        break;
      }
      case 'Home': if (this.open()) { e.preventDefault(); this.active.set(0); } break;
      case 'End': if (this.open()) { e.preventDefault(); this.active.set(n - 1); } break;
      case 'Enter':
      case ' ':
        if (this.open()) { e.preventDefault(); this.choose(this.options()[this.active()].value); }
        break;
      case 'Escape': if (this.open()) { e.preventDefault(); this.open.set(false); } break;
      case 'Tab': this.open.set(false); break;
    }
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: Event): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
}
