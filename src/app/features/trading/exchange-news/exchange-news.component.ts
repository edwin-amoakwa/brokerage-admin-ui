import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';

/** How often today's news is reloaded while the page is open and visible. */
const REFRESH_MS = 30000;

interface IndexRow {
  code: string;
  value: number | null;
  change: number | null;
  changePercent: number | null;
  previous: number | null;
  high: number | null;
  low: number | null;
  volume: number;
  tradedValue: number | null;
  trades: number;
  receivedAt: string | null;
}

interface Announcement {
  id: string;
  company: string | null;
  text: string;
  receivedAt: string | null;
}

interface Bulletin {
  id: string;
  type: string;
  toAllExchanges: boolean;
  text: string;
  receivedAt: string | null;
}

/**
 * Exchange News: what the exchange published on a trading day through the FIX gateway's GSE feed: the
 * day's totals, index values, corporate announcements and bulletins. Today's reloads every 30 seconds.
 */
@Component({
  selector: 'app-exchange-news',
  imports: [FormsModule, DatePipe, DecimalPipe, ButtonModule, InputTextModule, TableModule, TagModule,
    PageHeaderComponent, StatTilesComponent],
  templateUrl: './exchange-news.component.html',
  styleUrl: './exchange-news.component.scss',
})
export class ExchangeNewsComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);

  date = isoDay(new Date());
  isToday = true;
  tiles: StatTile[] = [];
  indices: IndexRow[] = [];
  announcements: Announcement[] = [];
  bulletins: Bulletin[] = [];
  search = '';
  loading = false;
  loaded = false;
  failed = false;
  updatedAt: Date | null = null;

  private timer: any;

  ngOnInit() {
    this.load();
    this.timer = setInterval(() => {
      if (this.isToday && document.visibilityState === 'visible') {
        this.load(true);
      }
    }, REFRESH_MS);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }

  async load(background = false) {
    if (this.loading) {
      return;
    }
    this.loading = !background;
    try {
      const r = await this.api.get('trading/exchange', { date: this.date });
      if (r.success) {
        const d = r.data || {};
        this.isToday = !!d.today;
        this.indices = d.indices || [];
        this.announcements = d.announcements || [];
        this.bulletins = d.bulletins || [];
        this.buildTiles((d.totals || [])[0]);
        this.failed = false;
        this.loaded = true;
        this.updatedAt = new Date();
      } else {
        this.failed = true;
      }
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
    }
  }

  /** Moves the chosen day by the given number of days. */
  shift(days: number) {
    const d = new Date(this.date + 'T00:00:00');
    d.setDate(d.getDate() + days);
    this.date = isoDay(d);
    this.load();
  }

  today() {
    this.date = isoDay(new Date());
    this.load();
  }

  get atToday(): boolean {
    return this.date >= isoDay(new Date());
  }

  get shownAnnouncements(): Announcement[] {
    const q = this.search.trim().toLowerCase();
    return q ? this.announcements.filter((a) => (a.company || '').toLowerCase().includes(q) || a.text.toLowerCase().includes(q))
      : this.announcements;
  }

  get shownBulletins(): Bulletin[] {
    const q = this.search.trim().toLowerCase();
    return q ? this.bulletins.filter((b) => b.text.toLowerCase().includes(q)) : this.bulletins;
  }

  bulletinSeverity(type: string): 'info' | 'warn' | 'secondary' {
    return type === 'Exchange' ? 'info' : type === 'Participant' ? 'warn' : 'secondary';
  }

  private buildTiles(t: any) {
    if (!t) {
      this.tiles = [];
      return;
    }
    this.tiles = [
      { label: 'Value traded', value: t.value ?? 0, format: 'money', foot: t.exchangeCode },
      { label: 'Volume', value: t.volume, format: 'number', foot: (t.trades ?? 0).toLocaleString() + ' trades' },
      { label: 'Advancing / declining', value: t.advancers + ' / ' + t.decliners, format: 'text',
        tone: t.advancers > t.decliners ? 'ok' : t.decliners > t.advancers ? 'bad' : '', foot: t.unchanged + ' unchanged' },
      { label: 'Symbols traded', value: t.tradedSymbols + ' of ' + t.symbols, format: 'text' },
    ];
  }
}

/** yyyy-MM-dd in local time. */
function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
