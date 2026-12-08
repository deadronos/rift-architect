import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

declare global {
  interface Window {
    workerSmoke: { errors: string[]; checkpoints: number };
  }
}

const primary = 'rift_architect_save_v1';
const backup = 'rift_architect_save_backup_v1';

test('production build starts a worker, clears Floor 1, and resumes an imported save', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    const probe = (window.workerSmoke = { errors: [], checkpoints: 0 });
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('error', (event) => probe.errors.push(event.message || event.type));
        this.addEventListener('messageerror', (event) => probe.errors.push(event.type));
        this.addEventListener('message', (event) => {
          if (event.data?.type === 'checkpoint') probe.checkpoints++;
        });
      }
    };
  });

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Rift Architect' })).toBeVisible();
  await expect(page.getByText('Floor 1', { exact: true }).first()).toBeVisible();
  await expect(page.locator('canvas:not([aria-hidden])')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.workerSmoke.checkpoints)).toBeGreaterThan(0);
  const fast = page.getByRole('button', { name: '4x', exact: true });
  await fast.click();
  await expect(fast).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page
      .getByRole('log', { name: 'Combat announcements' })
      .getByText('Cleared Floor 1 in', { exact: false }),
  ).toBeVisible({
    timeout: 35_000,
  });
  await page.getByRole('button', { name: 'Pause Simulation' }).click();
  await expect(page.getByRole('button', { name: 'Resume Simulation' })).toBeVisible();
  await page.getByRole('button', { name: 'Save Data' }).click();
  const dialog = page.getByRole('dialog', { name: /Save Data/ });
  const exported = dialog.getByLabel('Current Save String');
  await expect(exported).not.toHaveValue('');
  await expect(dialog.getByText(/^Saved \d+s ago$/)).toBeVisible();
  const save = await exported.inputValue();
  await dialog.getByLabel('Paste Save String to Import').fill(save);
  await dialog.getByRole('button', { name: 'Import Save' }).click();
  await expect(dialog.getByText('Save imported successfully!')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Resume Simulation' })).toBeVisible();
  await expect(page.getByText('Floor 2', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Resume Simulation' }).click();
  await expect(page.getByRole('button', { name: 'Pause Simulation' })).toBeVisible();
  await expect(page.getByText('Cleared Floor 2 in', { exact: false }).first()).toBeVisible({
    timeout: 28_000,
  });
  expect(pageErrors).toEqual([]);
  expect(await page.evaluate(() => window.workerSmoke.errors)).toEqual([]);
});

test('a corrupt primary stays intact until recovery and its original bytes can be exported', async ({
  page,
}) => {
  const damaged = '*** raw damaged save ***';
  await page.addInitScript(
    ({ primary, backup, damaged }) => {
      if (localStorage.getItem(primary) !== null) return;
      const savedAt = Date.now();
      localStorage.setItem(primary, damaged);
      localStorage.setItem(
        backup,
        btoa(JSON.stringify({ v: 1, state: { floor: 7, paused: true, lastSavedAt: savedAt } })),
      );
    },
    { primary, backup, damaged },
  );
  await page.goto('./');
  const dialog = page.getByRole('dialog', { name: 'Your save needs recovery' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export raw save' }).click();
  const path = await (await download).path();
  expect(await readFile(path, 'utf8')).toBe(damaged);
  expect(await page.evaluate((key) => localStorage.getItem(key), primary)).toBe(damaged);

  await dialog.getByRole('button', { name: 'Load backup' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Floor 7', { exact: true }).first()).toBeVisible();
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), primary))
    .not.toBe(damaged);
  await page.reload();
  await expect(page.getByText('Floor 7', { exact: true }).first()).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('a storage quota failure is visible without blocking save export', async ({ page }) => {
  await page.addInitScript((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, name, value);
    };
  }, primary);
  await page.goto('./');
  await page.getByRole('button', { name: 'Save Data' }).click();
  const dialog = page.getByRole('dialog', { name: /Save Data/ });
  await expect(dialog.getByText(/Autosave failed: browser storage is full/)).toBeVisible();
  await expect(dialog.getByLabel('Current Save String')).not.toHaveValue('');
});

test('custom Gambit thresholds and AND predicates survive reload', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Pause Simulation' }).click();
  await expect(page.getByRole('button', { name: 'Resume Simulation' })).toBeVisible();
  await page.getByRole('tab', { name: 'Gambits' }).click();
  const mode = page.getByRole('combobox', { name: 'Gambit 1 condition', exact: true });
  await mode.selectOption('custom');
  await page.getByRole('spinbutton', { name: 'Gambit 1, condition 1 threshold (%)' }).fill('50');
  await page.getByRole('button', { name: '+ AND', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Gambit 1, condition 2 subject' })
    .selectOption('melee_count');
  await page
    .getByRole('spinbutton', { name: 'Gambit 1, condition 2 threshold', exact: true })
    .fill('2');
  await page.getByRole('button', { name: 'Apply condition', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Condition applied', exact: true })).toBeDisabled();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume Simulation' })).toBeVisible();
  await page.getByRole('tab', { name: 'Gambits' }).click();
  await expect(mode).toHaveValue('custom');
  await expect(
    page.getByRole('spinbutton', { name: 'Gambit 1, condition 1 threshold (%)' }),
  ).toHaveValue('50');
  await expect(page.getByRole('combobox', { name: 'Gambit 1, condition 2 subject' })).toHaveValue(
    'melee_count',
  );
  await expect(
    page.getByRole('spinbutton', { name: 'Gambit 1, condition 2 threshold', exact: true }),
  ).toHaveValue('2');

  await page.getByRole('button', { name: 'Save Data' }).click();
  const dialog = page.getByRole('dialog', { name: /Save Data/ });
  await dialog.getByRole('button', { name: 'Share build codes' }).click();
  await dialog.getByRole('button', { name: 'Generate build code' }).click();
  const code = await dialog.getByLabel('Current build code').inputValue();
  expect(code).toMatch(/^RA-B1\./);
  const paste = dialog.getByLabel('Paste a shared build code');
  await paste.fill('not a build');
  await dialog.getByRole('button', { name: 'Review build' }).click();
  await expect(dialog.getByText('Invalid or unsupported Rift Architect build code.')).toBeVisible();
  await paste.fill(code);
  await dialog.getByRole('button', { name: 'Review build' }).click();
  await expect(dialog.getByText(/spends 0 unspent Paragon points/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply build' }).click();
  await expect(dialog.getByText('Build applied.', { exact: true })).toBeVisible();
});

test('an older save with no Gambits can add a slot to generate a build code', async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      btoa(
        JSON.stringify({
          v: 1,
          state: { floor: 1, paused: true, gambits: [], lastSavedAt: Date.now() },
        }),
      ),
    );
  }, primary);
  await page.goto('./');
  const saveButton = page.getByRole('button', { name: 'Save Data' });
  const dialog = page.getByRole('dialog', { name: /Save Data/ });
  const sharing = dialog.getByRole('button', { name: 'Share build codes' });
  const generate = dialog.getByRole('button', { name: 'Generate build code' });
  await saveButton.click();
  await sharing.click();
  await generate.click();
  await expect(
    dialog.getByText('Add at least one Gambit slot before sharing your build.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('tab', { name: 'Gambits' }).click();
  await page.getByRole('button', { name: /Add Gambit Slot/ }).click();
  await expect(page.getByRole('button', { name: 'Remove Gambit Slot' })).toBeDisabled();
  await saveButton.click();
  if ((await sharing.getAttribute('aria-expanded')) === 'false') await sharing.click();
  await generate.click();
  await expect(dialog.getByLabel('Current build code')).toHaveValue(/^RA-B1\./);
});
