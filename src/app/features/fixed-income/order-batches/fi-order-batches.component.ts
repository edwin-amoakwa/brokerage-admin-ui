import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TabsModule } from 'primeng/tabs';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { ApiService, today } from '../../../core/api.service';
import { pageParams } from '../../../core/api-response';
import { LookupService } from '../../../core/lookup.service';
import { NotifyService } from '../../../core/notify.service';
import { EntityPickerComponent } from '../../../shared/entity-picker/entity-picker.component';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { FixedIncomeOptionsService, orderStatusSeverity } from '../fixed-income-options.service';

/**
 * Fixed-income order batches (JSF fixed-income/fixed-income-order-batching.xhtml).
 * Pending orders are grouped into batches by asset sub class; each batch can
 * be viewed, exported, deleted (while unexecuted), or executed in one go to
 * create executions for every open order in the batch.
 */
@Component({
  selector: 'app-fi-order-batches',
  imports: [
    FormsModule,
    DatePipe,
    DecimalPipe,
    ButtonModule,
    DialogModule,
    InputNumberModule,
    InputTextModule,
    SelectModule,
    TableModule,
    TabsModule,
    TagModule,
    TooltipModule,
    EntityPickerComponent,
    PageHeaderComponent,
  ],
  templateUrl: './fi-order-batches.component.html',
  styleUrl: './fi-order-batches.component.scss',
})
export class FiOrderBatchesComponent implements OnInit {
  private api = inject(ApiService);
  private lookups = inject(LookupService);
  private options = inject(FixedIncomeOptionsService);
  private notify = inject(NotifyService);

  tab = 'pending';
  pending: any[] = [];
  pendingTotal = 0;
  loadingPending = false;
  pendingEvent: any = { first: 0, rows: 20 };
  batches: any[] = [];
  batchTotal = 0;
  loadingBatches = false;
  batchEvent: any = { first: 0, rows: 20 };
  batching = false;
  batch: any = null;
  severity = orderStatusSeverity;

  markets: any[] = [];
  execTypes: any[] = [];
  currencies: any[] = [];

  execVisible = false;
  executing = false;
  execBatch: any = null;
  execSecurity: any = null;
  execForm: any = null;
  execRows: any[] = [];

  async ngOnInit() {
    const [markets, execTypes, options] = await Promise.all([
      this.lookups.enum('FIMarketType'),
      this.lookups.enum('ExecType'),
      this.options.load(),
    ]);
    this.markets = markets;
    this.execTypes = execTypes;
    this.currencies = options.currencies;
  }

  async loadPending(event: any) {
    this.pendingEvent = event;
    this.loadingPending = true;
    const response = await this.api.get('fixed-income-order-batches/pending-orders', pageParams(event));
    this.loadingPending = false;
    if (response.success) {
      this.pending = response.data;
      this.pendingTotal = response.pager?.totalRecords ?? this.pending.length;
    }
  }

  async loadBatches(event: any) {
    this.batchEvent = event;
    this.loadingBatches = true;
    const response = await this.api.get('fixed-income-order-batches', pageParams(event));
    this.loadingBatches = false;
    if (response.success) {
      this.batches = response.data;
      this.batchTotal = response.pager?.totalRecords ?? this.batches.length;
    }
  }

  async batchPending() {
    if (!(await this.notify.confirm('Group un-batched pending orders into batches by fixed income security?', 'Batch pending orders', 'Batch'))) {
      return;
    }
    this.batching = true;
    const response = await this.api.post('fixed-income-order-batches');
    this.batching = false;
    if (response.success) {
      const created: any[] = Array.isArray(response.data) ? response.data : (response.data ? [response.data] : []);
      this.loadPending(this.pendingEvent);
      this.loadBatches(this.batchEvent);
      if (created.length === 1) {
        this.batch = created[0];
      } else {
        this.tab = 'batches';
      }
    }
  }

  async view(id: string) {
    const response = await this.api.get(`fixed-income-order-batches/${id}`);
    if (response.success) {
      this.batch = response.data;
    }
  }

  close() {
    this.batch = null;
    this.loadPending(this.pendingEvent);
    this.loadBatches(this.batchEvent);
  }

  async removeOrder(row: any) {
    if (await this.notify.confirm(`Remove order ${row.orderNo} from this batch?`, 'Remove order', 'Remove')) {
      const response = await this.api.delete(`fixed-income-order-batches/${this.batch.id}/orders/${row.id}`);
      if (response.success) {
        this.batch = response.data;
        this.loadPending(this.pendingEvent);
        this.loadBatches(this.batchEvent);
      }
    }
  }

  async deleteBatch(row: any) {
    if (await this.notify.confirmDelete('this batch (its orders go back to un-batched)')) {
      const response = await this.api.delete(`fixed-income-order-batches/${row.id}`);
      if (response.success) {
        if (this.batch?.id === row.id) {
          this.batch = null;
        }
        this.tab = 'batches';
        this.loadPending(this.pendingEvent);
        this.loadBatches(this.batchEvent);
      }
    }
  }

  batchLabel(b: any): string {
    return b?.fixedIncomeName || b?.batchTags || 'No Security';
  }

  batchStatusLabel(b: any): string {
    if (b?.batchLocked) {
      return 'Executed';
    }
    if ((b?.ordersExecuted || 0) > 0) {
      return 'Partial';
    }
    return 'Pending';
  }

  batchStatusSeverity(b: any): 'success' | 'info' | 'warn' {
    if (b?.batchLocked) {
      return 'success';
    }
    if ((b?.ordersExecuted || 0) > 0) {
      return 'info';
    }
    return 'warn';
  }

  isOpenOrder(o: any): boolean {
    return ['PENDING', 'SUBMITTED', 'PARTIALLY_FILLED'].includes(o?.orderStatus) && this.effectiveLeft(o) > 0;
  }

  get hasExecutableOrders(): boolean {
    return !!this.batch && !this.batch.batchLocked && (this.batch.orders || []).some((o: any) => this.isOpenOrder(o));
  }

  private effectiveLeft(o: any): number {
    if ((o?.amountLeft || 0) > 0) {
      return o.amountLeft;
    }
    return (o?.amountSold || 0) <= 0 ? (o?.amount || 0) : 0;
  }

  async openExecute(row: any) {
    let target = row;
    if (!target?.orders) {
      const response = await this.api.get(`fixed-income-order-batches/${row.id}`);
      if (!response.success || !response.data) {
        return;
      }
      target = response.data;
    }
    const openOrders = (target.orders || []).filter((o: any) => this.isOpenOrder(o));
    if (!openOrders.length) {
      this.notify.warn('All orders in this batch are already executed or closed');
      return;
    }
    const batchSec = target.fixedIncomeId
      ? { id: target.fixedIncomeId, displayName: target.fixedIncomeName, currency: target.currency }
      : null;
    this.execBatch = target;
    this.execSecurity = batchSec;
    this.execForm = {
      valueDate: today(),
      market: 'PRIMARY',
      currency: target.currency || 'GHS',
      executionType: 'FILL',
      price: 100,
      ytm: null,
      transferredDate: today(),
      notes: '',
    };
    this.execRows = openOrders.map((o: any) => {
      const left = this.effectiveLeft(o);
      return {
        orderId: o.id,
        orderNo: o.orderNo,
        accountName: o.accountName,
        buySellName: o.buySellName,
        amount: o.amount,
        amountLeft: left,
        security: o.fixedIncomeId ? { id: o.fixedIncomeId, displayName: o.fixedIncomeName } : batchSec,
        cost: left,
        faceValue: left,
        price: 100,
        ytm: o.yield || null,
        transferredDate: today(),
        notes: '',
      };
    });
    this.execVisible = true;
  }

  onDefaultSecuritySelected(sec: any) {
    this.execSecurity = sec;
    if (!sec) {
      return;
    }
    if (sec.currency) {
      this.execForm.currency = sec.currency;
    }
    for (const row of this.execRows) {
      if (!row.security) {
        row.security = sec;
      }
    }
  }

  applySecurityToAll() {
    if (!this.execSecurity) {
      return;
    }
    for (const row of this.execRows) {
      row.security = this.execSecurity;
    }
  }

  onMarketChange() {
    for (const row of this.execRows) {
      if (this.execForm.market === 'SECONDARY') {
        this.recalcRowCost(row);
      } else {
        row.cost = row.amountLeft;
      }
    }
  }

  recalcRowCost(row: any) {
    const fv = Number(row.faceValue) || 0;
    const price = Number(row.price) || 0;
    row.cost = +((fv * price) / 100).toFixed(5);
  }

  applyDefaultSecondary() {
    for (const row of this.execRows) {
      if (this.execForm.price > 0) {
        row.price = this.execForm.price;
      }
      if (this.execForm.ytm !== null && this.execForm.ytm !== undefined) {
        row.ytm = this.execForm.ytm;
      }
      this.recalcRowCost(row);
    }
  }

  async confirmExecute() {
    if (!this.execBatch || !this.execForm) {
      return;
    }
    if (!this.execForm.valueDate) {
      this.notify.warn('Enter the transaction date');
      return;
    }
    for (const row of this.execRows) {
      if (!row.security && !this.execSecurity) {
        this.notify.warn(`Select a security for order ${row.orderNo} (or pick a default security)`);
        return;
      }
      if (!(Number(row.cost) > 0)) {
        this.notify.warn(`Enter a valid cost for order ${row.orderNo}`);
        return;
      }
      if (this.execForm.market === 'SECONDARY') {
        if (!(Number(row.faceValue) > 0) || !(Number(row.price) > 0) || row.ytm === null || row.ytm === undefined) {
          this.notify.warn(`Enter face value, price and YTM % for order ${row.orderNo}`);
          return;
        }
      }
      if (this.execForm.market === 'TRANSFER' && !(row.transferredDate || this.execForm.transferredDate)) {
        this.notify.warn(`Enter transfer date for order ${row.orderNo}`);
        return;
      }
    }

    const label = this.batchLabel(this.execBatch);
    const ok = await this.notify.confirm(
      `Execute ${this.execRows.length} order(s) in this ${label} batch?`,
      'Execute batch',
      'Execute',
    );
    if (!ok) {
      return;
    }

    this.executing = true;
    const payload = {
      fixedIncomeId: this.execSecurity?.id ?? null,
      valueDate: this.execForm.valueDate,
      market: this.execForm.market,
      currency: this.execForm.currency,
      executionType: this.execForm.executionType,
      ytm: this.execForm.ytm,
      price: this.execForm.price,
      transferredDate: this.execForm.transferredDate,
      notes: this.execForm.notes,
      orders: this.execRows.map((r) => ({
        orderId: r.orderId,
        fixedIncomeId: r.security?.id ?? null,
        cost: r.cost,
        faceValue: r.faceValue,
        ytm: r.ytm,
        price: r.price,
        transferredDate: r.transferredDate,
        notes: r.notes,
      })),
    };
    const response = await this.api.post(`fixed-income-order-batches/${this.execBatch.id}/execute`, payload);
    this.executing = false;
    if (response.success) {
      this.execVisible = false;
      if (this.batch?.id === this.execBatch.id) {
        this.batch = response.data;
      }
      this.loadPending(this.pendingEvent);
      this.loadBatches(this.batchEvent);
    }
  }

  async exportBatch(id: string) {
    const response = await this.api.get(`fixed-income-order-batches/${id}`);
    if (response.success) {
      this.exportCsv(response.data);
    }
  }

  /** generateExportData: account, order date, order no, amount, estimated cost and comms per order. */
  exportCsv(batch: any) {
    const header = ['Order No', 'Order Date', 'Account', 'Buy/Sell', 'Asset Sub Class', 'Security', 'Amount', 'Estimated Comms'];
    const cell = (v: any) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [header.join(',')];
    for (const o of batch.orders || []) {
      lines.push([o.orderNo, o.valueDate, o.accountName, o.buySellName, o.subClassName, o.fixedIncomeName, o.amount, o.estimatedComms].map(cell).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fixed-income-batch-${batch.batchDate || batch.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
