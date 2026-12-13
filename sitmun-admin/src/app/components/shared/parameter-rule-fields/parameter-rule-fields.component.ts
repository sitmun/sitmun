import { ChangeDetectionStrategy, Component, DestroyRef, inject, Input, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, UntypedFormGroup } from '@angular/forms';

import { TranslatePipe } from '@ngx-translate/core';
import { EMPTY, merge } from 'rxjs';

import {
  ALLOWED_KINDS,
  OverriddenSetting,
  overriddenSetting,
  PARAMETER_VALUE_MAX,
  rulesFor,
  PARAMETER_USES,
  takesAllowedValues,
  takesValue,
} from '@app/domain/service/parameter-rules';
import { MaterialModule } from '@app/material-module';

/**
 * Use, rule, value and client values allowed, inside a new-parameter dialog. A field that does not
 * apply to the chosen rule is disabled, so it is neither validated nor stored.
 */
@Component({
  selector: 'app-parameter-rule-fields',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, TranslatePipe],
  templateUrl: './parameter-rule-fields.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ParameterRuleFieldsComponent implements OnInit {
  @Input({ required: true }) form: UntypedFormGroup;

  readonly uses = PARAMETER_USES;
  readonly kinds = ALLOWED_KINDS;

  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.applyRule();
    merge(
      this.form.get('rule').valueChanges,
      this.form.get('allowedKind').valueChanges,
      this.form.get('name')?.valueChanges ?? EMPTY,
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyRule());
  }

  get override(): OverriddenSetting | null {
    return overriddenSetting(this.form.get('name')?.value);
  }

  readonly valueMax = PARAMETER_VALUE_MAX;

  get valueLength(): number {
    return (this.form.get('value')?.value ?? '').length;
  }

  get rules(): readonly string[] {
    return rulesFor(this.form.get('name')?.value);
  }

  get rule(): string {
    return this.form.get('rule').value;
  }

  get kind(): string {
    return this.form.get('allowedKind').value;
  }

  showsValue(): boolean {
    return takesValue(this.form.get('rule').value);
  }

  showsAllowed(): boolean {
    return takesAllowedValues(this.form.get('rule').value, this.form.get('name')?.value);
  }

  private applyRule(): void {
    const allowed = this.showsAllowed();
    this.toggle('value', this.showsValue());
    this.toggle('allowedKind', allowed);
    this.toggle('allowedValues', allowed && this.kind === 'enum');
    this.toggle('allowedMin', allowed && this.kind === 'range');
    this.toggle('allowedMax', allowed && this.kind === 'range');
    this.toggle('allowedPattern', allowed && this.kind === 'pattern');
  }

  private toggle(name: string, enabled: boolean): void {
    const control = this.form.get(name);
    if (enabled && control.disabled) {
      control.enable({ emitEvent: false });
    } else if (!enabled && control.enabled) {
      control.disable({ emitEvent: false });
    }
  }
}
