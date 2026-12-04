import { expect, test } from '@playwright/test';
import { sample, signup, trackErrors, unique, nav } from './helpers.js';


test.describe('Documents & error handling', () => {
  test.beforeEach(async ({ page }) => {
    await signup(page, { role: 'applicant', name: 'Dana Docs', email: unique('e2e.docs') });
    await nav(page, 'My CVs & documents').click();
  });

  test('rejects unsupported file types before uploading', async ({ page }) => {
    await page.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.locator('.toast.error', { hasText: 'use PDF, DOC or DOCX' }).first()).toBeVisible();
    await expect(page.getByText('No files yet')).toBeVisible();
  });

  test('server rejects a file whose content does not match its extension', async ({ page }) => {
    await page.locator('input[type=file]').setInputFiles({ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PK\x03\x04 not a pdf') });
    await expect(page.locator('.toast.error', { hasText: 'not a valid .pdf' }).first()).toBeVisible();
  });

  test('upload a job description, view details, then delete with confirmation', async ({ page }) => {
    const errors = trackErrors(page);
    await page.getByRole('tab', { name: 'Job description', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles(sample('jd_senior_java_backend.docx'));
    await expect(page.locator('.toast', { hasText: 'File uploaded' }).first()).toBeVisible();
    const row = page.locator('tr', { hasText: 'jd_senior_java_backend.docx' });
    await expect(row).toContainText('JD');

    await row.getByRole('button', { name: 'Details' }).click();
    await expect(page.getByRole('dialog', { name: 'File details' })).toContainText('wordprocessingml');
    await page.keyboard.press('Escape');

    await row.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this file?' });
    await expect(confirm).toContainText('permanently deleted');
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('.toast', { hasText: 'deleted' }).first()).toBeVisible();
    await expect(row).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('legacy .doc upload is accepted', async ({ page }) => {
    await page.getByRole('checkbox', { name: /Extract skills right after upload/ }).uncheck();
    await page.locator('input[type=file]').setInputFiles(sample('cv_legacy_word.doc'));
    await expect(page.locator('tr', { hasText: 'cv_legacy_word.doc' })).toBeVisible();
    await expect(page.locator('tr', { hasText: 'cv_legacy_word.doc' }).getByRole('button', { name: 'Extract' })).toBeVisible();
  });

  test('model endpoint widget reports the LLM status', async ({ page }) => {
    await expect(page.locator('.endpoint')).toContainText('gemma4:26b');
    await expect(page.locator('.endpoint .dot')).toHaveClass(/ok|degraded|down/);
  });
});
