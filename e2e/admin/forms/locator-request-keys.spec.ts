import { expect, test } from '../fixtures';
import { saveUpdate, waitForFormReady } from '../helpers/form';
import { getMiaTaskProperties, putMiaTaskProperties } from '../helpers/mia-form';

/** Seeded "Events locator" (test fixtures), linked to query task 10034. */
const LOCATOR_ID = 10041;
const LOCATOR_FORM = `/#/tasks/${LOCATOR_ID}/4`;

type Row = { variable?: string; type?: string };

test.describe('Locator request keys', () => {
  test('the form lists text and each filter key, and saves them as request rows', async ({
    page,
    request,
  }) => {
    const original = await getMiaTaskProperties(request, LOCATOR_ID);
    try {
      await page.goto(LOCATOR_FORM);
      await waitForFormReady(page, 'name');
      await page.getByRole('tab', { name: /Geocoder configuration/i }).click();
      const keys = page.getByTestId('locator-request-keys');
      await keys.scrollIntoViewIfNeeded();
      await expect(keys.locator('li')).toHaveText(['text']);
      const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
      const heading = await keys.getByText(/keys the viewer sends|claves que envía el visor/i).first().evaluate(size);
      const section = await page.locator('mat-card-title:visible').first().evaluate(size);
      expect(heading, 'not larger than the section titles').toBeLessThanOrEqual(section);

      await page.getByRole('button', { name: /^(add)?\s*(Add parameter|Añadir parámetro|Afegir paràmetre|Ajouter un paramètre)$/i }).click();
      await page.locator('[formControlName="requestParam"]').last().fill('municipi');
      await expect(keys.locator('li')).toHaveText(['text', 'municipi']);
      await keys.screenshot({ path: test.info().outputPath('locator-request-keys.png') });

      await saveUpdate(page, 'tasks', LOCATOR_ID);

      const saved = (await getMiaTaskProperties(request, LOCATOR_ID)).parameters as Row[];
      expect(saved.filter((row) => row.type === 'request').map((row) => row.variable)).toEqual([
        'text',
        'municipi',
      ]);
    } finally {
      await putMiaTaskProperties(request, LOCATOR_ID, original);
    }
  });
});
