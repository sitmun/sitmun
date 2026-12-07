import type {ColDef} from '@ag-grid-community/core';

import {DataGridSelectionColumn, splitSelectionColumn} from './data-grid-selection';

describe('splitSelectionColumn', () => {
  const name: ColDef = {headerName: 'Name', field: 'name'};

  it('moves the selection column into row selection options', () => {
    const checkboxes = (params: {data?: unknown}) => !!params.data;
    const selection: DataGridSelectionColumn = {
      selectionColumn: true,
      checkboxes,
      headerCheckbox: true,
      selectAll: 'filtered',
      columnDef: {width: 56},
    };

    expect(splitSelectionColumn([selection, name])).toEqual({
      columnDefs: [name],
      rowSelection: {
        mode: 'multiRow',
        checkboxes,
        headerCheckbox: true,
        selectAll: 'filtered',
        hideDisabledCheckboxes: true,
        enableClickSelection: false,
      },
      selectionColumnDef: {width: 56},
    });
  });

  it('drops the header checkbox for infinite grids, where AG Grid does not support it', () => {
    const selection: DataGridSelectionColumn = {
      selectionColumn: true,
      checkboxes: true,
      headerCheckbox: true,
      columnDef: {},
    };

    expect((splitSelectionColumn([selection, name], 'infinite').rowSelection as {headerCheckbox?: boolean}).headerCheckbox).toBe(false);
    expect((splitSelectionColumn([selection, name], 'clientSide').rowSelection as {headerCheckbox?: boolean}).headerCheckbox).toBe(true);
  });

  it('keeps multi-row selection without a checkbox column when none is declared', () => {
    expect(splitSelectionColumn([name])).toEqual({
      columnDefs: [name],
      rowSelection: {
        mode: 'multiRow',
        checkboxes: false,
        headerCheckbox: false,
        hideDisabledCheckboxes: true,
        enableClickSelection: false,
      },
      selectionColumnDef: undefined,
    });
  });
});
