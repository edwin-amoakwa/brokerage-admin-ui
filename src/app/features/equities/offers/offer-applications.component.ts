import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { pageParams } from '../../../core/api-response';
import { EntityPickerComponent } from '../../../shared/entity-picker/entity-picker.component';
import { OfferPart, appSeverity } from './offer-ui';

/**
 * The Applications tab: the offer's applications, applying or changing one for a client, and deciding the
 * cancel and lower requests (the API says on each request what this user may do with it).
 */
@Component({
  selector: 'app-offer-applications',
  imports: [
    FormsModule, DatePipe, DecimalPipe, ButtonModule, DialogModule, InputNumberModule, InputTextModule, SelectModule, TableModule, TagModule,
    TextareaModule, EntityPickerComponent,
  ],
  templateUrl: './offer-applications.component.html',
  styleUrl: './offers.component.scss',
})
export class OfferApplicationsComponent extends OfferPart implements OnChanges {
  /** Status and keyword; the page keeps it (and sets it to show the waiting requests). */
  @Input({ required: true }) appFilter: any;

  readonly appSeverity = appSeverity;
  readonly applicationStatuses = [
    { id: 'REQUESTS', itemName: 'Cancel or lower requests' },
    { id: 'SUBMITTED', itemName: 'Cash held' },
    { id: 'PAID', itemName: 'Paid, waiting for allotment' },
    { id: 'ALLOTTED', itemName: 'Allotted, waiting for shares' },
    { id: 'REJECTED', itemName: 'Not allotted, refunded' },
    { id: 'CREDITED', itemName: 'Shares in portfolio' },
    { id: 'CANCELLED', itemName: 'Cancelled' },
    { id: 'REFUNDED', itemName: 'Offer withdrawn, refunded' },
  ];

  apps: any[] = [];
  appsTotal = 0;
  appsFirst = 0;
  appsLoading = false;
  private appsEvent: any = { first: 0, rows: 25 };
  /** The apply / change dialog. */
  applyForm: any = null;
  /** The open application, with its steps and history. */
  appDetail: any = null;
  /** The reason prompt for a staff cancel request or a decline: { kind: 'cancel' | 'decline', row, note }. */
  requestNote: any = null;

  /** The table loads itself when the tab opens; after that the list follows the offer and the filter. */
  ngOnChanges(changes: SimpleChanges) {
    if (Object.values(changes).some((change) => !change.firstChange)) {
      this.reloadApps();
    }
  }

  reloadApps() {
    this.appsFirst = 0;
    this.loadApps({ ...this.appsEvent, first: 0 });
  }

  async loadApps(event: any) {
    this.appsEvent = event;
    this.appsLoading = true;
    const r = await this.api.get(`offers/${this.o.id}/applications`, {
      status: this.appFilter.status, keyword: this.appFilter.keyword?.trim(), ...pageParams(event, 25),
    });
    this.appsLoading = false;
    if (r.success) {
      this.apps = r.data || [];
      this.appsTotal = r.pager?.totalRecords ?? this.apps.length;
    }
  }

  get showResultColumns(): boolean {
    return ['ALLOTMENT_UPLOADED', 'ALLOTTED', 'COMPLETED'].includes(this.o.status);
  }

  // ---- apply or change for a client

  openApply() {
    this.applyForm = { account: null, check: null, shares: null, rightsTakenUp: null, extraShares: null, editing: null };
  }

  openChange(row: any) {
    this.applyForm = {
      account: { id: row.accountId, accountCode: row.accountCode, accountName: row.accountName, displayName: `${row.accountCode} - ${row.accountName}` }, check: null, editing: row,
      shares: row.shares, rightsTakenUp: row.rightsTakenUp, extraShares: row.extraShares,
    };
    this.checkAccount();
  }

  async pickApplyAccount(account: any) {
    this.applyForm.account = account;
    this.applyForm.check = null;
    if (account?.id) {
      await this.checkAccount();
    }
  }

  private async checkAccount() {
    const f = this.applyForm;
    const r = await this.api.get(`offers/${this.o.id}/account-check`, { accountId: f.account.id });
    if (r.success && this.applyForm === f) {
      f.check = r.data;
      const ex = r.data?.existingApplication;
      if (!f.editing && ex && ex.canChange) {
        // one application per account: saving changes it
        f.shares = ex.shares;
        f.rightsTakenUp = ex.rightsTakenUp;
        f.extraShares = ex.extraShares;
      }
      if (this.isRights && !f.editing && !ex && f.rightsTakenUp == null && r.data?.rightsHeld) {
        f.rightsTakenUp = r.data.rightsHeld;
      }
    }
  }

  get applyAmount(): number {
    const f = this.applyForm;
    if (!f) {
      return 0;
    }
    const shares = this.isRights ? (f.rightsTakenUp || 0) + (f.extraShares || 0) : f.shares || 0;
    return shares > 0 ? shares * (this.o.offerPrice || 0) + (this.o.applicationFee || 0) : 0;
  }

  /** A change to a lower amount: it becomes a request two staff approve. */
  get applyLowers(): boolean {
    const f = this.applyForm;
    return !!f?.editing && this.applyAmount > 0 && this.applyAmount < (f.editing.amount || 0);
  }

  get extraBlocked(): boolean {
    const f = this.applyForm;
    if (!f || !this.o.extraAllowed) {
      return true;
    }
    const held = f.check?.rightsHeld;
    return held != null && (f.rightsTakenUp || 0) < held;
  }

  async saveApply() {
    const f = this.applyForm;
    if (!f) {
      return;
    }
    const body: any = this.isRights
      ? { accountId: f.account?.id, rightsTakenUp: f.rightsTakenUp || 0, extraShares: this.extraBlocked ? 0 : f.extraShares || 0 }
      : { accountId: f.account?.id, shares: f.shares || 0 };
    const saved = await this.busy.run(async () => {
      const r = f.editing ? await this.api.put(`offers/applications/${f.editing.id}`, body) : await this.api.post(`offers/${this.o.id}/applications`, body);
      return r.success ? r.data : null;
    });
    if (saved) {
      this.applyForm = null;
      if (saved.changeRequest) {
        this.notify.info(`${saved.changeRequest.summary}. You count as the check; a second person with the approve permission approves it, and the cash is released then.`, 'Sent for approval');
      }
      this.reload();
    }
  }

  // ---- one application and its cancel or lower request

  async openApplication(row: any) {
    const r = await this.api.get(`offers/applications/${row.id}`);
    if (r.success) {
      this.appDetail = r.data;
    }
  }

  /** Staff ask to cancel for the client: they count as the check, and a second person approves it. */
  cancelApplication(row: any) {
    this.requestNote = { kind: 'cancel', row, note: '' };
  }

  declineRequest(row: any) {
    this.requestNote = { kind: 'decline', row, note: '' };
  }

  async sendRequestNote() {
    const prompt = this.requestNote;
    if (prompt && (await this.applicationStep(prompt.row, prompt.kind === 'cancel' ? 'cancel' : 'request/decline', { note: prompt.note?.trim() }))) {
      this.requestNote = null;
    }
  }

  checkRequest(row: any) {
    this.applicationStep(row, 'request/check');
  }

  async approveRequest(row: any) {
    const request = row.changeRequest;
    const msg = request.type === 'CANCEL'
      ? `Cancel application ${row.applicationNo} for ${row.accountName}? The held GHS ${this.money(row.amount)} is released to the client.`
      : `Lower application ${row.applicationNo} for ${row.accountName}? ${request.summary}. GHS ${this.money(request.release)} is released to the client.`;
    if (await this.notify.confirm(msg, 'Approve request', 'Approve')) {
      this.applicationStep(row, 'request/approve');
    }
  }

  async withdrawRequest(row: any) {
    if (await this.notify.confirm(`Withdraw the request on application ${row.applicationNo}? The application stays as it is.`, 'Withdraw request', 'Withdraw request')) {
      this.applicationStep(row, 'request/withdraw');
    }
  }

  /** Posts one step on an application, then refreshes the open application and the offer (and with it the list). */
  private async applicationStep(row: any, path: string, body?: any): Promise<boolean> {
    const done = await this.busy.run(async () => (await this.api.post(`offers/applications/${row.id}/${path}`, body)).success);
    if (!done) {
      return false;
    }
    if (this.appDetail?.id === row.id) {
      await this.openApplication(row);
    }
    this.reload();
    return true;
  }
}
