import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';
import { OfferDetailComponent } from './offer-detail.component';
import { OFFER_TYPES, OfferFormComponent } from './offer-form.component';
import { Severity, phaseSeverity } from './offer-ui';

/**
 * IPOs, additional public offers and rights issues: the list, and from it the setup form (new, or a draft being
 * edited) and one offer's detail page.
 */
@Component({
  selector: 'app-offers',
  imports: [
    FormsModule, DatePipe, DecimalPipe, ButtonModule, InputTextModule, SelectModule, TableModule, TagModule,
    PageHeaderComponent, StatTilesComponent, OfferFormComponent, OfferDetailComponent,
  ],
  templateUrl: './offers.component.html',
  styleUrl: './offers.component.scss',
})
export class OffersComponent implements OnInit {
  private api = inject(ApiService);

  view: 'list' | 'form' | 'detail' = 'list';
  /** The offer on the detail page. */
  o: any = null;
  /** The draft in the form; null for a new offer. */
  editing: any = null;

  readonly offerTypes = OFFER_TYPES;
  readonly phaseSeverity = phaseSeverity;

  rows: any[] = [];
  allRows: any[] = [];
  loading = false;
  tiles: StatTile[] = [];
  filter: any = { type: null, keyword: '' };
  chips: { id: string; label: string; count: number }[] = [];
  chip = 'all';

  private readonly chipDefs: { id: string; label: string; f: (r: any) => boolean }[] = [
    { id: 'all', label: 'All', f: () => true },
    { id: 'open', label: 'Open', f: (r) => r.phase === 'OPEN' },
    { id: 'action', label: 'Needs action', f: (r) => !!r.needsAction },
    { id: 'scheduled', label: 'Scheduled', f: (r) => r.phase === 'SCHEDULED' },
    { id: 'rights', label: 'Rights issues', f: (r) => r.offerType === 'RIGHTS' },
    { id: 'finished', label: 'Finished', f: (r) => r.status === 'COMPLETED' || r.status === 'WITHDRAWN' },
  ];

  ngOnInit() {
    this.refresh();
  }

  refresh() {
    this.load();
    this.loadSummary();
  }

  async loadSummary() {
    const r = await this.api.get('offers/summary');
    if (!r.success) {
      return;
    }
    const s = r.data;
    this.tiles = [
      { label: 'Open now', value: s.open, format: 'number', tone: s.open ? 'ok' : '' },
      { label: 'Coming soon', value: s.scheduled, format: 'number', foot: 'Approved, not open yet' },
      { label: 'Applications with cash held', value: s.applicationsHeld, format: 'number' },
      { label: 'Client cash on hold (GHS)', value: s.cashHeld, format: 'money', foot: 'Paid to the receiving bank after close' },
      { label: 'Needs action', value: s.needsAction, format: 'number', tone: s.needsAction ? 'warn' : '' },
    ];
  }

  async load() {
    this.loading = true;
    const r = await this.api.get('offers', { type: this.filter.type, keyword: this.filter.keyword?.trim() });
    this.loading = false;
    if (r.success) {
      this.allRows = r.data || [];
      this.chips = this.chipDefs.map((d) => ({ id: d.id, label: d.label, count: this.allRows.filter(d.f).length }));
      this.pickChip(this.chip);
    }
  }

  pickChip(id: string) {
    this.chip = id;
    this.rows = this.allRows.filter(this.chipDefs.find((d) => d.id === id)?.f || (() => true));
  }

  typeSeverity(type: string): Severity {
    return type === 'IPO' ? 'info' : type === 'RIGHTS' ? 'contrast' : 'secondary';
  }

  async open(row: any) {
    const r = await this.api.get(`offers/${row.id}`);
    if (r.success) {
      this.show(r.data);
    }
  }

  /** Shows an offer's detail page (opened from the list, or just saved in the form). */
  show(offer: any) {
    this.o = offer;
    this.view = 'detail';
  }

  newOffer() {
    this.editing = null;
    this.view = 'form';
  }

  edit() {
    this.editing = this.o;
    this.view = 'form';
  }

  backToList() {
    this.view = 'list';
    this.o = null;
    this.refresh();
  }
}
