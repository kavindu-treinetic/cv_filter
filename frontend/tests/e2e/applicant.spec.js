import { expect, test } from '@playwright/test';
import { AI_TIMEOUT, sample, signup, trackErrors, unique, nav } from './helpers.js';


// One fresh applicant walks through the whole journey: CV -> gap analysis -> roadmap -> matches -> apply.
test.describe.configure({ mode: 'serial' });

let page;
let errors;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  errors = trackErrors(page);
  await signup(page, { role: 'applicant', name: 'Nimal Applicant', email: unique('e2e.journey') });
});
test.afterAll(async () => {
  expect(errors, 'no uncaught errors in the browser').toEqual([]);
  await page.close();
});

test('upload a CV and review the extracted skills with evidence', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await nav(page, 'My CVs & documents').click();
  await page.locator('input[type=file]').setInputFiles(sample('cv_strong_java_backend.pdf'));
  const profileButton = page.locator('.list-btn', { hasText: 'cv_strong_java_backend.pdf' });
  await expect(profileButton).toBeVisible({ timeout: AI_TIMEOUT });
  await expect(page.locator('table')).toContainText('cv_strong_java_backend.pdf');

  await profileButton.click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('Skills with CV evidence');
  await modal.getByRole('button', { name: /^Java/ }).click();
  await expect(modal.locator('.callout.indigo')).toContainText('Verbatim from the CV');
  await expect(modal.locator('.quote').first()).toContainText('Java');
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
});

test('gap analysis against a published job shows have / haven’t / score', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await nav(page, 'Gap analysis').click();
  await expect(page.getByRole('heading', { name: 'New gap analysis' })).toBeVisible();
  await page.locator('.list-btn', { hasText: 'Senior Java Backend Engineer' }).first().click();
  await page.getByRole('button', { name: 'Analyse career gaps' }).click();
  await expect(page).toHaveURL(/\/gap\/[a-f0-9]{24}$/, { timeout: AI_TIMEOUT });

  await expect(page.getByRole('heading', { name: 'What you have', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What you haven’t', exact: true })).toBeVisible();
  await expect(page.locator('.score-big')).toContainText('/100');
  await expect(page.locator('.panel.have .item').first()).toContainText('Evidence found in CV text');
  await expect(page.getByText('cv_strong_java_backend.pdf')).toBeVisible();
});

test('generate a 4-week roadmap with consistent plan checks and export it', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await page.locator('.cta-dark').getByRole('tab', { name: '4 weeks' }).click();
  await page.locator('.cta-dark').getByRole('button', { name: 'Generate roadmap' }).click();
  await expect(page).toHaveURL(/\/roadmap\/[a-f0-9]{24}$/, { timeout: AI_TIMEOUT });

  await expect(page.getByRole('heading', { name: 'Upskilling roadmap' })).toBeVisible();
  await expect(page.locator('.tl-row')).toHaveCount(4); // 1-week phases for a 4-week plan
  await expect(page.locator('.checks')).toContainText('Weeks 1–4 covered, no gaps or overlaps');
  // weeks contiguous, critical gaps scheduled, hours within budget (4th check depends on AI vs fallback)
  for (const i of [0, 1, 2]) await expect(page.locator('.checks li').nth(i).locator('.ck.bad')).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Markdown' }).click()]);
  expect(download.suggestedFilename()).toBe('roadmap-4w.md');
});

test('gap analysis against a pasted job description', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await page.goto('/gap');
  await page.getByRole('tab', { name: 'Paste text' }).click();
  await page.getByLabel('Job description').fill(
    'Platform Engineer\n\nRequirements:\n- 4+ years of experience\n- Kubernetes and Terraform\n- Python scripting\n\nNice to have: Prometheus, Grafana',
  );
  await page.getByRole('button', { name: 'Analyse career gaps' }).click();
  await expect(page).toHaveURL(/\/gap\/[a-f0-9]{24}$/, { timeout: AI_TIMEOUT });
  await expect(page.getByText('Your pasted / uploaded JD')).toBeVisible();
  await expect(page.locator('.panel.havent .item').first()).toBeVisible();
});

test('job matches rank open roles and allow applying', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await nav(page, 'Job matches').click();
  await page.getByRole('button', { name: 'Find matching jobs' }).click();
  await expect(page.getByRole('heading', { name: 'Side-by-side: top matches' })).toBeVisible({ timeout: AI_TIMEOUT });
  const firstCard = page.locator('.card.card-pad').filter({ has: page.getByRole('button', { name: 'Analyse gap' }) }).first();
  await expect(firstCard).toContainText('You have');
  await firstCard.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.toast', { hasText: 'Application submitted' }).first()).toBeVisible();
  await expect(firstCard.getByText('Applied')).toBeVisible();
});

test('job board search, detail and apply', async () => {
  await nav(page, 'Job board').click();
  await page.getByPlaceholder(/Search title, company or skill/).fill('Flutter');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('.job-card', { hasText: 'Flutter Mobile Developer' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Flutter Mobile Developer' })).toBeVisible();
  await expect(page.getByText('Must-have (')).toBeVisible();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.locator('.toast', { hasText: 'Application submitted' }).first()).toBeVisible();
});

test('dashboard and history reflect the journey', async () => {
  await nav(page, 'Dashboard').click();
  await expect(page.getByRole('heading', { name: 'Match score history', exact: true })).toBeVisible();
  await expect(page.locator('.stat', { hasText: 'Gap analyses' }).locator('.stat-value')).toHaveText('2');
  await expect(page.locator('.stat', { hasText: 'Applications' }).locator('.stat-value')).toHaveText('2');
  await nav(page, 'History').click();
  await page.getByRole('tab', { name: /Roadmaps \(1\)/ }).click();
  await expect(page.locator('table')).toContainText('4-week roadmap');
  await page.getByRole('tab', { name: /Applications \(2\)/ }).click();
  await expect(page.locator('table')).toContainText('Submitted');
});
