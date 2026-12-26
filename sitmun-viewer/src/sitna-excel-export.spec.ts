import { realpathSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('api-sitna/TC.js', () => ({ __esModule: true, default: {} }));
jest.mock('api-sitna/TC/Util.js', () => ({ __esModule: true, default: {} }));

const sitna = realpathSync(join(__dirname, '../node_modules/api-sitna'));
const JSZip = jest.requireActual(require.resolve('jszip', { paths: [sitna] }));
const { default: ExcelExport } = jest.requireActual(
  'api-sitna/TC/tool/ExcelExport.js'
);

async function sheetOf(
  rows: unknown[][],
  title?: string
): Promise<{ cells: Element[]; text: (ref: string) => string | null }> {
  const blob: Blob = await new ExcelExport().toXlsx(rows, title);
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  const cells = Array.from(doc.getElementsByTagName('c'));
  return {
    cells,
    text: (ref) =>
      cells.find((cell) => cell.getAttribute('r') === ref)?.textContent ?? null
  };
}

describe('SITNA Excel export', () => {
  it('writes text as text, also when it looks like markup, a formula or a number', async () => {
    const { cells, text } = await sheetOf([
      ['a', 'b', 'c', 'd'],
      ['<b>&"', '=1+1', '08001', 'line\u0001 one\nline two']
    ]);
    expect([text('A2'), text('B2'), text('C2'), text('D2')]).toEqual([
      '<b>&"',
      '=1+1',
      '08001',
      'line one\nline two'
    ]);
    expect(cells.every((c) => c.getAttribute('t') === 'inlineStr')).toBe(true);
  });

  it('writes numbers and dates as Excel values and leaves empty cells out', async () => {
    const { cells, text } = await sheetOf([
      ['n', 'empty', 'date'],
      [1234.5, null, new Date(Date.UTC(2026, 2, 1))]
    ]);
    expect([text('A2'), text('B2'), text('C2')]).toEqual([
      '1234.5',
      null,
      '46082'
    ]);
    expect(
      cells.find((c) => c.getAttribute('r') === 'C2')?.getAttribute('s')
    ).toBe('1');
  });

  it('names columns past Z and puts the title above the headers', async () => {
    const { text } = await sheetOf(
      [Array.from({ length: 28 }, (_, i) => `h${i}`)],
      'Title'
    );
    expect([text('A1'), text('A2'), text('AA2'), text('AB2')]).toEqual([
      'Title',
      'h0',
      'h26',
      'h27'
    ]);
  });
});
