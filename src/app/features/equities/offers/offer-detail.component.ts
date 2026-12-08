import { DatePipe } from '@angular/common';
import { Component, EventEmitter, OnChanges, Output, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TabsModule } from 'primeng/tabs';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { TooltipModule } from 'primeng/tooltip';
import { today } from '../../../core/api.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';
import { OfferAllotmentComponent } from './offer-allotment.component';
import { OfferApplicationsComponent } from './offer-applications.component';
import { OfferRightsComponent } from './offer-rights.component';
import { OfferPart, phaseSeverity, toLocalInput } from './offer-ui';

type ActionKind = 'return' | 'withdraw' | 'extend' | 'remit' | 'credit';

/** Statuses from the remittance on. */
const REMITTED = ['REMITTED', 'ALLOTMENT_UPLOADED', 'ALLOTTED', 'COMPLETED'];

/**
 * One offer: progress, totals, what to do next, and the tabs (applications, allotment, rights, history). The
 * buttons follow the `can` flags the API sends with the offer, and `blocks` says why a step is not this user's.
 */
@Component({
  selector: 'app-offer-detail',
  imports: [
    FormsModule, DatePipe, ButtonModule, DialogModule, InputTextModule, TabsModule, TagModule, TextareaModule, TooltipModule,
    PageHeaderComponent, StatTilesComponent, OfferApplicationsComponent, OfferAllotmentComponent, OfferRightsComponent,
  ],
  templateUrl: './offer-detail.component.html',
  styleUrl: './offers.component.scss',
})
export class OfferDetailComponent extends OfferPart implements OnChanges {
  @Output() edit = new EventEmitter<void>();
  @Output() back = new EventEmitter<void>();

  readonly phaseSeverity = phaseSeverity;

  tab = 'applications';
  tiles: StatTile[] = [];
  /** The open step dialog: return, withdraw, extend, remit or credit. */
  action: any = null;
  /** The applications tab's filter, kept here so it survives a change of tab. */
  appFilter: any = { status: null, keyword: '' };

  ngOnChanges(changes: SimpleChanges) {
    const before = changes['o']?.previousValue;
    if (!before || before.id !== this.o.id) {
      this.tab = 'applications';
      this.appFilter = { status: null, keyword: '' };
    }
    if (!this.tabs.some((t) => t.id === this.tab)) {
      this.tab = 'applications';
    }
    this.tiles = this.buildTiles(this.o);
  }

  get tabs(): { id: string; label: string; icon: string }[] {
    const t = [{ id: 'applications', label: 'Applications', icon: 'pi pi-list' }];
    if (this.o.can?.loadAllotment || REMITTED.includes(this.o.status)) {
      t.push({ id: 'allotment', label: 'Allotment', icon: 'pi pi-chart-pie' });
    }
    if (this.isRights) {
      t.push({ id: 'rights', label: 'Rights', icon: 'pi pi-percentage' });
    }
    t.push({ id: 'history', label: 'History', icon: 'pi pi-history' });
    return t;
  }

  selectTab(id: any) {
    this.tab = String(id);
  }

  showRequests() {
    this.appFilter = { status: 'REQUESTS', keyword: '' };
    this.tab = 'applications';
  }

  private buildTiles(o: any): StatTile[] {
    const cancelled = o.countsByStatus?.CANCELLED || 0;
    return [
      { label: 'Applications', value: o.applicationCount, format: 'number', foot: `${o.fromApp || 0} from the app · ${o.fromStaff || 0} by staff · ${cancelled} cancelled` },
      { label: 'Shares applied for', value: o.sharesApplied, format: 'number', foot: o.sharesOnOffer ? `${((o.sharesApplied / o.sharesOnOffer) * 100).toFixed(1)}% of the offer, through us` : '' },
      REMITTED.includes(o.status)
        ? { label: 'Amount paid over (GHS)', value: o.remittedAmount ?? o.amountApplied, format: 'money', foot: o.remittanceRef ? `Ref ${o.remittanceRef}` : '' }
        : { label: 'Cash held (GHS)', value: o.amountHeld, format: 'money', foot: `GHS ${this.money(o.amountApplied)} applied in all` },
      { label: 'Our commission, est. (GHS)', value: o.commissionEstimate, format: 'money', foot: `${o.commissionRate || 0}% of the amount applied` },
    ];
  }

  submitOffer() {
    this.step('submit');
  }

  approveOffer() {
    this.step('approve', undefined, { msg: `Approve ${this.o.name}? It opens to clients on its own at ${this.dt(this.o.opensAt, true)}.`, title: 'Approve offer', ok: 'Approve' });
  }

  closeNow() {
    this.step('close', undefined, {
      msg: `Close ${this.o.name} now? Clients can no longer apply, change or cancel. This cannot be undone.`,
      title: 'Close the offer now', ok: 'Close now',
    });
  }

  openAction(kind: ActionKind) {
    const titles: Record<ActionKind, string> = {
      return: 'Return for changes', withdraw: 'Withdraw the offer', extend: 'Extend the offer',
      remit: 'Record remittance to the receiving bank', credit: 'Credit the shares',
    };
    this.action = {
      kind, title: titles[kind], note: '', reference: '', date: today(),
      cutoffAt: toLocalInput(this.o.cutoffAt), closesAt: toLocalInput(this.o.closesAt),
    };
  }

  async runAction() {
    const step = this.action;
    if (!step) {
      return;
    }
    const body: any = {
      return: { note: step.note },
      withdraw: { note: step.note },
      extend: { cutoffAt: step.cutoffAt, closesAt: step.closesAt },
      remit: { reference: step.reference, date: step.date },
      credit: { reference: step.reference },
    }[step.kind as ActionKind];
    const offer = await this.step(step.kind, body);
    if (!offer) {
      return;
    }
    this.action = null;
    if (step.kind === 'remit' && offer.result) {
      const res = offer.result;
      this.notify.info(`${res.paid} applications paid, GHS ${this.money(res.total)} in all.`
        + (res.cancelled ? ` ${res.cancelled} cancelled because the cash no longer covered them.` : ''), 'Remittance recorded');
    }
  }

  async exportSchedule() {
    const r = await this.api.get(`offers/${this.o.id}/schedule`);
    if (!r.success) {
      return;
    }
    const url = URL.createObjectURL(new Blob([r.data.content || ''], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = r.data.fileName || 'applications.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
