import { expect, test } from '@playwright/test';
import { login, logout, signup, trackErrors, unique, nav } from './helpers.js';


test.describe('Authentication & access control', () => {
  test('unauthenticated users only see the sign-in screen', async ({ page }) => {
    await page.goto('/gap');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('.sidebar')).toHaveCount(0);
  });

  test('wrong password shows an error and stays on the login form', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Email').fill('applicant@example.com');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('.banner.error')).toContainText('Invalid email or password');
  });

  test('applicant self sign-up, sign out and sign in again', async ({ page }) => {
    const errors = trackErrors(page);
    const email = unique('e2e.applicant');
    await signup(page, { role: 'applicant', name: 'Ada Applicant', email });
    await expect(page.locator('.role-pill .on')).toHaveText('Applicant');
    await expect(page.getByRole('heading', { name: 'Welcome back, Ada' })).toBeVisible();
    await expect(page.getByText('Start with your CV')).toBeVisible();
    await logout(page);
    await login(page, email, 'Secret123!');
    await expect(nav(page, 'Gap analysis')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('recruiter sign-up requires a company and opens the hiring workspace', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await page.getByRole('button', { name: /^Recruiter/ }).click();
    await expect(page.getByLabel('Company')).toHaveAttribute('required', '');
    await signup(page, { role: 'recruiter', name: 'Rita Recruiter', email: unique('e2e.recruiter'), company: 'E2E Talent' });
    await expect(page.locator('.role-pill .on')).toHaveText('Recruiter');
    await expect(page.getByText('Post your first role')).toBeVisible();
  });

  test('duplicate e-mail is rejected', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await page.getByLabel('Full name').fill('Dup');
    await page.getByLabel('Email').fill('applicant@example.com');
    await page.getByLabel('Password').fill('Secret123!');
    await page.getByRole('button', { name: 'Create applicant account' }).click();
    await expect(page.locator('.banner.error')).toContainText('already exists');
  });

  test('each role only reaches its own workspace', async ({ page }) => {
    await login(page, 'applicant@example.com');
    await page.goto('/postings');
    await expect(page).toHaveURL(/\/$/); // recruiter route redirects home
    await expect(nav(page, 'Candidate evaluation')).toHaveCount(0);
    await logout(page);
    await login(page, 'recruiter@example.com');
    await page.goto('/roadmap');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Hiring overview/ })).toBeVisible();
  });

  test('session survives a page reload', async ({ page }) => {
    await login(page, 'applicant@example.com');
    await page.reload();
    await expect(page.locator('.sidebar')).toBeVisible();
    await expect(page.locator('.account')).toContainText('Demo Applicant');
  });
});
