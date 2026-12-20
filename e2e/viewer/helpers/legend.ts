import { expect, type Page } from '@playwright/test';

/**
 * Open the left Legend drawer (not Capas / tools). Collapsed content uses
 * `left: -340px`, so Playwright toBeVisible alone is not enough — require an
 * on-screen panel content box and legend-tab active (tools-tab hidden).
 */
export async function openLegendPanel(page: Page): Promise<void> {
  const leftPanel = page.locator('section.tc-left-panel');
  await leftPanel.waitFor({ state: 'attached', timeout: 30_000 });

  const legendTab = page.locator('#legend-tab');
  await expect(legendTab).toBeAttached({ timeout: 30_000 });
  await legendTab.evaluate((tab) => tab.classList.remove('tc-hidden'));

  const panelContent = leftPanel.locator(':scope > .tc-panel-content');
  const alreadyOpen = await leftPanel.evaluate(
    (el) =>
      !el.classList.contains('tc-collapsed-left') &&
      !el.classList.contains('tc-collapsed'),
  );
  if (!alreadyOpen) {
    await legendTab.click();
  } else {
    // Panel open on tools: switch to legend content.
    const toolsVisible = await page.locator('#tools-tab').evaluate((el) => {
      return !el.classList.contains('tc-hidden');
    });
    if (toolsVisible) {
      // Collapse then reopen on legend-tab so script.js shows .tc-ctl-legend.
      await page.locator('#tools-tab').click();
      await expect(leftPanel).toHaveClass(/tc-collapsed-left/, { timeout: 10_000 });
      await legendTab.evaluate((tab) => tab.classList.remove('tc-hidden'));
      await legendTab.click();
    }
  }

  await expect(leftPanel).not.toHaveClass(/tc-collapsed-left/, { timeout: 15_000 });
  await expect(leftPanel).not.toHaveClass(/tc-collapsed/);
  await expect(page.locator('#tools-tab')).toHaveClass(/tc-hidden/, { timeout: 10_000 });
  await expect(legendTab).not.toHaveClass(/tc-hidden/);

  await expect
    .poll(
      async () => {
        const box = await panelContent.boundingBox();
        return box != null && box.x >= -1 && box.width > 100;
      },
      { timeout: 15_000, message: 'left legend panel content must be on-screen' },
    )
    .toBe(true);

  // SITNA applies `.tc-ctl-legend` on `#tc-slot-legend` itself (not a child).
  await expect(
    page.locator('#tc-slot-legend.tc-ctl-legend h2, #tc-slot-legend h2').first(),
  ).toBeVisible({ timeout: 30_000 });
}

/**
 * API-SITNA LayerLegend re-reads the legend 300 ms after the panel enters view or the map
 * zooms, and that read clears and redraws the entry. Wait until no entry is loading and the
 * legend DOM has been quiet for longer than that delay.
 */
export async function waitLegendSettled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const slot = document.getElementById('tc-slot-legend');
        if (!slot) {
          reject(new Error('#tc-slot-legend missing'));
          return;
        }
        const quietMs = 700;
        let timer: ReturnType<typeof setTimeout>;
        const arm = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (slot.querySelector('.tc-ctl-layer-legend-loading')) {
              arm();
              return;
            }
            observer.disconnect();
            clearTimeout(deadline);
            resolve();
          }, quietMs);
        };
        const observer = new MutationObserver(arm);
        observer.observe(slot, { childList: true, subtree: true });
        const deadline = setTimeout(() => {
          observer.disconnect();
          clearTimeout(timer);
          reject(new Error('legend did not settle within 15 s'));
        }, 15_000);
        arm();
      }),
  );
}
