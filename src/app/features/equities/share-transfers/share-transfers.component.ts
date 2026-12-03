import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { TooltipModule } from 'primeng/tooltip';
import { ApiService, today } from '../../../core/api.service';
import { pageParams } from '../../../core/api-response';
import { LookupService } from '../../../core/lookup.service';
import { NotifyService } from '../../../core/notify.service';
import { SessionService } from '../../../core/session.service';
import { EntityPickerComponent } from '../../../shared/entity-picker/entity-picker.component';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';
import { firstOfMonth } from '../equities-shared';

type Direction = 'IN' | 'OUT' | 'INTERNAL';
type ActionKind = 'return' | 'reject' | 'cancel' | 'confirm';

interface FormLine {
  stockId: string | null;
  quantity: number | null;
  costPrice: number | null;
  position?: any;
}

/** One step of the progress tracker. */
interface Step {
  label: string;
  sub: string;
  state: 'done' | 'current' | 'todo';
}

export const APPROVE_PERMISSION = 'equities.share-transfer-approve';

/**
 * Share transfers: shares moving into or out of client accounts outside of trading (from another broker,
 * to another broker, or between our own accounts). The list, the new/edit form and the detail page with
 * the steps: submit, check documents, approve (not by the maker), send to the CSD, confirm and post.
 */
@Component({
  selector: 'app-share-transfers',
  imports: [
    FormsModule, DatePipe, DecimalPipe, ButtonModule, CheckboxModule, DialogModule, InputNumberModule, InputTextModule,
    SelectModule, TableModule, TagModule, TextareaModule, TooltipModule, EntityPickerComponent, PageHeaderComponent, StatTilesComponent,
  ],
  templateUrl: './share-transfers.component.html',
  styleUrl: './share-transfers.component.scss',
})
export class ShareTransfersComponent implements OnInit {
  private api = inject(ApiService);
  private lookups = inject(LookupService);
  private notify = inject(NotifyService);
  private session = inject(SessionService);

  view: 'list' | 'form' | 'detail' = 'list';

  // list
  rows: any[] = [];
  total = 0;
  first = 0;
  loading = false;
  tiles: StatTile[] = [];
  counts: any = {};
  filter: any = { direction: null, status: null, keyword: '', fromDate: firstOfMonth(), toDate: today() };
  private lastEvent: any = { first: 0, rows: 25 };

  readonly directions = [
    { id: 'IN', itemName: 'Deposit in', text: 'Shares arrive from the client’s account at another broker, or from a registrar certificate.' },
    { id: 'OUT', itemName: 'Transfer out', text: 'Shares leave to the client’s account at another broker. They are locked once approved.' },
    { id: 'INTERNAL', itemName: 'Between accounts', text: 'Move shares between two of our own accounts. Posted on approval, no CSD step.' },
  ];
  readonly statuses = [
    { id: 'DRAFT', itemName: 'Draft' },
    { id: 'SUBMITTED', itemName: 'Waiting for document check' },
    { id: 'VERIFIED', itemName: 'Waiting for approval' },
    { id: 'APPROVED', itemName: 'Approved' },
    { id: 'SENT_TO_CSD', itemName: 'Sent to CSD' },
    { id: 'POSTED', itemName: 'Posted' },
    { id: 'RETURNED', itemName: 'Returned' },
    { id: 'REJECTED', itemName: 'Rejected' },
    { id: 'CANCELLED', itemName: 'Cancelled' },
  ];
  readonly reasons: Record<Direction, string[]> = {
    IN: ['Moving from another broker', 'Dematerialised certificate', 'Estate / inheritance', 'Pledge released'],
    OUT: ['Client leaving', 'Moving part of the portfolio', 'Pledge to a lender'],
    INTERNAL: ['Gift to family member', 'Estate / inheritance', 'Joint to sole account', 'Correction'],
  };
  readonly docTypes = ['Signed transfer instruction', 'Delivering broker statement', 'Share certificate', 'Receiving broker acceptance',
    'Transfer form signed by both owners', 'Gift letter', 'Letters of administration', 'Identification', 'Other'];

  chips: { id: string; label: string; count: number }[] = [];
  chip = 'all';

  // form
  stocks: any[] = [];
  editingId: string | null = null;
  form: any = this.blankForm();
  account: any = null;
  counterAccount: any = null;
  lines: FormLine[] = [];
  saving = false;

  // detail
  t: any = null;
  steps: Step[] = [];
  busy = false;
  action: { kind: ActionKind; title: string; note: string; csdReference: string; settlementDate: string } | null = null;
  upload: { docType: string; file: File | null } = { docType: 'Signed transfer instruction', file: null };

  async ngOnInit() {
    this.stocks = await this.lookups.list('stocks');
    this.loadSummary();
  }

  get canApprove(): boolean {
    return this.session.can(APPROVE_PERMISSION);
  }

  // =================================================================== list

  async loadSummary() {
    const r = await this.api.get('share-transfers/summary');
    if (!r.success) {
      return;
    }
    const s = (this.counts = r.data);
    this.tiles = [
      { label: 'Waiting for document check', value: s.SUBMITTED, format: 'number', tone: s.SUBMITTED ? 'warn' : '' },
      { label: 'Waiting for approval', value: s.VERIFIED, format: 'number', tone: s.VERIFIED ? 'warn' : '', foot: 'The approver cannot be the maker' },
      { label: 'With the CSD', value: (s.APPROVED || 0) + (s.SENT_TO_CSD || 0), format: 'number', foot: 'Approved or sent' },
      { label: 'Posted this month', value: s.postedThisMonth, format: 'number', tone: 'ok' },
      { label: 'Shares locked', value: s.lockedShares, format: 'number', foot: 'On approved transfers out' },
    ];
    this.chips = [
      { id: 'all', label: 'All', count: s.total },
      { id: 'action', label: 'Open', count: s.action },
      { id: 'IN', label: 'Deposits in', count: s.dir_IN },
      { id: 'OUT', label: 'Transfers out', count: s.dir_OUT },
      { id: 'INTERNAL', label: 'Between accounts', count: s.dir_INTERNAL },
      { id: 'RETURNED', label: 'Returned', count: s.RETURNED },
    ];
  }

  /** A chip sets the direction or the status filter; the dropdowns can narrow further. */
  pickChip(id: string) {
    this.chip = id;
    const isDirection = ['IN', 'OUT', 'INTERNAL'].includes(id);
    this.filter.direction = isDirection ? id : null;
    this.filter.status = id === 'action' ? 'action' : id === 'RETURNED' ? 'RETURNED' : null;
    if (id === 'action' || id === 'RETURNED') {
      // open items are worth seeing whenever they were raised
      this.filter.fromDate = '';
      this.filter.toDate = '';
    }
    this.reload();
  }

  reload() {
    this.first = 0;
    this.load({ ...this.lastEvent, first: 0 });
  }

  async load(event: any) {
    this.lastEvent = event;
    this.loading = true;
    const r = await this.api.get('share-transfers', { ...this.clean(this.filter), ...pageParams(event, 25) });
    this.loading = false;
    if (r.success) {
      this.rows = r.data;
      this.total = r.pager?.totalRecords ?? this.rows.length;
    }
  }

  private clean(f: any): any {
    const out: any = {};
    Object.keys(f).forEach((k) => {
      if (f[k] !== null && f[k] !== '' && f[k] !== undefined) {
        out[k] = f[k];
      }
    });
    return out;
  }

  statusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    switch (status) {
      case 'POSTED':
        return 'success';
      case 'SUBMITTED':
      case 'VERIFIED':
        return 'warn';
      case 'APPROVED':
      case 'SENT_TO_CSD':
        return 'info';
      case 'RETURNED':
      case 'REJECTED':
        return 'danger';
      default:
        return 'secondary';
    }
  }

  directionSeverity(d: string): 'success' | 'warn' | 'secondary' {
    return d === 'IN' ? 'success' : d === 'OUT' ? 'warn' : 'secondary';
  }

  // =================================================================== form

  private blankForm(): any {
    return { direction: 'IN' as Direction, counterparty: '', counterpartyCsdAccount: '', reason: 'Moving from another broker', notes: '', notifyClient: true };
  }

  newTransfer() {
    this.editingId = null;
    this.form = this.blankForm();
    this.account = null;
    this.counterAccount = null;
    this.lines = [{ stockId: null, quantity: null, costPrice: null }];
    this.view = 'form';
  }

  editTransfer() {
    const t = this.t;
    this.editingId = t.id;
    this.form = {
      direction: t.direction, counterparty: t.counterparty || '', counterpartyCsdAccount: t.counterpartyCsdAccount || '',
      reason: t.reason || '', notes: t.notes || '', notifyClient: t.notifyClient,
    };
    this.account = { id: t.accountId, accountCode: t.accountCode, accountName: t.accountName };
    this.counterAccount = t.counterAccountId ? { id: t.counterAccountId, accountCode: t.counterAccountCode, accountName: t.counterAccountName } : null;
    this.lines = t.lines.map((l: any) => ({ stockId: l.stockId, quantity: l.quantity, costPrice: t.direction === 'IN' ? l.costPrice : null }));
    this.view = 'form';
    this.lines.forEach((l) => this.refreshPosition(l));
  }

  setDirection(d: Direction) {
    if (this.form.direction === d) {
      return;
    }
    this.form.direction = d;
    this.form.reason = this.reasons[d][0];
    this.lines.forEach((l) => this.refreshPosition(l));
  }

  directionText(d: string): string {
    return this.directions.find((x) => x.id === d)?.text || '';
  }

  selectAccount(a: any) {
    this.account = a;
    this.lines.forEach((l) => this.refreshPosition(l));
  }

  addLine() {
    this.lines = [...this.lines, { stockId: null, quantity: null, costPrice: null }];
  }

  removeLine(i: number) {
    this.lines = this.lines.filter((_, j) => j !== i);
  }

  /** What the account holds of the stock, so a transfer out shows what is free to move. */
  async refreshPosition(line: FormLine) {
    line.position = null;
    if (!this.account?.id || !line.stockId) {
      return;
    }
    const r = await this.api.get('share-transfers/position', { accountId: this.account.id, stockId: line.stockId });
    if (r.success) {
      line.position = r.data;
    }
  }

  lineCheck(line: FormLine): { text: string; bad: boolean } | null {
    const p = line.position;
    if (!p || this.form.direction === 'IN') {
      return null;
    }
    const q = line.quantity || 0;
    if (q > p.available) {
      return { text: `Only ${this.fmt(p.available)} free (${this.fmt(p.held)} held)`, bad: true };
    }
    return { text: `${this.fmt(p.held)} held · ${this.fmt(p.available - q)} free after`, bad: false };
  }

  get totalQuantity(): number {
    return this.lines.reduce((s, l) => s + (l.quantity || 0), 0);
  }

  get totalValue(): number {
    return this.lines.reduce((s, l) => s + (l.quantity || 0) * (l.position?.marketPrice || 0), 0);
  }

  get effect(): string {
    switch (this.form.direction as Direction) {
      case 'IN':
        return 'When posted, each stock is added to the holding at the cost price entered (no fees). A blank cost uses the market price on the posting date and the line is flagged.';
      case 'OUT':
        return 'When approved, these shares are locked so sell orders cannot use them. When the CSD confirms, they leave the holding at average cost; no gain or loss is booked.';
      default:
        return 'When approved, the shares are posted out of the first account and into the receiving account in one step, at the current average cost.';
    }
  }

  private payload(): any {
    return {
      ...this.form,
      accountId: this.account?.id || null,
      counterAccountId: this.form.direction === 'INTERNAL' ? this.counterAccount?.id || null : null,
      lines: this.lines.filter((l) => l.stockId).map((l) => ({ stockId: l.stockId, quantity: l.quantity || 0, costPrice: l.costPrice || 0 })),
    };
  }

  async save(submit: boolean) {
    if (this.saving) {
      return;
    }
    this.saving = true;
    try {
      const r = this.editingId
        ? await this.api.put(`share-transfers/${this.editingId}`, this.payload())
        : await this.api.post('share-transfers', this.payload());
      if (!r.success) {
        return;
      }
      let detail = r.data;
      if (submit) {
        const s = await this.api.post(`share-transfers/${detail.id}/submit`);
        if (s.success) {
          detail = s.data;
        } else {
          // saved as a draft; stay on it so the problem can be fixed
          this.editingId = detail.id;
        }
      }
      this.showDetail(detail);
      this.loadSummary();
    } finally {
      this.saving = false;
    }
  }

  cancelForm() {
    this.view = this.editingId && this.t ? 'detail' : 'list';
  }

  // ================================================================= detail

  async open(row: any) {
    const r = await this.api.get(`share-transfers/${row.id}`);
    if (r.success) {
      this.showDetail(r.data);
    }
  }

  private showDetail(t: any) {
    this.t = t;
    this.steps = this.buildSteps(t);
    this.view = 'detail';
  }

  backToList() {
    this.view = 'list';
    this.t = null;
    this.reload();
    this.loadSummary();
  }

  private buildSteps(t: any): Step[] {
    const internal = t.direction === 'INTERNAL';
    const defs = [
      { key: 'SUBMITTED', label: 'Submitted', sub: t.requestedByInvestor ? 'Client, in the app' : t.makerName || 'Back office' },
      { key: 'VERIFIED', label: 'Documents checked', sub: t.verifiedBy || 'Operations' },
      { key: 'APPROVED', label: 'Approved', sub: t.checkerName || 'Checker' },
      ...(internal ? [] : [{ key: 'SENT_TO_CSD', label: 'Sent to CSD', sub: 'Instruction out' }]),
      { key: 'POSTED', label: 'Posted', sub: t.csdReference ? `CSD ${t.csdReference}` : 'On the holding' },
    ];
    const order = ['DRAFT', 'SUBMITTED', 'VERIFIED', 'APPROVED', 'SENT_TO_CSD', 'POSTED'];
    const reached = order.indexOf(t.status === 'RETURNED' ? 'DRAFT' : t.status);
    return defs.map((d) => {
      const i = order.indexOf(d.key);
      const state: Step['state'] = reached >= i ? 'done' : reached === i - 1 || (d.key === 'POSTED' && internal && reached === 3) ? 'current' : 'todo';
      return { label: d.label, sub: d.sub, state };
    });
  }

  /** The main action for the current step, if this user may take it. */
  get nextAction(): { label: string; text: string; run: () => void; disabledReason?: string } | null {
    const t = this.t;
    if (!t) {
      return null;
    }
    switch (t.status) {
      case 'DRAFT':
      case 'RETURNED':
        return { label: 'Submit for checking', text: t.status === 'RETURNED' ? `Returned: ${t.statusNote || ''}. Fix it, then submit again.` : 'Check the details and documents, then submit.', run: () => this.step('submit') };
      case 'SUBMITTED':
        return { label: 'Documents checked', text: 'Confirm the documents match the transfer. On a client request you become its maker.', run: () => this.step('verify') };
      case 'VERIFIED':
        return {
          label: t.direction === 'INTERNAL' ? 'Approve and post' : 'Approve',
          text: t.direction === 'OUT' ? 'Approving locks the shares so they cannot be sold.' : t.direction === 'INTERNAL' ? 'Approving posts both accounts straight away.' : 'Approving lets operations send the instruction to the CSD.',
          run: () => this.step('approve'),
          disabledReason: !this.canApprove ? 'You do not have the approve permission' : t.isMaker ? 'You prepared or checked this transfer, so someone else has to approve it' : undefined,
        };
      case 'APPROVED':
        return { label: 'Mark as sent to CSD', text: 'Send the transfer instruction to the CSD. Nothing moves on the holding yet.', run: () => this.step('sent') };
      case 'SENT_TO_CSD':
        return {
          label: 'Confirm and post', text: 'Enter the CSD reference once the shares have moved. Posting updates the holding and tells the client.',
          run: () => this.openAction('confirm'), disabledReason: !this.canApprove ? 'You do not have the approve permission' : undefined,
        };
      default:
        return null;
    }
  }

  get canReturn(): boolean {
    return this.t && ['SUBMITTED', 'VERIFIED'].includes(this.t.status);
  }

  get isOpen(): boolean {
    return this.t && !['POSTED', 'REJECTED', 'CANCELLED'].includes(this.t.status);
  }

  async step(path: 'submit' | 'verify' | 'approve' | 'sent') {
    if (this.busy) {
      return;
    }
    if (path === 'approve') {
      const msg = this.t.direction === 'INTERNAL'
        ? `Approve ${this.t.transferNo}? The shares move between the accounts now.`
        : `Approve ${this.t.transferNo}?`;
      if (!(await this.notify.confirm(msg, 'Approve share transfer', 'Approve'))) {
        return;
      }
    }
    this.busy = true;
    try {
      const r = await this.api.post(`share-transfers/${this.t.id}/${path}`);
      if (r.success) {
        this.showDetail(r.data);
      }
    } finally {
      this.busy = false;
    }
  }

  openAction(kind: ActionKind) {
    const titles: Record<ActionKind, string> = {
      return: 'Return for correction', reject: 'Reject transfer', cancel: 'Cancel transfer', confirm: 'Record CSD confirmation',
    };
    this.action = { kind, title: titles[kind], note: '', csdReference: '', settlementDate: today() };
  }

  async runAction() {
    if (!this.action || this.busy) {
      return;
    }
    const a = this.action;
    this.busy = true;
    try {
      const r = await this.api.post(`share-transfers/${this.t.id}/${a.kind}`, { note: a.note, csdReference: a.csdReference, settlementDate: a.settlementDate });
      if (r.success) {
        this.action = null;
        this.showDetail(r.data);
      }
    } finally {
      this.busy = false;
    }
  }

  // ============================================================== documents

  pickFile(event: Event) {
    const input = event.target as HTMLInputElement;
    this.upload.file = input.files?.[0] || null;
  }

  async uploadDocument(input: HTMLInputElement) {
    const file = this.upload.file;
    if (!file || this.busy) {
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      this.notify.error('That file is over 10 MB.');
      return;
    }
    this.busy = true;
    try {
      const data = await this.toBase64(file);
      const r = await this.api.post(`share-transfers/${this.t.id}/documents`, { docType: this.upload.docType, fileName: file.name, contentType: file.type, data });
      if (r.success) {
        this.showDetail(r.data);
        this.upload.file = null;
        input.value = '';
      }
    } finally {
      this.busy = false;
    }
  }

  async download(doc: any) {
    const r = await this.api.get(`share-transfers/${this.t.id}/documents/${doc.id}`);
    if (!r.success) {
      return;
    }
    const bytes = atob(r.data.data);
    const buffer = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      buffer[i] = bytes.charCodeAt(i);
    }
    const url = URL.createObjectURL(new Blob([buffer], { type: r.data.contentType || 'application/octet-stream' }));
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async removeDocument(doc: any) {
    if (!(await this.notify.confirm(`Remove "${doc.fileName}"?`, 'Remove document', 'Remove'))) {
      return;
    }
    const r = await this.api.delete(`share-transfers/${this.t.id}/documents/${doc.id}`);
    if (r.success) {
      this.showDetail(r.data);
    }
  }

  private toBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || '');
        resolve(s.substring(s.indexOf(',') + 1));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  fmt(n: number): string {
    return (n || 0).toLocaleString('en-GB');
  }
}
