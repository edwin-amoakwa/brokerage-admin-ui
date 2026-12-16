import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiService, readFileAsUpload, today } from '../../../core/api.service';
import { pageParams } from '../../../core/api-response';
import { LookupService } from '../../../core/lookup.service';
import { NotifyService } from '../../../core/notify.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';
import { UploadTemplateComponent } from '../../../shared/upload-template/upload-template.component';
import { addDays } from '../fixed-income-options.service';

/**
 * Fixed-income market prices (JSF sysadmin/fixed-income-prices.xhtml).
 *
 * The register lists saved prices filtered by market date range, with manual
 * add / edit / delete. Prices also come in two bulk ways, each previewed
 * before saving: fetched from the Stately market-data service for a date
 * (the 'fetch' view), or uploaded from Excel (the upload dialog).
 *
 * Every path keeps one price per market date + ISIN (or issuer code), so
 * saving again updates instead of duplicating. The issue date is required:
 * rows without one (or without an ISIN / issuer code) are flagged and not saved.
 */
@Component({
  selector: 'app-fixed-income-prices',
  imports: [FormsModule, DatePipe, DecimalPipe, ButtonModule, DialogModule, InputNumberModule, InputTextModule, SelectModule, TableModule,
    TagModule, PageHeaderComponent, StatTilesComponent, UploadTemplateComponent],
  templateUrl: './fixed-income-prices.component.html',
  styleUrl: './fixed-income-prices.component.scss',
})
export class FixedIncomePricesComponent implements OnInit {
  private api = inject(ApiService);
  private lookups = inject(LookupService);
  private notify = inject(NotifyService);

  view: 'list' | 'fetch' = 'list';

  // Saved prices register
  rows: any[] = [];
  total = 0;
  first = 0;
  loading = false;
  fromDate: string | null = addDays(today(), -30);
  toDate: string | null = today();
  keyword = '';
  private lastEvent: any = { first: 0, rows: 20 };

  // Manual entry
  securities: any[] = [];
  record: any = null;
  dialogVisible = false;
  savingRecord = false;

  // Excel upload
  uploadVisible = false;
  uploadFile: File | null = null;
  uploadPreview: any = null;
  uploadTiles: StatTile[] = [];
  reading = false;
  confirming = false;

  // Fetch from market data
  marketDate = today();
  prices: any[] = [];
  fetched = false;
  fetching = false;
  saving = false;

  async ngOnInit() {
    this.securities = await this.lookups.list('fixed-income-securities');
  }

  // ---------------------------------------------------------------- register

  reload() {
    if (this.fromDate && this.toDate && this.toDate < this.fromDate) {
      this.notify.warn('The end of the market date range cannot fall before its start');
      return;
    }
    this.first = 0;
    this.load({ ...this.lastEvent, first: 0 });
  }

  async load(event: any) {
    this.lastEvent = event;
    this.loading = true;
    const response = await this.api.get('fixed-income-prices', {
      fromDate: this.fromDate, toDate: this.toDate, keyword: this.keyword?.trim(), ...pageParams(event),
    });
    this.loading = false;
    if (response.success) {
      this.rows = response.data || [];
      this.total = response.pager?.totalRecords ?? this.rows.length;
    }
  }

  // ------------------------------------------------------------ manual entry

  create() {
    this.record = { marketDate: today(), fixedIncomeId: null, isin: '', issuerCode: '', issueDate: null, maturityDate: null, marketPrice: null, yield: null };
    this.dialogVisible = true;
  }

  edit(row: any) {
    this.record = { ...row };
    this.dialogVisible = true;
  }

  /** Picking a security fills its ISIN, code, issue and maturity dates (they stay editable). */
  async securityChanged(id: string | null) {
    if (!id) {
      return;
    }
    const response = await this.api.get(`fixed-income-prices/security/${id}`);
    if (response.success && response.data && this.record?.fixedIncomeId === id) {
      const s = response.data;
      this.record.isin = s.isin || '';
      this.record.issuerCode = s.issuerCode || '';
      this.record.issueDate = s.issueDate || null;
      this.record.maturityDate = s.maturityDate || null;
    }
  }

  async saveRecord() {
    const r = this.record;
    const missing: string[] = [];
    if (!r.marketDate) missing.push('market date');
    if (!r.isin?.trim() && !r.issuerCode?.trim() && !r.fixedIncomeId) missing.push('ISIN or issuer code (or a security)');
    if (!r.issueDate && !r.fixedIncomeId) missing.push('issue date');
    if (!(r.marketPrice > 0)) missing.push('a market price above zero');
    if (missing.length) {
      this.notify.warn(`Enter the ${missing.join(', ')}`, 'Required');
      return;
    }
    const body = { ...r, yield: r.yield ?? 0 };
    this.savingRecord = true;
    const response = r.id ? await this.api.put('fixed-income-prices/entry', body) : await this.api.post('fixed-income-prices/entry', body);
    this.savingRecord = false;
    if (response.success) {
      this.dialogVisible = false;
      this.load(this.lastEvent);
    }
  }

  async remove(row: any) {
    if (await this.notify.confirmDelete(`the ${row.isin || row.issuerCode} price of ${row.marketDate}`)) {
      const response = await this.api.delete(`fixed-income-prices/${row.id}`);
      if (response.success) {
        this.load(this.lastEvent);
      }
    }
  }

  // ------------------------------------------------------------ Excel upload

  openUpload() {
    this.uploadFile = null;
    this.uploadPreview = null;
    this.uploadVisible = true;
  }

  setUploadFile(file: File | null) {
    this.uploadFile = file;
    this.uploadPreview = null;
  }

  uploadSaveableCount(): number {
    return this.uploadPreview ? (this.uploadPreview.createCount || 0) + (this.uploadPreview.updateCount || 0) : 0;
  }

  uploadSeverity(outcome: string): any {
    return outcome === 'New' ? 'success' : outcome === 'Update' ? 'info' : 'warn';
  }

  async readFile() {
    if (!this.uploadFile) {
      this.notify.warn('Select the Excel file', 'Required');
      return;
    }
    this.reading = true;
    const response = await this.api.post('fixed-income-prices/upload/preview', await readFileAsUpload(this.uploadFile));
    this.reading = false;
    this.uploadPreview = response.success ? response.data : null;
    if (this.uploadPreview) {
      this.uploadTiles = [
        { label: 'New', value: this.uploadPreview.createCount, format: 'number', tone: 'ok' },
        { label: 'Updates', value: this.uploadPreview.updateCount, format: 'number' },
        { label: 'Skipped', value: this.uploadPreview.skipCount, format: 'number', tone: this.uploadPreview.skipCount ? 'warn' : '' },
      ];
    }
  }

  async confirmUpload() {
    if (!this.uploadFile) {
      return;
    }
    const skipped = this.uploadPreview?.skipCount || 0;
    if (skipped && !(await this.notify.confirm(`${skipped} row(s) will not be saved (see the Reason column). Save the other ${this.uploadSaveableCount()} price(s)?`))) {
      return;
    }
    this.confirming = true;
    const response = await this.api.post('fixed-income-prices/upload', await readFileAsUpload(this.uploadFile));
    this.confirming = false;
    if (response.success) {
      this.uploadVisible = false;
      this.reload();
    }
  }

  // ------------------------------------------------- fetch from market data

  openFetch() {
    this.prices = [];
    this.fetched = false;
    this.view = 'fetch';
  }

  closeFetch() {
    this.view = 'list';
    this.reload();
  }

  get matchedCount(): number {
    return this.prices.filter((p) => p.fixedIncomeId).length;
  }

  /** Rows with neither ISIN nor issuer code: the server cannot key them, so it skips them. */
  get unidentifiedCount(): number {
    return this.prices.filter((p) => this.isUnidentified(p)).length;
  }

  isUnidentified(row: any): boolean {
    return !row.isin?.trim() && !row.issuerCode?.trim();
  }

  /** The issue date is required: rows without one are shown but not saved. */
  get missingIssueDateCount(): number {
    return this.prices.filter((p) => this.isMissingIssueDate(p)).length;
  }

  isMissingIssueDate(row: any): boolean {
    return !row.issueDate;
  }

  /** Why a row will not be saved, or null when it will. */
  skipReason(row: any): string | null {
    if (this.isUnidentified(row)) {
      return 'Skipped: no ISIN';
    }
    if (this.isMissingIssueDate(row)) {
      return 'Skipped: no issue date';
    }
    return null;
  }

  get skippedCount(): number {
    return this.prices.filter((p) => this.skipReason(p)).length;
  }

  get existingCount(): number {
    return this.prices.filter((p) => p.existing).length;
  }

  async fetch() {
    if (!this.marketDate) {
      this.notify.warn('Please select a market date');
      return;
    }
    this.fetching = true;
    const response = await this.api.get('fixed-income-prices/fetch', { marketDate: this.marketDate });
    this.fetching = false;
    this.fetched = response.success;
    this.prices = response.success ? response.data || [] : [];
  }

  async save() {
    const savable = this.prices.length - this.skippedCount;
    if (!savable) {
      this.notify.warn('None of the fetched rows can be saved: each one is missing an issue date, or has no ISIN or issuer code');
      return;
    }
    const reasons = [];
    if (this.missingIssueDateCount) {
      reasons.push(`${this.missingIssueDateCount} missing an issue date`);
    }
    if (this.unidentifiedCount) {
      reasons.push(`${this.unidentifiedCount} without an ISIN or issuer code`);
    }
    const skipNote = reasons.length ? ` ${this.skippedCount} row(s) will not be saved (${reasons.join(', ')}).` : '';
    if (!(await this.notify.confirm(`Save ${savable} fetched price(s)?${skipNote}`, 'Save prices', 'Save'))) {
      return;
    }
    this.saving = true;
    const response = await this.api.post('fixed-income-prices', { marketDate: this.marketDate, prices: this.prices });
    this.saving = false;
    if (response.success) {
      this.prices = [];
      this.fetched = false;
      this.closeFetch();
    }
  }
}
