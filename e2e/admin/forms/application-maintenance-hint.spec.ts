import { expect, test } from '../fixtures';
import { gotoCreateForm } from '../helpers/form';

test.describe('Application form', () => {
  test('the Maintenance mode hint says the backend refuses the application', async ({ page }) => {
    await gotoCreateForm(page, '/#/application/-1/applicationForm', 'name');
    const toggle = page.getByText('Maintenance mode', { exact: true });
    await toggle.scrollIntoViewIfNeeded();
    const hint = page.getByText(/its map, services and tasks are refused to everyone/);
    await expect(hint).toBeVisible();
    await hint.screenshot({ path: test.info().outputPath('maintenance-hint.png') });
    await page.screenshot({ path: test.info().outputPath('maintenance-hint-page.png') });
  });
});
