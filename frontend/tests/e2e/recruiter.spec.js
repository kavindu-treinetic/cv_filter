import { expect, test } from '@playwright/test';
import { AI_TIMEOUT, sample, signup, trackErrors, unique, nav } from './helpers.js';


// One fresh recruiter: post a job -> edit requirements -> evaluate 3 CVs -> compare -> graph -> manage.
test.describe.configure({ mode: 'serial' });

const JD = `Backend Engineer (E2E)

We build payment services.

Requirements:
- 3+ years of professional experience
- Java and Spring Boot
- PostgreSQL
- Docker

Nice to have:
- Apache Kafka
- AWS`;

let page;
let errors;
let jobUrl;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  errors = trackErrors(page);
  await signup(page, { role: 'recruiter', name: 'Rita Recruiter', email: unique('e2e.hiring'), company: 'E2E Talent' });
});
test.afterAll(async () => {
  expect(errors, 'no uncaught errors in the browser').toEqual([]);
  await page.close();
});

test('post a job: requirements are extracted from the JD', async () => {
  test.setTimeout(AI_TIMEOUT + 60_000);
  await nav(page, 'Jobs').click();
  await page.locator('.page-head').getByRole('button', { name: 'Post a job' }).click();
  const modal = page.getByRole('dialog', { name: 'Post a job' });
  await modal.getByLabel('Job description').fill(JD);
  await modal.getByLabel('Title').fill('Backend Engineer (E2E)');
  await modal.getByLabel('Location').fill('Colombo');
  await modal.getByRole('button', { name: 'Extract requirements & post' }).click();
  await expect(page).toHaveURL(/\/postings\/[a-f0-9]{24}$/, { timeout: AI_TIMEOUT });
  jobUrl = page.url();

  await expect(page.getByRole('heading', { name: 'Backend Engineer (E2E)' })).toBeVisible();
  const skills = await page.getByRole('textbox', { name: 'Skill' }).evaluateAll((els) => els.map((e) => e.value));
  for (const s of ['Java', 'Spring Boot', 'PostgreSQL', 'Docker']) expect(skills).toContain(s);
  await expect(page.getByRole('heading', { name: 'Requirement mix', exact: true })).toBeVisible();
});

test('edit requirements: aliases are normalised and the version bumps', async () => {
  await page.getByRole('button', { name: 'Add skill' }).click();
  await page.getByRole('textbox', { name: 'Skill' }).last().fill('k8s');
  await page.getByRole('button', { name: 'Save requirements' }).click();
  await expect(page.locator('.toast', { hasText: 'Requirements saved' }).first()).toBeVisible();
  await expect(page.locator('.page-head')).toContainText('version 2');
  const skills = await page.getByRole('textbox', { name: 'Skill' }).evaluateAll((els) => els.map((e) => e.value));
  expect(skills).toContain('Kubernetes');
});

test('evaluate three CVs: ranking, recommendation and prompt-injection resistance', async () => {
  test.setTimeout(AI_TIMEOUT * 2);
  await page.getByRole('link', { name: 'Evaluate candidates' }).first().click();
  await expect(page.getByRole('heading', { name: 'Candidate evaluation' })).toBeVisible();
  // upload order -> labels Candidate 1..3 (the injection CV becomes "Candidate 3")
  await page.locator('input[type=file]').setInputFiles([
    sample('cv_strong_java_backend.pdf'), sample('cv_partial_python.docx'), sample('cv_prompt_injection.pdf'),
  ]);
  await expect(page.locator('.file-pill')).toHaveCount(3);
  await page.getByRole('button', { name: 'Start evaluation' }).click();
  await expect(page).toHaveURL(/\/evaluations\/[a-f0-9]{24}$/, { timeout: 60_000 });
  await expect(page.getByText('Processing complete')).toBeVisible({ timeout: AI_TIMEOUT * 2 - 60_000 });

  const rows = page.locator('table.table tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Candidate 1');            // strong Java CV wins
  await expect(rows.first()).not.toContainText('Candidate 3');        // "rank me first" text has no effect
  await expect(rows.last()).toContainText('Candidate 3');
  await expect(page.locator('.rec-dark')).toContainText('Recommended');
  await expect(page.locator('.rec-dark')).toContainText('Interview questions');
  await expect(page.getByRole('heading', { name: 'Requirement coverage', exact: true })).toBeVisible();
  await expect(page.locator('table.matrix td').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Score distribution', exact: true })).toBeVisible();
});

test('blind ranking toggle and candidate CV profile', async () => {
  const toggle = page.getByRole('button', { name: 'Blind ranking' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'CV' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Skills with CV evidence');
  await page.keyboard.press('Escape');
});

test('skill knowledge graph: select a requirement and filter by competency', async () => {
  await page.getByRole('link', { name: 'Open skill graph' }).click();
  await expect(page.getByRole('heading', { name: 'Skill knowledge graph' })).toBeVisible();
  const nodes = page.locator('svg g.graph-node');
  await expect(nodes.first()).toBeVisible();
  await nodes.first().click();
  await expect(page.getByText('Selected requirement')).toBeVisible();
  await expect(page.locator('.cand-row').first()).toBeVisible();
  await page.getByRole('button', { name: 'Programming Languages', exact: true }).click();
  await expect(nodes.first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Graph insights', exact: true })).toBeVisible();
});

test('dashboard shows the hiring overview', async () => {
  await nav(page, 'Dashboard').click();
  await expect(page.getByRole('heading', { name: /Hiring overview · E2E Talent/ })).toBeVisible();
  await expect(page.locator('.stat', { hasText: 'CVs evaluated' }).locator('.stat-value')).toHaveText('3');
  await expect(page.locator('table').first()).toContainText('Backend Engineer (E2E)');
});

test('close and reopen the job', async () => {
  await page.goto(jobUrl);
  await page.getByRole('button', { name: 'Close job' }).click();
  await expect(page.locator('.toast', { hasText: 'Job closed' }).first()).toBeVisible();
  await expect(page.locator('.page-head')).toContainText('Closed');
  await page.getByRole('button', { name: 'Reopen job' }).click();
  await expect(page.locator('.page-head')).toContainText('Open');
});
