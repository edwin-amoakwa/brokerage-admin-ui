import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiService, today } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';

/**
 * Fixed-income market prices fetched from the Stately market-data service for
 * a date (JSF sysadmin/fixed-income-prices.xhtml): fetch, preview, save.
 * Saving is an upsert keyed on market date + ISIN, so saving again updates
 * rows instead of duplicating them. The issue date is required: rows without
 * one (or without an ISIN / issuer code) are flagged and not saved.
 */
@Component({
  selector: 'app-fixed-income-prices',
  imports: [FormsModule, DatePipe, DecimalPipe, ButtonModule, InputTextModule, TableModule, TagModule, PageHeaderComponent],
  templateUrl: './fixed-income-prices.component.html',
  styleUrl: './fixed-income-prices.component.scss',
})
export class FixedIncomePricesComponent {
  private api = inject(ApiService);
  private notify = inject(NotifyService);

  marketDate = today();
  prices: any[] = [];
  fetched = false;
  fetching = false;
  saving = false;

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
    }
  }
}
