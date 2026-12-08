import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../../core/api.service';
import { PageHeaderComponent } from '../../../shared/page-header/page-header.component';

/**
 * AML risk settings: the weights of the customer ML/TF risk sheet and, for
 * each rating, its score band, who approves, the due diligence and how often
 * the KYC is updated and the account reviewed. Changes apply the next time an
 * investor is assessed; ratings already given are not re-scored on save.
 */
@Component({
  selector: 'app-aml-risk-settings',
  imports: [FormsModule, ButtonModule, CheckboxModule, InputNumberModule, InputTextModule, PageHeaderComponent],
  templateUrl: './aml-risk-settings.component.html',
  styleUrl: './aml-risk-settings.component.scss',
})
export class AmlRiskSettingsComponent implements OnInit {
  private api = inject(ApiService);

  groups: { name: string; rows: any[] }[] = [];
  policies: any[] = [];
  loading = false;
  saving = false;

  ngOnInit() {
    this.load();
  }

  async load() {
    this.loading = true;
    const response = await this.api.get('aml/settings');
    this.loading = false;
    if (response.success) {
      this.apply(response.data);
    }
  }

  private apply(settings: any) {
    this.policies = settings.policies || [];
    const groups: { name: string; rows: any[] }[] = [];
    for (const row of settings.weights || []) {
      let group = groups.find((g) => g.name === row.variableName);
      if (!group) {
        group = { name: row.variableName, rows: [] };
        groups.push(group);
      }
      group.rows.push(row);
    }
    this.groups = groups;
  }

  /** The lowest and highest total the weights can give, to check the bands against. */
  get range(): { min: number; max: number } {
    let min = 0;
    let max = 0;
    for (const group of this.groups) {
      const weights = group.rows.map((r) => Number(r.weight) || 0);
      min += Math.min(...weights);
      max += Math.max(...weights);
    }
    return { min, max };
  }

  /** Ratings whose band no total score can reach with the current weights. */
  get unreachable(): string[] {
    const { min, max } = this.range;
    return this.policies.filter((p) => p.scoreFrom > max || p.scoreTo < min).map((p) => p.ratingName);
  }

  async save() {
    this.saving = true;
    const weights = this.groups.flatMap((g) => g.rows).map((r) => ({ id: r.id, description: r.description, weight: r.weight ?? 0 }));
    const response = await this.api.put('aml/settings', { weights, policies: this.policies });
    this.saving = false;
    if (response.success) {
      this.apply(response.data);
    }
  }
}
