import { DatePipe } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ApiService, today } from '../../../core/api.service';
import { LookupService } from '../../../core/lookup.service';
import { NotifyService } from '../../../core/notify.service';
import { SessionService } from '../../../core/session.service';

/**
 * An investor's ML/TF (AML) risk rating: the scored risk sheet, the inputs the
 * KYC form may not have, the sanctions and adverse media screening log, the
 * approvals the rating needs, and the periodic reviews. Shown on the AML Risk
 * Ratings page, the verification screen and the investor profile.
 *
 *   <app-aml-risk-panel [investorId]="investor.id" (changed)="reload()" />
 *
 * This is not the investment risk questionnaire (Investor Risk Assessment).
 */
@Component({
  selector: 'app-aml-risk-panel',
  imports: [DatePipe, FormsModule, ButtonModule, CheckboxModule, InputTextModule, SelectModule, TextareaModule],
  templateUrl: './aml-risk-panel.component.html',
  styleUrl: './aml-risk-panel.component.scss',
})
export class AmlRiskPanelComponent implements OnChanges {
  private api = inject(ApiService);
  private lookups = inject(LookupService);
  private notify = inject(NotifyService);
  private session = inject(SessionService);

  @Input() investorId = '';
  /** Emits the view when it loads and after anything that can change the rating or its approval. */
  @Output() changed = new EventEmitter<any>();

  readonly canWork = this.session.can('accounts.aml-risk');
  readonly canApprove = this.session.can('accounts.aml-approve');
  readonly canSeniorApprove = this.session.can('accounts.aml-senior-approve');

  view: any = null;
  loading = false;
  busy = '';

  occupationCategories: any[] = [];
  regions: any[] = [];
  channels: any[] = [];
  paymentModes: any[] = [];
  screeningTypes: any[] = [];
  screeningResults: any[] = [];
  ratings: any[] = [];

  inputs: any = {};
  screening: any = null;
  manual: any = null;
  review: any = null;
  showHistory = false;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['investorId']) {
      this.load();
    }
  }

  async load() {
    this.view = null;
    this.screening = this.manual = this.review = null;
    if (!this.investorId) {
      return;
    }
    this.loading = true;
    const [response, enums] = await Promise.all([
      this.api.get(`aml/investors/${this.investorId}`),
      Promise.all(['OccupationCategory', 'GhanaRegion', 'OnboardingChannel', 'PaymentMode', 'AmlScreeningType', 'AmlScreeningResult', 'AmlRiskRating']
        .map((name) => this.lookups.enum(name))),
    ]);
    this.loading = false;
    [this.occupationCategories, this.regions, this.channels, this.paymentModes, this.screeningTypes, this.screeningResults, this.ratings] = enums;
    if (response.success) {
      this.setView(response.data);
    }
  }

  private setView(view: any) {
    this.view = view;
    this.inputs = { ...view.inputs };
    this.changed.emit(view);
  }

  get assessment(): any {
    return this.view?.assessment;
  }

  tone(rating: string | null | undefined): string {
    return rating === 'HIGH' ? 'high' : rating === 'MEDIUM' ? 'medium' : rating === 'LOW' ? 'low' : 'none';
  }

  monitoringText(policy: any): string {
    if (!policy) {
      return '-';
    }
    return policy.monitoringMonths > 0 ? `Every ${this.months(policy.monitoringMonths)}` : 'Continuous';
  }

  months(count: number): string {
    if (count % 12 === 0) {
      const years = count / 12;
      return years === 1 ? 'year' : `${years} years`;
    }
    return count === 1 ? 'month' : `${count} months`;
  }

  private async run(key: string, call: Promise<any>): Promise<boolean> {
    this.busy = key;
    const response = await call;
    this.busy = '';
    if (response.success) {
      this.setView(response.data);
    }
    return response.success;
  }

  saveInputs() {
    return this.run('inputs', this.api.put(`aml/investors/${this.investorId}/inputs`, this.inputs));
  }

  reassess() {
    return this.run('assess', this.api.post(`aml/investors/${this.investorId}/assess`));
  }

  openScreening() {
    this.screening = { screeningType: null, result: null, screeningDate: today(), source: '', notes: '' };
  }

  async saveScreening() {
    if (!this.screening.screeningType || !this.screening.result) {
      this.notify.warn('Select what was screened and the result', 'Required');
      return;
    }
    if (this.screening.result === 'CONFIRMED_MATCH') {
      const ok = await this.notify.confirm(
        'A confirmed match rates this investor High risk and puts the rating before the AMLRO and senior management. Record it?',
        'Confirmed match', 'Record');
      if (!ok) {
        return;
      }
    }
    if (await this.run('screening', this.api.post(`aml/investors/${this.investorId}/screenings`, this.screening))) {
      this.screening = null;
    }
  }

  async approve(senior: boolean) {
    const a = this.assessment;
    const who = senior ? 'senior management' : 'compliance officer';
    const ok = await this.notify.confirm(
      `Approve the ${a.finalRatingName} risk rating for ${this.view.investorName} as ${who}?`, 'Approve risk rating', 'Approve');
    if (ok) {
      await this.run(senior ? 'senior' : 'compliance', this.api.post(`aml/investors/${this.investorId}/${senior ? 'senior-approve' : 'approve'}`));
    }
  }

  openManual() {
    this.manual = { rating: this.assessment?.manualRating || null, reason: '' };
  }

  async saveManual() {
    if (!this.manual.rating || !this.manual.reason.trim()) {
      this.notify.warn('Select the rating and give the reason', 'Required');
      return;
    }
    if (await this.run('manual', this.api.put(`aml/investors/${this.investorId}/manual-rating`, this.manual))) {
      this.manual = null;
    }
  }

  clearManual() {
    return this.run('manual', this.api.put(`aml/investors/${this.investorId}/manual-rating`, {}));
  }

  openReview() {
    this.review = { note: '', kycConfirmed: false };
  }

  async saveReview() {
    if (!this.review.note.trim()) {
      this.notify.warn('Note what the review found', 'Required');
      return;
    }
    if (await this.run('review', this.api.post(`aml/investors/${this.investorId}/reviews`, this.review))) {
      this.review = null;
    }
  }
}
