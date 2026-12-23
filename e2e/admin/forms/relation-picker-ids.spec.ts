import { test, expect } from '../fixtures';
import { gotoFormRoute } from '../helpers/form';

// Test data: a link of task 20 has the id of Municipio B, and a link of application 10001 has the id of
// the tree Turistico. Neither is linked.
const cases = [
  { form: 'task', route: '/#/taskBasic/20/1', tab: /^(Territories|Territorios|Territoris)$/, name: 'Municipio B' },
  { form: 'application', route: '/#/application/10001/applicationForm', tab: /^(Trees|Árboles|Arbres)$/, name: 'Turistico' },
];

for (const { form, route, tab, name } of cases) {
  test(`the add dialog of ${form === 'task' ? 'a task' : 'an application'} lists ${name}, whose id is the id of a link`, async ({ page }, testInfo) => {
    await gotoFormRoute(page, route, 'name');
    await page.getByRole('tab', { name: tab }).click();
    await page
      .getByRole('tabpanel')
      .locator('button:visible')
      .filter({ has: page.locator('mat-icon', { hasText: 'add_circle_outline' }) })
      .first()
      .click();

    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.locator('ag-grid-angular')).toBeVisible();
    await expect(dialog.locator('.ag-center-cols-container .ag-row, .ag-overlay-no-rows-center').first()).toBeVisible();
    const path = testInfo.outputPath(`${form}-dialog.png`);
    await dialog.screenshot({ path });
    await testInfo.attach(`${form}-dialog`, { path, contentType: 'image/png' });

    await expect(dialog.getByRole('gridcell', { name, exact: true })).toBeVisible();
  });
}
