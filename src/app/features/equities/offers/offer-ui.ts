import { Directive, EventEmitter, Input, Output, inject } from '@angular/core';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';

export type Severity = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/** One step at a time on an offer page: while one runs, its buttons spin and another click does nothing. */
export class Busy {
  on = false;

  /** Runs the work unless a step is already running; gives back its result, or undefined when it did not run. */
  async run<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (this.on) {
      return undefined;
    }
    this.on = true;
    try {
      return await work();
    } finally {
      this.on = false;
    }
  }
}

/**
 * What every part of the offer detail page shares: the offer as the API sent it (with its `can` flags and
 * `blocks` reasons), the page's one busy flag, and posting a step that hands the fresh offer back to the page.
 */
@Directive()
export abstract class OfferPart {
  @Input({ required: true }) o: any;
  /** The page's one busy flag: the detail page makes it and hands it to its tabs. */
  @Input() busy = new Busy();
  /** The offer after a step, for the page to show. */
  @Output() updated = new EventEmitter<any>();

  protected api = inject(ApiService);
  protected notify = inject(NotifyService);

  readonly money = money;
  readonly qty = qty;
  readonly dt = dt;

  get isRights(): boolean {
    return this.o?.offerType === 'RIGHTS';
  }

  /** Posts one step on the offer (after an optional confirmation). Returns the fresh offer, or null. */
  protected async step(path: string, body?: any, confirm?: { msg: string; title: string; ok: string }): Promise<any> {
    if (this.busy.on || (confirm && !(await this.notify.confirm(confirm.msg, confirm.title, confirm.ok)))) {
      return null;
    }
    const data = await this.busy.run(async () => {
      const r = await this.api.post(`offers/${this.o.id}/${path}`, body);
      return r.success ? r.data : null;
    });
    if (data) {
      this.updated.emit(data);
    }
    return data ?? null;
  }

  /** Fetches the offer again, after a change to one of its applications. */
  protected async reload() {
    const r = await this.api.get(`offers/${this.o.id}`);
    if (r.success) {
      this.updated.emit(r.data);
    }
  }
}

export function phaseSeverity(phase: string): Severity {
  switch (phase) {
    case 'OPEN':
      return 'success';
    case 'SCHEDULED':
      return 'info';
    case 'PENDING_APPROVAL':
    case 'SETUP':
    case 'CLOSED':
    case 'REMITTED':
    case 'ALLOTMENT_UPLOADED':
    case 'ALLOTTED':
      return 'warn';
    case 'WITHDRAWN':
      return 'danger';
    default:
      return 'secondary';
  }
}

export function appSeverity(status: string): Severity {
  switch (status) {
    case 'SUBMITTED':
      return 'info';
    case 'PAID':
    case 'ALLOTTED':
      return 'warn';
    case 'CREDITED':
      return 'success';
    case 'REJECTED':
    case 'REFUNDED':
      return 'danger';
    default:
      return 'secondary';
  }
}

export function money(n: any): string {
  return (Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function qty(n: any): string {
  return (Number(n) || 0).toLocaleString('en-GB', { maximumFractionDigits: 0 });
}

/** Short date (and time) for subtitles; '-' when missing. */
export function dt(v: any, withTime: boolean): string {
  const d = parse(v);
  if (!d) {
    return '-';
  }
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return withTime ? `${date}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : date;
}

function parse(v: any): Date | null {
  if (!v) {
    return null;
  }
  if (Array.isArray(v)) {
    return new Date(v[0], (v[1] || 1) - 1, v[2] || 1, v[3] || 0, v[4] || 0);
  }
  const s = String(v);
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
  return isNaN(d.getTime()) ? null : d;
}

/** yyyy-MM-ddTHH:mm for <input type="datetime-local">. */
export function toLocalInput(v: any): string {
  if (!v) {
    return '';
  }
  if (typeof v === 'string') {
    return v.substring(0, 16);
  }
  const d = parse(v);
  if (!d) {
    return '';
  }
  const p = (n: number) => `${n}`.padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** yyyy-MM-dd for <input type="date">. */
export function toDateInput(v: any): string {
  return toLocalInput(v).substring(0, 10);
}
