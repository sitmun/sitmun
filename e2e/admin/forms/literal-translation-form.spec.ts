import { test, expect } from '../fixtures';
import { createLiteralViaGrid, openLiteralTranslations } from '../helpers/literal-csv';
import { uniqueValue } from '../helpers/form';

test.describe('Literal translation grid CRUD', () => {
  test('create literal row and reload persists', async ({ page }) => {
    const literal = uniqueValue('e2e-grid-literal');
    const translation = uniqueValue('e2e-grid-translation');

    await createLiteralViaGrid(page, {
      literal,
      sourceLanguage: 'en',
      targetLanguage: 'ca',
      translation,
    });

    await page.reload();
    await openLiteralTranslations(page);
    await expect(page.locator('.literal-translations-grid')).toContainText(literal, {
      timeout: 15_000,
    });

    // Grid Value column is for the selected target language (not source).
    await page.locator('mat-select').filter({ hasText: /\(/ }).first().click();
    await page
      .locator('mat-option')
      .filter({ hasText: /\(ca\)/i })
      .first()
      .click();
    await expect(page.locator('.literal-translations-grid')).toContainText(translation, {
      timeout: 15_000,
    });
  });
});

test.describe('Literal translation grid selection', () => {
  test('selects rows only through the checkbox column', async ({ page }) => {
    const tag = uniqueValue('e2e-select');
    const first = `${tag}-a`;
    const second = `${tag}-b`;
    for (const literal of [first, second]) {
      await createLiteralViaGrid(page, {
        literal,
        sourceLanguage: 'en',
        targetLanguage: 'ca',
        translation: `${literal}-ca`,
      });
    }

    const grid = page.locator('.literal-translations-grid');
    const deleteButton = page
      .locator('mat-toolbar button')
      .filter({ has: page.locator('mat-icon', { hasText: /^delete$/ }) });
    await page.locator('.search-field input').fill(tag);
    await expect(grid.locator('.ag-center-cols-container .ag-row')).toHaveCount(2, { timeout: 15_000 });
    const firstRow = grid.locator('.ag-center-cols-container .ag-row').filter({ hasText: first });
    await expect(grid.locator('.ag-overlay-loading-wrapper')).toBeHidden();

    const selectionHeader = grid.locator('.ag-header-row-column .ag-header-cell[aria-colindex="1"]');
    await expect(selectionHeader).toHaveText('');
    await expect(selectionHeader.locator('input[type="checkbox"]')).toBeHidden();

    const checkboxOf = async (literal: string) => {
      const index = await grid
        .locator('.ag-center-cols-container .ag-row')
        .filter({ hasText: literal })
        .getAttribute('row-index');
      return grid.locator(`.ag-row[row-index="${index}"] .ag-cell[aria-colindex="1"] input[type="checkbox"]`);
    };
    const firstCheckbox = await checkboxOf(first);
    const secondCheckbox = await checkboxOf(second);
    await expect(firstCheckbox).toHaveCount(1);
    await expect(secondCheckbox).toHaveCount(1);

    await firstRow.locator('.ag-cell[aria-colindex="2"]').click();
    await expect(firstCheckbox).not.toBeChecked();
    await expect(deleteButton).toBeDisabled();

    await firstCheckbox.click();
    await secondCheckbox.click();
    await expect(firstCheckbox).toBeChecked();
    await expect(secondCheckbox).toBeChecked();
    await expect(deleteButton).toBeEnabled();

    await firstCheckbox.click();
    await expect(secondCheckbox).toBeChecked();
    await secondCheckbox.click();
    await expect(deleteButton).toBeDisabled();
  });

  test('shows the loading overlay, then the no-data overlay when the search matches nothing', async ({ page }) => {
    await openLiteralTranslations(page);
    const grid = page.locator('.literal-translations-grid');
    const search = uniqueValue('e2e-no-match');
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => url.pathname.endsWith('/literal-translations') && url.search.includes(search),
      async (route) => {
        await held;
        await route.continue();
      },
    );

    await page.locator('.search-field input').fill(search);
    await expect(grid.locator('.ag-overlay-loading-wrapper')).toBeVisible({ timeout: 15_000 });
    release();
    await expect(grid.locator('.ag-overlay-no-rows-wrapper')).toBeVisible({ timeout: 15_000 });
    await expect(grid.locator('.ag-overlay-loading-wrapper')).toBeHidden();
  });
});
