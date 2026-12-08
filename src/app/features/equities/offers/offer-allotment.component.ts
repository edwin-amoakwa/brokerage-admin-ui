import { DecimalPipe } from '@angular/common';
import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { readFileAsUpload } from '../../../core/api.service';
import { UploadTemplateComponent } from '../../../shared/upload-template/upload-template.component';
import { OfferPart } from './offer-ui';

/**
 * The Allotment tab: load the registrar's file or work the allotment out from a basis, check the reconciliation,
 * then a second person approves it (refunds are paid) and credits the shares.
 */
@Component({
  selector: 'app-offer-allotment',
  imports: [FormsModule, DecimalPipe, ButtonModule, InputNumberModule, InputTextModule, TableModule, TextareaModule, UploadTemplateComponent],
  templateUrl: './offer-allotment.component.html',
  styleUrl: './offers.component.scss',
})
export class OfferAllotmentComponent extends OfferPart implements OnInit {
  /** Asks the page for the CSD reference and credits the shares. */
  @Output() credit = new EventEmitter<void>();

  allotFile: File | null = null;
  allotBasis = '';
  compute: any = { fullUpTo: null, percent: 100, basis: '' };

  ngOnInit() {
    this.allotBasis = this.o.allotmentBasis || '';
  }

  /** What the last upload or working-out reported (rows matched, problem rows), while the offer still carries it. */
  get loaded(): any {
    return this.o.result?.matched != null ? this.o.result : null;
  }

  pickAllotFile(event: Event) {
    this.allotFile = (event.target as HTMLInputElement).files?.[0] || null;
  }

  async uploadAllotment(input: HTMLInputElement) {
    if (!this.allotFile) {
      return;
    }
    const upload = await readFileAsUpload(this.allotFile);
    if (await this.step('allotment/upload', { fileString: upload.fileString, fileName: upload.fileName, basis: this.allotBasis })) {
      this.allotFile = null;
      input.value = '';
    }
  }

  computeAllotment() {
    const c = this.compute;
    this.step('allotment/compute', { fullUpTo: this.isRights ? 0 : c.fullUpTo || 0, percent: c.percent ?? 100, basis: c.basis || null });
  }

  approveAllotment() {
    this.step('allotment/approve', undefined, {
      msg: `Approve the allotment? Every applicant is told their result and GHS ${this.money(this.o.reconciliation?.refundTotal)} of refunds is paid into their cash accounts.`,
      title: 'Approve allotment', ok: 'Approve and pay refunds',
    });
  }
}
