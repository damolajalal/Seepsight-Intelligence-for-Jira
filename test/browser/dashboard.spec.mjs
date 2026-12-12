import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dashboardUrl = pathToFileURL(resolve('static/dashboard/build/index.html')).href;

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => console.log('BROWSER PAGE ERROR:', error.message));
  page.on('console', (message) => { if (message.type() === 'error') console.log('BROWSER CONSOLE ERROR:', message.text()); });
  await page.goto(dashboardUrl);
});

test('dashboard shows the resolved Jira project and Forge connection state', async ({ page }) => {
  await expect(page.locator('#connection-label')).toHaveAttribute('data-state', 'connected');
  await expect(page.locator('#connection-label')).toHaveText('Jira connected · Native analysis');
  await expect(page.locator('#project-chip')).toHaveText('Jira project · DEMO');
});

test('dashboard reports a failed context refresh and re-enables the control', async ({ page }) => {
  const url = new URL(dashboardUrl);
  url.searchParams.set('dashboardState', 'context-failure');
  await page.goto(url.href);
  await expect(page.locator('#connection-label')).toHaveAttribute('data-state', 'warning');
  const refresh = page.getByRole('button', { name: 'Refresh Jira project context' });
  await refresh.click();
  await expect(page.locator('#toast')).toContainText('Could not refresh Jira context');
  await expect(refresh).toBeEnabled();
  await expect(refresh).not.toHaveAttribute('aria-busy', 'true');
});

test('dashboard does not claim the Forge integration is ready when health is unavailable', async ({ page }) => {
  const url = new URL(dashboardUrl);
  url.searchParams.set('dashboardState', 'health-warning');
  await page.goto(url.href);
  await expect(page.locator('#connection-label')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#connection-label')).toHaveText('Jira connection unavailable');
});


test('dashboard handles an unexpected Forge health failure without exposing internal errors', async ({ page }) => {
  const url = new URL(dashboardUrl);
  url.searchParams.set('dashboardState', 'health-failure');
  await page.goto(url.href);
  await expect(page.locator('#connection-label')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#connection-label')).toHaveText('Jira connection unavailable');
  await expect(page.locator('body')).not.toContainText('SIMULATED_HEALTH_FAILURE_SECRET');
});

test('dashboard handles a project resolver failure without exposing internal errors', async ({ page }) => {
  const url = new URL(dashboardUrl);
  url.searchParams.set('dashboardState', 'project-failure');
  await page.goto(url.href);
  await expect(page.locator('#connection-label')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#connection-label')).toHaveText('Jira connection unavailable');
  await expect(page.locator('#project-chip')).toHaveText('Jira project · DEMO');
  await expect(page.locator('body')).not.toContainText('SIMULATED_PROJECT_FAILURE_SECRET');
});

test('dashboard navigation renders the investigations table and filters records', async ({ page }) => {
  await page.locator('.nav-item[data-view="investigations"]').click();
  await expect(page.locator('#page-title')).toHaveText('Investigations');
  const search = page.getByRole('searchbox', { name: 'Filter Investigations' });
  await search.fill('Northstar');
  await expect(page.locator('tbody tr:visible')).toHaveCount(1);
  await expect(page.locator('.result-count')).toHaveText('1 of 4 records');
  await search.fill('no matching supplier');
  await expect(page.locator('.empty-state')).toBeVisible();
  await expect(page.locator('.result-count')).toHaveText('0 of 4 records');
});

test('reviewers can follow a related record without closing the details dialog', async ({ page }) => {
  await page.locator('.nav-item[data-view="investigations"]').click();
  await page.getByRole('button', { name: 'View details for INV-024' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#record-dialog-title')).toHaveText('Delivery quantity mismatch');
  await expect(dialog).toContainText('1,000 units');
  await expect(dialog).toContainText('800 units');
  await expect(dialog).toContainText('200 units');
  await expect(dialog).toContainText('200 × ₦24,000 = ₦4,800,000');
  await expect(dialog).toContainText('SAMPLE-PO-0142');
  await expect(dialog).toContainText('SAMPLE-DN-8821');
  await expect(dialog).toContainText('SAMPLE-GRN-4418');
  await expect(dialog).toContainText('must be verified against the signed purchase order');
  await page.locator('#record-dialog-related [data-related-reference="FND-108"]').click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#record-dialog-title')).toHaveText('Delivered quantity below purchase order');
  await expect(dialog).toContainText('SAMPLE-PO-0142');
  await page.locator('#record-dialog-related [data-related-reference="ACT-032"]').click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#record-dialog-title')).toHaveText('Confirm delivery note and received quantity');
  await expect(dialog).toContainText('Linked investigation');
  await expect(dialog).toContainText('INV-024');
  await expect(dialog).toContainText('Linked finding');
  await expect(dialog).toContainText('FND-108');
  await expect(dialog).toContainText('Procurement team');
  await expect(dialog).toContainText('Reconcile the 1,000-unit purchase order against the 800-unit delivery');
  await expect(dialog).toContainText('SAMPLE-PO-0142 · SAMPLE-DN-8821 · SAMPLE-GRN-4418');
  await expect(dialog).toContainText('approved partial delivery, adjustment, or quality hold');
  await expect(dialog).toContainText('Open · sample workflow only');
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.nav-item[data-view="actions"]')).toBeFocused();
});

test('sample action completion is local and visibly updates its row', async ({ page }) => {
  await page.locator('.nav-item[data-view="actions"]').click();
  const row = page.locator('tbody tr').filter({ hasText: 'ACT-032' });
  await row.getByRole('button', { name: 'Mark complete' }).click();
  await expect(row).toContainText('Completed locally');
  await expect(row.getByRole('button', { name: 'Mark complete' })).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('preview only');
});

test('dashboard remains within a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const menuToggle = page.locator('#menu-toggle');
  await expect(menuToggle).toBeVisible();
  await expect(menuToggle).toHaveAttribute('aria-label', 'Open navigation');
  await menuToggle.click();
  await expect(menuToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(menuToggle).toHaveAttribute('aria-label', 'Close navigation');
  await page.locator('.nav-item[data-view="suppliers"]').click();
  await expect(menuToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#page-title')).toHaveText('Suppliers');
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});

test('dashboard opens the native Seepsight Rovo agent with procurement context', async ({ page }) => {
  await page.getByRole('button', { name: 'Ask Seepsight Rovo' }).click();
  await expect.poll(() => page.evaluate(() => globalThis.__lastRovoPayload || null)).toMatchObject({
    type: 'forge',
    agentName: 'Seepsight Procurement',
    agentKey: 'seepsight-procurement-agent'
  });
});

test('accepts JSON and Excel procurement datasets using the first worksheet', async ({ page }) => {
  const workbook = zipSync({
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Receipts" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>PO Number</t></is></c><c r="B1" t="inlineStr"><is><t>Accepted Qty</t></is></c><c r="C1" t="inlineStr"><is><t>Received Date</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>PO-JSON</t></is></c><c r="B2"><v>5</v></c><c r="C2" t="inlineStr"><is><t>2026-01-10</t></is></c></row></sheetData></worksheet>')
  });
  await page.locator('.nav-item[data-view="analysis"]').click();
  await page.locator('#procurement-files').setInputFiles([
    {
      name: 'orders.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([
        { 'PO Number': 'PO-JSON', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Ordered Qty': 10, 'PO Unit Price': 100, Currency: 'NGN' }
      ]))
    },
    {
      name: 'receipts.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(workbook)
    }
  ]);
  await expect(page.locator('.dataset-file-row')).toHaveCount(2);
  await expect(page.locator('#analysis-status')).toContainText('2 dataset(s) ready');
  await page.getByRole('button', { name: 'Analyse all datasets' }).click();
  await expect(page.locator('#analysis-status')).toContainText('2 datasets · 2 rows reviewed');
  await expect(page.locator('#analysis-results')).toContainText('Short delivery');
  await expect(page.locator('#analysis-results')).toContainText('500');
});

test('analyses multiple related CSV datasets in one Jira upload', async ({ page }) => {
  await page.locator('.nav-item[data-view="analysis"]').click();
  await page.locator('#procurement-files').setInputFiles([
    {
      name: 'orders.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('PO Number,Supplier,PO Date,Promised Date,Ordered Qty,PO Unit Price\nPO-1,Acme,2026-01-01,2026-01-02,10,100')
    },
    {
      name: 'receipts.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('PO Number,Accepted Qty,Received Date\nPO-1,10,2026-01-10')
    }
  ]);
  await expect(page.locator('.dataset-file-row')).toHaveCount(2);
  await expect(page.locator('#analysis-status')).toContainText('2 dataset(s) ready');
  await page.getByRole('button', { name: 'Analyse all datasets' }).click();
  await expect(page.locator('#analysis-status')).toContainText('2 datasets · 2 rows reviewed');
  await expect(page.locator('#analysis-results')).toContainText('Late delivery');
  await expect(page.locator('#analysis-results')).toContainText('Uploaded datasets');
  console.log('MULTI-CSV: analysis results rendered');
  await page.locator('.nav-item[data-view="findings"]').click();
  await expect(page.locator('#page-title')).toHaveText('Findings');
  const localFindingRows = page.locator('#secondary-view tbody').filter({ hasText: 'MULTI-1' });
  await expect(localFindingRows).toContainText('Late delivery');
  await expect(localFindingRows).toContainText('1');
  await page.getByRole('button', { name: 'View details for MULTI-1' }).click();
  await expect(page.getByRole('dialog')).toContainText('JIRA-NATIVE FINDING');
  await expect(page.getByRole('dialog')).toContainText('PO-1');
  await expect(page.getByRole('dialog')).toContainText('Promised Date');
  console.log('MULTI-CSV: company finding details rendered');
  await page.getByRole('button', { name: 'Close details' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.locator('.nav-item[data-view="overview"]').click();
  console.log('MULTI-CSV: clicked overview');
  await expect(page.locator('.notice')).toContainText('LIVE COMPANY ANALYSIS');
  console.log('MULTI-CSV: live notice verified');
  await expect(page.locator('.metrics')).not.toContainText('2,437');
  console.log('MULTI-CSV: company metrics verified');
  await expect(page.locator('#recent-investigations-body')).toContainText('Late delivery');
  console.log('MULTI-CSV: company queue category verified');
  await expect(page.locator('#recent-investigations-body')).not.toContainText('Northstar Supplies');
  console.log('MULTI-CSV: demo rows excluded from company queue');
  console.log('MULTI-CSV: company overview rendered');
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(page.locator('.metrics')).toContainText('2,437');
  await expect(page.locator('#recent-investigations-body')).toContainText('Northstar Supplies');
  console.log('MULTI-CSV: demo overview rendered');
  await page.getByRole('button', { name: 'Company', exact: true }).click();
  await expect(page.locator('.metrics')).not.toContainText('2,437');
  await expect(page.locator('#recent-investigations-body')).not.toContainText('Northstar Supplies');
  await expect(page.locator('.notice')).toContainText('LIVE COMPANY ANALYSIS');
  console.log('MULTI-CSV: returned to company overview');
  await page.getByRole('button', { name: 'Ask Seepsight Rovo' }).click();
  await expect.poll(() => page.evaluate(() => globalThis.__lastRovoPayload?.prompt || '')).toContain('workspaceMode="live"');
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await page.getByRole('button', { name: 'Ask Seepsight Rovo' }).click();
  await expect.poll(() => page.evaluate(() => globalThis.__lastRovoPayload?.prompt || '')).toContain('workspaceMode="demo"');
  console.log('MULTI-CSV: Rovo demo prompt verified');
});

test('company and demo dashboards remain separate while sharing the same layout', async ({ page }) => {
  await page.getByRole('button', { name: 'Company', exact: true }).click();
  await expect(page.locator('.notice')).toContainText('No company dataset has been uploaded');
  await expect(page.locator('.metrics')).not.toContainText('2,437');
  await expect(page.locator('.metrics')).toContainText('Not available');
  await expect(page.locator('#recent-queue-title')).toHaveText('Priority findings');
  await expect(page.locator('#recent-queue-action')).toHaveAttribute('data-view', 'findings');
  await expect(page.locator('#recent-investigations-body')).not.toContainText('Northstar Supplies');
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(page.locator('.notice')).toContainText('Synthetic sample figures only');
  await expect(page.locator('.metrics')).toContainText('2,437');
  await expect(page.locator('.metrics')).toContainText('NGN 148,489,249');
  await expect(page.locator('#recent-queue-title')).toHaveText('Recent investigations');
  await expect(page.locator('#recent-queue-action')).toHaveAttribute('data-view', 'investigations');
  await expect(page.locator('#recent-investigations-body')).toContainText('Northstar Supplies');
  await page.getByRole('button', { name: 'Refresh Jira project context' }).click();
  await expect(page.locator('.notice')).toContainText('Synthetic sample figures only');
  await expect(page.locator('.metrics')).toContainText('2,437');
});
