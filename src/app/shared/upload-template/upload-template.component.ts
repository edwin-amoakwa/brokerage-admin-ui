import { Component, computed, input } from '@angular/core';

/**
 * "Download Excel template" link for an upload screen. The templates are
 * static files in public/assets/templates: the header row in the order the
 * upload reads it, plus an Instructions sheet with an example.
 */
@Component({
  selector: 'app-upload-template',
  template: `
    <a class="upload-template-link" [href]="href()" [attr.download]="file()">
      <i class="pi pi-download"></i> {{ label() }}
    </a>
  `,
  styles: [`
    .upload-template-link {
      display: inline-flex; align-items: center; gap: .4rem; font-size: .875rem;
      color: var(--p-primary-color, #0f5c4d); text-decoration: underline; text-underline-offset: 2px;
    }
  `],
})
export class UploadTemplateComponent {
  /** File name in assets/templates, e.g. 'stock-upload-template.xlsx'. */
  file = input.required<string>();
  label = input('Download Excel template');

  href = computed(() => `assets/templates/${this.file()}`);
}
