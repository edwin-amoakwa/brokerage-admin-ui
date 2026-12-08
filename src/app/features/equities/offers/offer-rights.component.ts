import { DecimalPipe } from '@angular/common';
import { Component, OnChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { readFileAsUpload } from '../../../core/api.service';
import { UploadTemplateComponent } from '../../../shared/upload-template/upload-template.component';
import { OfferPart, Severity } from './offer-ui';

/**
 * The Rights tab of a rights issue: the terms, loading and checking entitlements, crediting the rights (a second
 * person), and how clients have responded.
 */
@Component({
  selector: 'app-offer-rights',
  imports: [FormsModule, DecimalPipe, ButtonModule, InputTextModule, SelectModule, TableModule, TagModule, TooltipModule, UploadTemplateComponent],
  templateUrl: './offer-rights.component.html',
  styleUrl: './offers.component.scss',
})
export class OfferRightsComponent extends OfferPart implements OnChanges {
  readonly matchMeaning: Record<string, { label: string; text: string; severity: Severity }> = {
    MATCH: { label: 'Matches', text: 'Our holding and the registrar agree.', severity: 'success' },
    REGISTRAR_HIGHER: { label: 'Registrar higher', text: 'The registrar shows more shares: often shares held through another broker.', severity: 'warn' },
    REGISTRAR_LOWER: { label: 'Registrar lower', text: 'We show more shares than the registrar: often a buy that settled after the qualifying date.', severity: 'warn' },
    NOT_ON_REGISTER: { label: 'Not on register', text: 'We hold shares for this client but the registrar has none on the qualifying date.', severity: 'danger' },
    NOT_CHECKED: { label: 'Not checked', text: 'No registrar list loaded yet: rights are from our holdings.', severity: 'secondary' },
    NO_CSD: { label: 'No CSD number', text: 'The account has no CSD number, so the registrar cannot match it. Fix the account.', severity: 'danger' },
  };
  readonly responseLabels: Record<string, { label: string; severity: Severity }> = {
    NONE: { label: 'No response', severity: 'warn' },
    PART: { label: 'Took up part', severity: 'info' },
    ALL: { label: 'Took up all', severity: 'success' },
    ALL_PLUS_EXTRA: { label: 'All + extra', severity: 'success' },
  };

  ents: any[] = [];
  entsLoading = false;
  entFilter: any = { filter: null, keyword: '' };
  responses: any[] = [];
  respLoading = false;
  respFilter: string | null = null;

  /** The lists follow the offer: loaded when the tab opens and again after every step. */
  ngOnChanges() {
    this.loadEntitlements();
    if (this.o.rightsCreditedAt) {
      this.loadResponses();
    }
  }

  /** What the last registrar's list upload reported, while the offer still carries it. */
  get registrarList(): any {
    return this.o.result?.notOurs != null ? this.o.result : null;
  }

  async loadEntitlements() {
    this.entsLoading = true;
    const r = await this.api.get(`offers/${this.o.id}/entitlements`, { filter: this.entFilter.filter, keyword: this.entFilter.keyword?.trim() });
    this.entsLoading = false;
    if (r.success) {
      this.ents = r.data || [];
    }
  }

  async loadResponses() {
    this.respLoading = true;
    const r = await this.api.get(`offers/${this.o.id}/entitlements`, { filter: this.respFilter ? `response:${this.respFilter}` : null });
    this.respLoading = false;
    if (r.success) {
      this.responses = r.data || [];
    }
  }

  pickResponse(id: string | null) {
    this.respFilter = id;
    this.loadResponses();
  }

  computeEntitlements() {
    this.step('entitlements/compute');
  }

  async uploadEntitlements(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file) {
      const upload = await readFileAsUpload(file);
      await this.step('entitlements/upload', { fileString: upload.fileString, fileName: upload.fileName });
    }
    input.value = '';
  }

  creditRights() {
    const s = this.o.entitlementSummary;
    this.step('entitlements/credit', undefined, {
      msg: `Credit ${this.qty(s?.rights)} rights (${this.o.rightsStockCode || this.o.stockCode + '-R'}) to ${this.qty(s?.accounts)} clients? Clients are told and the offer can open.`,
      title: 'Credit rights', ok: 'Credit rights',
    });
  }

  async remind() {
    const n = this.o.entitlementSummary?.noResponse || 0;
    const offer = await this.step('remind', undefined, {
      msg: `Send a reminder to the ${this.qty(n)} clients who have not responded yet?`, title: 'Remind clients', ok: 'Send reminders',
    });
    if (offer) {
      this.notify.info(`${this.qty(offer.result?.reminded)} clients reminded.`, 'Reminders sent');
    }
  }

  get responseChips(): { id: string | null; label: string; count: number | null }[] {
    const s = this.o.entitlementSummary || {};
    return [
      { id: null, label: 'All', count: s.accounts ?? null },
      { id: 'NONE', label: 'No response', count: s.noResponse ?? null },
      { id: 'ALL', label: 'Took up all', count: null },
      { id: 'PART', label: 'Took up part', count: null },
      { id: 'ALL_PLUS_EXTRA', label: 'All + extra', count: null },
    ];
  }

  byMatchList(): { key: string; count: number }[] {
    const b = this.o.entitlementSummary?.byMatch || {};
    return Object.keys(b).filter((k) => b[k]).map((k) => ({ key: k, count: b[k] }));
  }
}
