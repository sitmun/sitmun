import { taskLabel } from './task-label';

describe('taskLabel', () => {
  it('shows the title when the task has one', () => {
    expect(taskLabel({ title: 'Cadastral parcel', name: 'qry_parcel_v2' })).toBe('Cadastral parcel');
  });

  it('falls back to the name when the title is missing or blank', () => {
    expect(taskLabel({ name: 'qry_parcel_v2' })).toBe('qry_parcel_v2');
    expect(taskLabel({ title: '  ', name: 'qry_parcel_v2' })).toBe('qry_parcel_v2');
  });

  it('is empty when the task has neither', () => {
    expect(taskLabel({})).toBe('');
    expect(taskLabel(undefined)).toBe('');
  });
});
