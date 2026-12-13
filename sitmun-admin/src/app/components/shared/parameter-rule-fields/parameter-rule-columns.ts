import { UntypedFormControl, Validators } from '@angular/forms';

import type {
  ColDef,
  EditableCallbackParams,
  ICellRendererParams,
  ValueGetterParams,
  ValueSetterParams,
} from '@ag-grid-community/core';

import {
  ALLOWED_KINDS,
  AllowedKind,
  allowedFromFields,
  describeAllowed,
  isInactive,
  overriddenSetting,
  PARAMETER_RULES,
  PARAMETER_USES,
  PARAMETER_VALUE_MAX,
  ParameterRule,
  ParameterUse,
  takesAllowedValues,
  takesValue,
  writeAllowed,
} from '@app/domain/service/parameter-rules';

type RuleRow = { use?: ParameterUse | null; rule?: ParameterRule | null; allowed?: string | null };
type Translate = (key: string, params?: Record<string, unknown>) => string;

export const useLabel = (translate: Translate, use: string): string =>
  translate(`entity.parameterRules.use.${use}`);
export const ruleLabel = (translate: Translate, rule: string): string =>
  translate(`entity.parameterRules.rule.${rule}`);
export const allowedKindLabel = (translate: Translate, kind: AllowedKind): string =>
  translate(`entity.parameterRules.allowedKind.${kind}`);

/** A row that predates 1.3.1 rules does nothing; it can only be deleted. */
export const editableRow = (params: EditableCallbackParams<RuleRow>): boolean =>
  params.data != null && !isInactive(params.data);

/**
 * The name cell of a row that overrides another setting carries a mark and the warning as its
 * title. The shared data grid strips tooltipValueGetter from every column but status.
 */
export function overrideNameColumn(translate: Translate): ColDef {
  const warning = (name: unknown): string | null => {
    const setting = overriddenSetting(typeof name === 'string' ? name : null);
    return setting == null ? null : translate(`entity.parameterRules.override.${setting}`);
  };
  return {
    cellRenderer: (params: ICellRendererParams) => {
      const cell = document.createElement('span');
      const text = warning(params.value);
      cell.textContent = text == null ? (params.value ?? '') : `${params.value} ⚠`;
      if (text != null) {
        cell.title = text;
      }
      return cell;
    },
    cellClassRules: { 'parameter-override': (params) => warning(params.value) != null },
  };
}

function choiceColumn<T extends string>(
  translate: Translate,
  header: string,
  field: 'use' | 'rule',
  codes: readonly T[],
  label: (code: string) => string,
): ColDef<RuleRow> {
  return {
    headerName: translate(header),
    field,
    filter: 'agTextColumnFilter',
    flex: 1,
    minWidth: 150,
    editable: editableRow,
    cellEditor: 'agSelectCellEditor',
    cellEditorParams: () => ({ values: codes.map(label) }),
    valueGetter: (params: ValueGetterParams<RuleRow>) => {
      if (params.data == null) {
        return '';
      }
      if (isInactive(params.data)) {
        return field === 'rule' ? translate('entity.parameterRules.inactive') : '—';
      }
      return label(params.data[field] as string);
    },
    valueSetter: (params: ValueSetterParams<RuleRow>) => {
      const code = codes.find((candidate) => label(candidate) === params.newValue);
      if (code == null || params.data[field] === code) {
        return false;
      }
      (params.data as Record<string, unknown>)[field] = code;
      return true;
    },
  };
}

/** Used by, Who sets it, and Client values allowed, for service and layer parameter tables. */
export function parameterRuleColumns(translate: Translate): ColDef<RuleRow>[] {
  return [
    choiceColumn(translate, 'entity.parameterRules.usedBy', 'use', PARAMETER_USES, (code) =>
      useLabel(translate, code),
    ),
    choiceColumn(translate, 'entity.parameterRules.whoSetsIt', 'rule', PARAMETER_RULES, (code) =>
      ruleLabel(translate, code),
    ),
    {
      headerName: translate('entity.parameterRules.allowed'),
      colId: 'allowed',
      flex: 2,
      minWidth: 200,
      editable: false,
      valueGetter: (params: ValueGetterParams<RuleRow>) =>
        params.data == null ? '' : describeAllowed(params.data.allowed, translate),
    },
  ];
}

/** The dialog controls the parameter-rule fields component edits, with a new row's defaults. */
export function parameterRuleControls(): Record<string, UntypedFormControl> {
  return {
    use: new UntypedFormControl('REQUEST', [Validators.required]),
    rule: new UntypedFormControl('FIXED', [Validators.required]),
    value: new UntypedFormControl('', [Validators.maxLength(PARAMETER_VALUE_MAX)]),
    allowedKind: new UntypedFormControl({ value: 'any', disabled: true }),
    allowedValues: new UntypedFormControl({ value: '', disabled: true }, [Validators.required]),
    allowedMin: new UntypedFormControl({ value: null, disabled: true }, [Validators.required]),
    allowedMax: new UntypedFormControl({ value: null, disabled: true }, [Validators.required]),
    allowedPattern: new UntypedFormControl({ value: '', disabled: true }, [Validators.required]),
  };
}

export const PARAMETER_RULE_DEFAULTS = {
  use: 'REQUEST',
  rule: 'FIXED',
  value: '',
  allowedKind: 'any',
  allowedValues: '',
  allowedMin: null,
  allowedMax: null,
  allowedPattern: '',
};

/** The stored fields of a row built from the dialog's value. */
export function parameterRuleRow(value: Record<string, unknown>): {
  use: ParameterUse;
  rule: ParameterRule;
  value: string | null;
  allowed: string | null;
} {
  const rule = value.rule as ParameterRule;
  return {
    use: value.use as ParameterUse,
    rule,
    value: takesValue(rule) ? ((value.value as string) ?? '') : null,
    allowed: takesAllowedValues(rule, value.name as string) ? writeAllowed(allowedFromFields(value)) : null,
  };
}

export { ALLOWED_KINDS };
