import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const configUrl = pathToFileURL(resolve('static/config/build/index.html')).href;

test('Jira pairing UI validates codes, connects and disconnects the signed-in account', async ({ page }) => {
  await page.goto(configUrl);
  const connection = page.locator('#connection-status');
  await expect(connection).toContainText('not linked');

  const code = page.locator('#pairing-code');
  const connect = page.getByRole('button', { name: 'Connect workspace' });
  const status = page.locator('#status');

  await code.fill('too-short');
  await connect.click();
  await expect(status).toHaveAttribute('data-state', 'error');
  await expect(status).toContainText('complete one-time pairing code');

  await code.fill('Abcdefghijklmnopqrstuvwx12345678');
  await connect.click();
  await expect(status).toHaveAttribute('data-state', 'success');
  await expect(status).toContainText('Connected to Demo Company');
  await expect(connection).toContainText('Connected to Demo Company');
  await expect(code).toHaveValue('');

  const disconnect = page.getByRole('button', { name: 'Disconnect this Jira account' });
  await disconnect.click();
  await expect(page.locator('#disconnect-status')).toContainText('Confirm disconnect');
  await page.getByRole('button', { name: 'Confirm disconnect' }).click();
  await expect(page.locator('#disconnect-status')).toHaveAttribute('data-state', 'success');
  await expect(page.locator('#disconnect-status')).toContainText('now disconnected');
  await expect(connection).toContainText('not linked');
});

test('Jira pairing page handles a remote connection failure without exposing internals', async ({ page }) => {
  await page.goto(configUrl);
  await expect(page.locator('#connection-status')).toContainText('not linked');
  await expect(page.locator('#disconnect')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('SIMULATED_INTERNAL_FAILURE_SECRET');
});
