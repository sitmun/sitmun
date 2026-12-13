import { overrideNameColumn, parameterRuleControls } from './parameter-rule-columns';

describe('overrideNameColumn', () => {
  const column = overrideNameColumn((key) =>
    key === 'entity.parameterRules.override.layerStyle' ? 'Overrides styles' : key,
  );
  const render = (value: string): HTMLElement =>
    (column.cellRenderer as (p: unknown) => HTMLElement)({ value });

  it('marks a STYLES row and explains it in its title', () => {
    const cell = render('STYLES');
    expect(cell.textContent).toBe('STYLES ⚠');
    expect(cell.title).toBe('Overrides styles');
  });

  it('leaves other names alone, and renders a stored name as text', () => {
    const cell = render('<b>ENV</b>');
    expect(cell.textContent).toBe('<b>ENV</b>');
    expect(cell.title).toBe('');
    expect(cell.children).toHaveLength(0);
  });
});

describe('parameterRuleControls', () => {
  it('takes a value of 4000 characters, the backend column, and refuses a longer one', () => {
    const value = parameterRuleControls().value;
    value.setValue('x'.repeat(4000));
    expect(value.valid).toBe(true);
    value.setValue('x'.repeat(4001));
    expect(value.hasError('maxlength')).toBe(true);
  });
});
