import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const SAMPLES = fileURLToPath(new URL('../../../samples/', import.meta.url));
export const sample = (name) => SAMPLES + name;
export const DEMO_PASSWORD = 'Demo@12345';
export const AI_TIMEOUT = 4 * 60_000;
export const unique = (prefix) => `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.com`;

export async function login(page, email, password = DEMO_PASSWORD) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
}

export async function signup(page, { role, name, email, company, password = 'Secret123!' }) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByRole('button', { name: new RegExp(`^${role === 'recruiter' ? 'Recruiter' : 'Applicant'}`) }).click();
  await page.getByLabel('Full name').fill(name);
  if (role === 'recruiter') await page.getByLabel('Company').fill(company);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: `Create ${role} account` }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
}

export async function logout(page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
}

/** Collects uncaught page errors so every test can assert the UI never crashed. */
export function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Sidebar navigation link (avoids clashing with same-named buttons on the page). */
export const nav = (page, name) => page.locator('.sidebar').getByRole('link', { name, exact: true });
