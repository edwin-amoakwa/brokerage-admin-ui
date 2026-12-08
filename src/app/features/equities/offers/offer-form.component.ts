import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../../core/api.service';
import { LookupService } from '../../../core/lookup.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { toDateInput, toLocalInput } from './offer-ui';

export const OFFER_TYPES = [
  { id: 'IPO', itemName: 'IPO', text: 'A new company lists. The stock is created on approval and shows as "not listed yet" until the listing date.' },
  { id: 'ADDITIONAL', itemName: 'Additional public offer', text: 'More shares in a stock that is already listed.' },
  { id: 'RIGHTS', itemName: 'Rights issue', text: 'New shares offered to holders of a listed stock, in proportion to what they held on the qualifying date.' },
];

const DATE_TIMES = ['opensAt', 'cutoffAt', 'closesAt'];
const DATES = ['allotmentDate', 'refundDate', 'creditDate', 'listingDate', 'exRightsDate', 'qualifyingDate', 'rightsTradingStart', 'rightsTradingEnd'];
const RIGHTS_ONLY = ['ratioNew', 'ratioHeld', 'exRightsDate', 'qualifyingDate', 'rightsTradingStart', 'rightsTradingEnd'];

/** The offer setup form: a new offer, or a draft being edited. Saves as a draft, or saves and submits for approval. */
@Component({
  selector: 'app-offer-form',
  imports: [
    FormsModule, DatePipe, DecimalPipe, ButtonModule, CheckboxModule, InputNumberModule, InputTextModule, SelectModule, TextareaModule,
    PageHeaderComponent,
  ],
  templateUrl: './offer-form.component.html',
  styleUrl: './offers.component.scss',
})
export class OfferFormComponent implements OnInit {
  /** The draft to edit, as the detail API sent it; null for a new offer. */
  @Input() offer: any = null;
  /** The offer after saving (and submitting). */
  @Output() saved = new EventEmitter<any>();
  @Output() cancelled = new EventEmitter<void>();

  private api = inject(ApiService);
  private lookups = inject(LookupService);

  readonly offerTypes = OFFER_TYPES;
  stocks: any[] = [];
  form: any = blankForm();
  saving = false;
  /** Set once saved, so a second save updates the same draft. */
  private id: string | null = null;

  async ngOnInit() {
    const o = this.offer;
    if (o) {
      this.id = o.id;
      const f = this.form;
      Object.keys(f).forEach((k) => {
        if (o[k] !== undefined && o[k] !== null) {
          f[k] = o[k];
        }
      });
      DATE_TIMES.forEach((k) => (f[k] = toLocalInput(o[k])));
      DATES.forEach((k) => (f[k] = toDateInput(o[k])));
      if (o.offerType === 'IPO') {
        f.stockId = null;
      }
    }
    this.stocks = await this.lookups.list('stocks');
  }

  setType(t: string) {
    this.form.offerType = t;
  }

  get minAmount(): number {
    const f = this.form;
    return Math.max(1, f.minShares || 0) * (f.offerPrice || 0) + (f.applicationFee || 0);
  }

  /** Simple checks shown beside the form; the server does the real validation. */
  get checks(): { ok: boolean; text: string }[] {
    const f = this.form;
    const list: { ok: boolean; text: string }[] = [];
    list.push({ ok: !!(f.offerPrice && f.sharesOnOffer), text: 'Price and shares on offer filled in' });
    list.push({ ok: f.offerType === 'IPO' ? !!(f.newStockCode && f.newStockName) : !!f.stockId, text: f.offerType === 'IPO' ? 'New stock code and name filled in' : 'Stock picked' });
    const ordered = !!(f.opensAt && f.cutoffAt && f.closesAt) && f.opensAt < f.cutoffAt && f.cutoffAt <= f.closesAt;
    list.push({ ok: ordered, text: 'Opens, cut-off and close are in order' });
    if (f.offerType === 'RIGHTS') {
      list.push({ ok: !!(f.ratioNew && f.ratioHeld && f.qualifyingDate), text: 'Ratio and qualifying date filled in' });
    }
    list.push({ ok: !!f.receivingAccount, text: 'Receiving bank account filled in' });
    list.push({ ok: !!f.prospectusUrl, text: 'Prospectus link added' });
    return list;
  }

  /** The new stock name follows the issuer until someone types a different name. */
  issuerChanged(value: string): void {
    const f = this.form;
    if (!f.newStockName || f.newStockName === f.issuerName) {
      f.newStockName = value;
    }
    f.issuerName = value;
  }

  private payload(): any {
    const f = { ...this.form };
    if (f.offerType === 'IPO') {
      f.stockId = null;
    } else {
      f.newStockCode = null;
      f.newStockName = null;
    }
    if (f.offerType !== 'RIGHTS') {
      RIGHTS_ONLY.forEach((k) => (f[k] = null));
      f.extraAllowed = false;
    }
    Object.keys(f).forEach((k) => {
      if (f[k] === '') {
        f[k] = null;
      }
    });
    return f;
  }

  async save(submit: boolean) {
    if (this.saving) {
      return;
    }
    this.saving = true;
    try {
      const r = this.id ? await this.api.put(`offers/${this.id}`, this.payload()) : await this.api.post('offers', this.payload());
      if (!r.success) {
        return;
      }
      let detail = r.data;
      this.id = detail.id;
      if (submit) {
        const s = await this.api.post(`offers/${detail.id}/submit`);
        if (!s.success) {
          // saved as a draft; stay on the form so the problem can be fixed
          return;
        }
        detail = s.data;
      }
      this.saved.emit(detail);
    } finally {
      this.saving = false;
    }
  }
}

function blankForm(): any {
  return {
    offerType: 'IPO', issuerName: '', stockId: null, newStockCode: '', newStockName: '',
    offerPrice: null, sharesOnOffer: null, minShares: 100, multiples: 100, maxShares: 0, applicationFee: 0,
    opensAt: '', cutoffAt: '', closesAt: '', allotmentDate: '', refundDate: '', creditDate: '', listingDate: '',
    receivingBank: '', receivingAccount: '', leadManager: '', registrarName: '', commissionRate: null,
    summary: '', about: '', risks: '', prospectusUrl: '', notifyClients: true,
    ratioNew: 1, ratioHeld: null, exRightsDate: '', qualifyingDate: '', rightsTradingStart: '', rightsTradingEnd: '', extraAllowed: true,
  };
}
