import type {
  CheckboxSelectionCallback,
  ColDef,
  RowSelectionOptions,
  SelectAllMode,
  SelectionColumnDef,
} from '@ag-grid-community/core';

/**
 * Checkbox column a screen puts in its column list. {@link DataGridComponent} turns it into
 * AG Grid's `rowSelection` options and `selectionColumnDef`; it never reaches AG Grid as a column.
 */
export interface DataGridSelectionColumn<TData = any> {
  readonly selectionColumn: true;
  readonly checkboxes: boolean | CheckboxSelectionCallback<TData>;
  readonly headerCheckbox: boolean;
  readonly selectAll?: SelectAllMode;
  readonly columnDef: SelectionColumnDef;
}

export type DataGridColumn<TData = any> = ColDef<TData> | DataGridSelectionColumn<TData>;

export function isSelectionColumn(col: unknown): col is DataGridSelectionColumn {
  return (col as DataGridSelectionColumn | undefined)?.selectionColumn === true;
}

export interface DataGridSelection<TData = any> {
  columnDefs: ColDef<TData>[];
  rowSelection: RowSelectionOptions<TData>;
  selectionColumnDef?: SelectionColumnDef;
}

/**
 * Rows are selected only through the checkbox column, never by clicking the row.
 * A row whose `checkboxes` callback returns false shows no checkbox, as `checkboxSelection` did.
 */
export function splitSelectionColumn<TData>(
  columnDefs: DataGridColumn<TData>[],
  rowModelMode: 'clientSide' | 'infinite' = 'clientSide',
): DataGridSelection<TData> {
  const selection = columnDefs.find(isSelectionColumn);
  const rest = columnDefs.filter((col): col is ColDef<TData> => !isSelectionColumn(col));
  return {
    columnDefs: rest,
    rowSelection: {
      mode: 'multiRow',
      checkboxes: selection?.checkboxes ?? false,
      // AG Grid has no select-all header checkbox in the infinite row model.
      headerCheckbox: rowModelMode !== 'infinite' && (selection?.headerCheckbox ?? false),
      ...(selection?.selectAll ? {selectAll: selection.selectAll} : {}),
      hideDisabledCheckboxes: true,
      enableClickSelection: false,
    },
    selectionColumnDef: selection?.columnDef,
  };
}
