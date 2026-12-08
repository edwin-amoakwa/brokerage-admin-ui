import { DatePipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../../core/api.service';
import { pageParams } from '../../../core/api-response';
import { SessionService } from '../../../core/session.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';
import { StatTile, StatTilesComponent } from '../../../shared/stat-tiles/stat-tiles.component';
import { AmlRiskPanelComponent } from '../shared/aml-risk-panel.component';

/**
 * AML risk ratings: the customer ML/TF risk work queue. The tiles are the
 * views (ratings awaiting approval, ratings missing inputs, investors never
 * assessed, High risk customers, KYC updates and monitoring reviews due);
 * opening a row shows that investor's risk panel.
 */
@Component({
  selector: 'app-aml-risk',
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, InputTextModule, TableModule, PageHeaderComponent, StatTilesComponent, AmlRiskPanelComponent],
  templateUrl: './aml-risk.component.html',
  styleUrl: './aml-risk.component.scss',
})
export class AmlRiskComponent implements OnInit {
  private api = inject(ApiService);
  private session = inject(SessionService);
  private route = inject(ActivatedRoute);

  readonly canWork = this.session.can('accounts.aml-risk');
  readonly canOpenInvestor = this.session.can('accounts.investors');

  view = 'PENDING';
  keyword = '';
  rows: any[] = [];
  total = 0;
  first = 0;
  loading = false;
  summary: any = {};
  tiles: StatTile[] = [];
  assessing = false;
  selected: any = null;
  private lastEvent: any = { first: 0, rows: 20 };

  /** Deep link: ?investorId= opens that investor's rating. */
  ngOnInit() {
    const investorId = this.route.snapshot.queryParamMap.get('investorId');
    if (investorId) {
      this.selected = { investorId };
    }
    this.loadSummary();
  }

  async loadSummary() {
    const response = await this.api.get('aml/summary');
    if (response.success) {
      this.summary = response.data || {};
      this.buildTiles();
    }
  }

  private buildTiles() {
    const s = this.summary;
    const tile = (key: string, label: string, value: number, tone: StatTile['tone'] = ''): StatTile =>
      ({ key, label, value: value || 0, format: 'number', tone: value ? tone : '', active: this.view === key });
    this.tiles = [
      tile('PENDING', 'Awaiting approval', s.pending, 'warn'),
      tile('INCOMPLETE', 'Missing inputs', s.incomplete, 'bad'),
      tile('NOT_ASSESSED', 'Not assessed', s.notAssessed, 'warn'),
      tile('HIGH', 'High risk', s.high, 'bad'),
      tile('KYC_DUE', 'KYC update due', s.kycDue, 'warn'),
      tile('MONITORING_DUE', 'Monitoring due', s.monitoringDue, 'warn'),
      { key: 'ALL', label: 'All rated', value: 'View', format: 'text', active: this.view === 'ALL' },
    ];
  }

  setView(tile: StatTile) {
    this.view = tile.key;
    this.buildTiles();
    this.reload();
  }

  reload() {
    this.first = 0;
    this.load({ ...this.lastEvent, first: 0 });
  }

  async load(event: any) {
    this.lastEvent = event;
    this.loading = true;
    const response = await this.api.get('aml/queue', { view: this.view, keyword: this.keyword, ...pageParams(event, 20) });
    this.loading = false;
    if (response.success) {
      this.rows = response.data || [];
      this.total = response.pager?.totalRecords ?? this.rows.length;
    }
  }

  async assessUnassessed() {
    this.assessing = true;
    const response = await this.api.post('aml/assess-unassessed');
    this.assessing = false;
    if (response.success) {
      this.summary = response.data || {};
      this.buildTiles();
      this.reload();
    }
  }

  open(row: any) {
    this.selected = row;
  }

  close() {
    this.selected = null;
    this.loadSummary();
    this.load(this.lastEvent);
  }

  /** Keeps the header in step with what the panel loaded or changed. */
  panelChanged(view: any) {
    this.selected = { ...this.selected, investorName: view.investorName, investorCode: view.investorCode };
  }

  tone(rating: string | null): string {
    return rating === 'HIGH' ? 'high' : rating === 'MEDIUM' ? 'medium' : rating === 'LOW' ? 'low' : 'none';
  }
}
