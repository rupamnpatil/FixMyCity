import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('alert expiry uses IST and removes an alert from open pages after its deadline', { timeout: 45000 }, async () => {
  const server = await createServer({ mode: 'demo', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const page = await browser.newPage({ timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' });
    await page.clock.install({ time: new Date('2030-01-02T18:28:00.000Z') });
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.goto(base);
    const switchRole = async (name) => {
      await page.getByLabel('Demo role switcher').click();
      await page.getByRole('button', { name, exact: true }).click();
    };
    await switchRole('Super Admin');
    await page.goto(base + '/admin/announcements');
    const expiry = page.getByLabel('Expires at (IST, optional)');
    await expiry.fill('2030-01-02T23:57');
    assert.equal(await expiry.evaluate(input => input.validity.rangeUnderflow), true);
    await expiry.fill('2030-01-03T00:01');
    await page.getByPlaceholder('e.g. Heavy Rain Alert or Scheduled Maintenance').fill('Overnight water work');
    await page.getByPlaceholder('Provide affected areas, safety guidelines, and helpline numbers...').fill('Crews are inspecting a valve.');
    await page.getByLabel('Target Jurisdiction / Ward').selectOption('ward-01');
    await page.getByRole('button', { name: 'Publish to Citizen Apps' }).click();
    const deadline = page.locator('time[datetime="2030-01-02T18:31:00.000Z"]');
    await deadline.waitFor();
    assert.match(await deadline.textContent(), /3 Jan 2030.*12:01.*IST/i);
    await switchRole('Verified Citizen');
    await page.goto(base + '/app/alerts');
    const alert = page.getByRole('heading', { name: 'Overnight water work' });
    await alert.waitFor();
    await page.clock.fastForward(4 * 60_000);
    await alert.waitFor({ state: 'hidden' });
    await switchRole('Super Admin');
    await page.goto(base + '/admin/announcements');
    await page.getByText('Monsoon drain inspections', { exact: true }).waitFor();
    assert.equal(await alert.count(), 0);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('a delegated district admin can find its local body and appoint staff from a phone-sized screen', { timeout: 45000 }, async () => {
  const server = await createServer({ mode: 'production', define: { 'import.meta.env.VITE_API_URL': '"/api"', 'import.meta.env.VITE_SOCKET_URL': '"/"' }, server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const user = { id: 'district-admin', name: 'District official', role: 'admin', jurisdictionId: 'district-a', isAreaOfficial: true, jurisdiction: { name: 'District A', type: 'district' } };
    const areas = [
      { _id: 'district-a', name: 'District A', type: 'district', ancestorIds: [] },
      { _id: 'local-a', name: 'Local Body A', type: 'municipality', parentId: 'district-a', ancestorIds: ['district-a'] },
    ];
    const report = { _id: 'district-ticket', description: 'Drain blocked near a footpath', category: 'drainage', status: 'submitted',
      createdAt: '2025-01-01T00:00:00Z', reporterId: { name: 'Citizen' }, municipalityId: areas[1] };
    let appointment;
    const staff = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user } });
      if (url.pathname === '/api/jurisdictions') return route.fulfill({ json: { areas, scope: user.jurisdictionId } });
      if (url.pathname === '/api/jurisdictions/staff/local-admin' && route.request().method() === 'DELETE') {
        staff.length = 0;
        return route.fulfill({ json: { id: 'local-admin' } });
      }
      if (url.pathname === '/api/jurisdictions/local-a' && route.request().method() === 'DELETE') {
        areas.splice(1, 1);
        return route.fulfill({ json: { id: 'local-a' } });
      }
      if (url.pathname === `/api/reports/${report._id}`) return route.fulfill({ json: { report } });
      if (url.pathname === '/api/jurisdictions/staff') {
        if (route.request().method() === 'POST') {
          appointment = route.request().postDataJSON();
          staff.push({ _id: 'local-admin', name: appointment.name, email: appointment.email, jurisdictionId: { name: 'Local Body A', type: 'municipality' } });
          return route.fulfill({ status: 201, json: { user: staff[0] } });
        }
        return route.fulfill({ json: { staff, pages: 1 } });
      }
      return route.fulfill({ json: { authorities: [], reports: [], notifications: [] } });
    });
    await page.addInitScript((account) => {
      sessionStorage.setItem('token', 'district-session');
      sessionStorage.setItem('user', JSON.stringify(account));
    }, user);
    await page.goto(`${base}/admin/areas`);
    await page.getByRole('heading', { name: 'Areas and staff' }).waitFor();
    await page.getByRole('searchbox', { name: 'Find an area' }).fill('Local Body');
    await page.getByRole('button', { name: /District A \/ Local Body A/ }).click();
    const appointStaff = page.getByRole('button', { name: 'Appoint staff' });
    await appointStaff.click();
    const staffDialog = page.getByRole('dialog', { name: 'Appoint staff' });
    await staffDialog.waitFor();
    await page.keyboard.press('Escape');
    await staffDialog.waitFor({ state: 'hidden' });
    assert.equal(await appointStaff.evaluate((element) => document.activeElement === element), true);
    await appointStaff.click();
    await page.getByLabel('Full name').fill('Municipal staff');
    await page.getByLabel('Work email').fill('staff@example.com');
    await page.getByLabel('Initial password').fill('test-fixture-pass');
    const assignment = page.getByLabel('Assigned area or team');
    assert.equal(await assignment.locator('option[value="area:district-a"]').count(), 1);
    assert.equal(await assignment.inputValue(), 'area:local-a');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('heading', { name: 'Municipal staff' }).waitFor();
    assert.equal(appointment.jurisdictionId, 'local-a');
    assert.equal(await page.getByRole('button', { name: 'Appoint official' }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.FIXMYCITY_SCREENSHOTS) {
      await mkdir(process.env.FIXMYCITY_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: resolve(process.env.FIXMYCITY_SCREENSHOTS, 'areas-mobile.png'), animations: 'disabled' });
    }
    await page.goto(`${base}/admin/super/users`);
    await page.waitForURL(`${base}/admin`);
    await page.goto(`${base}/admin?ticket=${report._id}`);
    await page.getByText(report.description, { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'Mark In Progress' }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Reporter contact details' }).count(), 0);
    await page.goto(`${base}/admin/areas`);
    await page.getByRole('button', { name: /District A \/ Local Body A/ }).click();
    await page.getByRole('button', { name: 'Remove staff' }).click();
    let dialog = page.getByRole('dialog', { name: 'Remove staff' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('heading', { name: 'Municipal staff' }).waitFor();
    await page.getByRole('button', { name: 'Remove staff' }).click();
    await dialog.getByRole('button', { name: 'Remove staff' }).click();
    await page.getByRole('heading', { name: 'Municipal staff' }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Remove area' }).click();
    dialog = page.getByRole('dialog', { name: 'Remove area' });
    await dialog.getByRole('button', { name: 'Remove area' }).click();
    await page.getByRole('button', { name: /District A \/ Local Body A/ }).waitFor({ state: 'hidden' });
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('a super admin assigns a ward department and its officer receives only that queue', { timeout: 45000 }, async () => {
  const server = await createServer({ mode: 'demo', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(15000);
    await page.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const switchRole = async (name) => {
      await page.getByLabel('Demo role switcher').click();
      await page.getByRole('button', { name, exact: true }).click();
    };
    await page.goto(base);
    await switchRole('Super Admin');
    await page.waitForURL('**/admin/super');
    await page.goto(`${base}/admin/super/authorities`);
    await page.getByRole('button', { name: 'Ward 01', exact: true }).click();
    await page.getByRole('button', { name: 'Add department' }).click();
    await page.getByLabel('Department', { exact: true }).selectOption('Water');
    await page.locator('form').getByRole('button', { name: 'Add department', exact: true }).click();
    await page.getByRole('article', { name: 'Ward 01 · Water' }).getByRole('link', { name: 'Assign officers' }).click();
    const officer = page.getByRole('row').filter({ hasText: 'Demo Roads Officer' });
    await officer.getByLabel('Choose a ward and department').selectOption({ label: 'Ward 01 · Water' });
    await page.getByText('Officer team updated.', { exact: true }).waitFor();

    await switchRole('Verified Citizen');
    await page.waitForURL('**/app/feed');
    const submitted = await page.evaluate(async () => {
      const { default: client } = await import('/src/services/api.ts');
      const { default: photoUrl } = await import('/src/assets/demo/road-before.webp');
      const photo = await (await fetch(photoUrl)).blob();
      async function send(category, description) {
        const form = new FormData();
        for (const [field, value] of Object.entries({ category, description, lat: '18.503', lng: '73.806', address: 'Ward 01' })) {
          form.append(field, value);
        }
        form.append('photo', photo, 'sample.webp');
        return (await client.post('/reports', form)).data.report;
      }
      return Promise.all([send('water', 'Sample leak near the path'), send('pothole', 'Sample pothole near the path')]);
    });
    assert.equal(submitted[0].authorityId.department, 'Water');
    assert.equal(submitted[1].authorityId.department, 'Roads');

    await switchRole('Super Admin');
    await page.waitForURL('**/admin/super');
    await page.goto(`${base}/admin`);
    const mobileMenu = page.getByRole('button', { name: 'Toggle navigation' });
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false');
    assert.equal(await mobileMenu.evaluate((element) => document.activeElement === element), true);
    await page.getByText('More filters', { exact: true }).click();
    const departmentFilter = page.getByLabel('Filter tickets by department');
    await departmentFilter.waitFor();
    assert.equal(await departmentFilter.locator('option').count(), 11);
    await departmentFilter.selectOption('Water');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    const waterTicket = page.getByRole('button', { name: /Sample leak near the path/ });
    await waterTicket.waitFor();
    assert.equal(await page.getByRole('button', { name: /Sample pothole near the path/ }).count(), 0);
    await page.getByRole('button', { name: 'Needs attention', exact: true }).click();
    await page.getByRole('button', { name: /Sample pothole near the path/ }).waitFor();
    assert.equal(await waterTicket.count(), 0);
    await page.getByRole('button', { name: 'Needs attention', exact: true }).click();
    await waterTicket.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.FIXMYCITY_SCREENSHOTS) {
      await mkdir(process.env.FIXMYCITY_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: resolve(process.env.FIXMYCITY_SCREENSHOTS, 'operations-mobile.png'), animations: 'disabled' });
    }
    await waterTicket.click();
    const closeTicket = page.getByRole('button', { name: 'Close Inspector (Esc)' });
    await closeTicket.waitFor();
    assert.equal(await closeTicket.evaluate((element) => document.activeElement === element), true);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Report details' }).waitFor({ state: 'hidden' });
    assert.equal(await waterTicket.evaluate((element) => document.activeElement === element), true);
    await page.getByText('More filters', { exact: true }).click();
    await departmentFilter.selectOption('Water');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await waterTicket.waitFor();
    await page.setViewportSize({ width: 320, height: 680 });
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    const reportMap = page.getByRole('region', { name: 'Report map', exact: true });
    const mapSearch = reportMap.getByRole('searchbox', { name: 'Search the operations map' });
    await mapSearch.waitFor();
    const mapCanvas = reportMap.locator('.leaflet-container');
    const mobileMap = await mapCanvas.boundingBox();
    assert.ok(mobileMap.height >= 408, 'The map should fill at least 60% of the phone viewport.');
    assert.equal(await page.getByRole('region', { name: 'Report queue', exact: true }).count(), 0);
    assert.equal(await reportMap.locator('.leaflet-overlay-pane path').count(), 0);
    const mapTools = reportMap.getByLabel('Map tools', { exact: true });
    await mapTools.click();
    await reportMap.getByRole('combobox', { name: 'Jump to ward' }).selectOption({ label: 'Ward 01' });
    await mapTools.click();
    const boundaries = reportMap.getByRole('button', { name: 'Ward boundaries' });
    await boundaries.click();
    await reportMap.locator('.leaflet-overlay-pane path').first().waitFor({ state: 'attached' });
    await mapTools.click();
    assert.equal(await boundaries.getAttribute('aria-pressed'), 'true');
    await boundaries.click();
    await reportMap.locator('.leaflet-overlay-pane path').first().waitFor({ state: 'detached' });
    await reportMap.getByRole('button', { name: 'Fit reports' }).click();
    await mapSearch.fill('leak near the path');
    await mapSearch.press('Enter');
    await reportMap.getByRole('button', { name: /Sample leak near the path/ }).click();
    await page.getByRole('dialog', { name: 'Report details' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Report details' }).waitFor({ state: 'hidden' });
    const mapFilters = page.getByRole('button', { name: 'Filters', exact: true });
    const filterPanel = page.getByRole('region', { name: 'Filters', exact: true });
    assert.equal(await filterPanel.count(), 0);
    await mapFilters.click();
    await filterPanel.getByRole('button', { name: 'Clear all filters' }).click();
    await page.keyboard.press('Escape');
    await filterPanel.waitFor({ state: 'hidden' });
    assert.equal(await mapFilters.evaluate((element) => document.activeElement === element), true);
    await reportMap.getByTitle('Reports at this location (2)', { exact: true }).click();
    await reportMap.getByRole('button', { name: /Sample pothole near the path/ }).click();
    await page.getByRole('dialog', { name: 'Report details' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Report details' }).waitFor({ state: 'hidden' });
    if (process.env.FIXMYCITY_SCREENSHOTS) {
      await mapCanvas.scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(process.env.FIXMYCITY_SCREENSHOTS, 'report-map-mobile.png'), animations: 'disabled' });
    }
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await waterTicket.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await switchRole('Ward Officer');
    await page.waitForURL('**/admin');
    const visible = await page.evaluate(async ([water, roads]) => {
      const { default: client } = await import('/src/services/api.ts');
      const queue = (await client.get('/reports')).data.reports.map(({ _id }) => _id);
      const other = await client.get(`/reports/${roads}`).then(() => 200, (error) => error.response.status);
      return { queueHasWater: queue.includes(water), queueHasRoads: queue.includes(roads), other };
    }, submitted.map(({ _id }) => _id));
    assert.deepEqual(visible, { queueHasWater: true, queueHasRoads: false, other: 403 });
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('citizens can save a private residence at sign-up and edit it from Profile', { timeout: 45000 }, async () => {
  const server = await createServer({ mode: 'demo', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    page.setDefaultTimeout(12000);
    await page.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await page.goto(`${base}/signup`);
    await page.locator('input[type=text]').fill('Demo Resident');
    await page.locator('input[type=email]').fill('residence-tester@fixmycity.example');
    await page.locator('input[type=password]').nth(0).fill('DemoPass#123');
    await page.locator('input[type=password]').nth(1).fill('DemoPass#123');
    await page.getByRole('checkbox', { name: 'Add my permanent address (optional)' }).check();
    await page.getByLabel('Permanent address', { exact: true }).fill('12 Example Road, Ward Centre');
    await page.getByLabel('Your ward', { exact: true }).selectOption('ward-01');
    assert.equal(await page.getByRole('checkbox', { name: 'Email me alerts for my ward and the city' }).isChecked(), true);
    await page.getByRole('button', { name: 'Create Citizen Account' }).click();
    await page.waitForURL('**/verify-otp');
    const shownCode = page.locator('span.font-mono').filter({ hasText: /^\d{6}$/ });
    await page.getByLabel('Six-digit verification code').fill(await shownCode.innerText());
    await page.getByRole('button', { name: 'Verify & Continue' }).click();
    await page.waitForURL('**/app/feed');

    await page.goto(`${base}/app/profile`);
    const residence = page.getByRole('region', { name: 'Permanent residence' });
    const address = residence.getByLabel('Permanent address', { exact: true });
    const emailAlerts = residence.getByRole('checkbox', { name: 'Email me alerts for my ward and the city' });
    assert.equal(await address.inputValue(), '12 Example Road, Ward Centre');
    const sessionUser = await page.evaluate(async () => {
      const { default: client } = await import('/src/services/api.ts');
      return (await client.get('/auth/me')).data.user;
    });
    assert.equal(sessionUser.residence, undefined);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await address.fill('14 Example Road, Ward Centre');
    await emailAlerts.uncheck();
    await residence.getByRole('button', { name: 'Save residence' }).click();
    await page.getByText('Residence details saved.').waitFor();
    await page.reload();
    assert.equal(await address.inputValue(), '14 Example Road, Ward Centre');
    assert.equal(await emailAlerts.isChecked(), false);
    await residence.getByRole('button', { name: 'Remove address' }).click();
    await page.getByText('Residence details removed.').waitFor();
    assert.equal(await address.inputValue(), '');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('demo completes resident-to-officer workflow and isolates super-admin routes', { timeout: 60000 }, async () => {
  const server = await createServer({ mode: 'demo', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const port = server.httpServer.address().port;
  const base = `http://127.0.0.1:${port}`;
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome',
      headless: true,
      args: ['--use-fake-device-for-media-stream'],
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [];
    const capture = async (name) => {
      const folder = process.env.FIXMYCITY_SCREENSHOTS;
      if (!folder) return;
      await mkdir(folder, { recursive: true });
      await page.screenshot({ path: resolve(folder, `${name}.png`), animations: 'disabled' });
    };
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const selectRole = async (label) => {
      await page.locator('summary[aria-label="Demo role switcher"]').click({ timeout: 5000 }).catch(async (error) => {
        throw new Error(`Demo switcher failed: ${errors.join('; ') || await page.locator('body').innerText()}`, { cause: error });
      });
      await page.getByRole('button', { name: label, exact: true }).click();
    };
    const request = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
      const { default: client } = await import('/src/services/api.ts');
      try {
        const response = await client.request({ method, url: path, data: body });
        return { status: response.status, data: response.data };
      } catch (error) {
        if (!error.response) throw error;
        return { status: error.response.status, data: error.response.data };
      }
    }, { method, path, body });

    await page.goto(base);
    await page.getByRole('heading', { name: 'See a local issue? Put it on the map.' }).waitFor();
    const resolutionMeter = page.getByRole('meter', { name: 'Share of reports marked resolved' });
    assert.deepEqual(await resolutionMeter.evaluate((meter) => [meter.value, meter.max]), [1, 5]);
    const preview = page.getByRole('region', { name: 'Pothole near a bus stop' });
    await preview.waitFor();
    await page.getByRole('link', { name: 'See an example repair' }).click();
    await page.waitForURL('**/#repair-example');
    assert.equal(await preview.evaluate((element) => element === document.activeElement), true);
    const resolved = preview.getByRole('button', { name: 'Resolved', exact: true });
    const submitted = preview.getByRole('button', { name: 'Submitted', exact: true });
    const comparison = preview.getByLabel('Drag to compare the repair');
    const repairPhoto = preview.getByAltText('After the repair');
    await repairPhoto.evaluate((img) => img.decode());
    assert.equal(await resolved.getAttribute('aria-pressed'), 'true');
    await submitted.tap();
    await preview.getByText('Photo submitted by the resident').waitFor();
    assert.equal(await comparison.count(), 0);
    assert.equal(await repairPhoto.count(), 0);
    const assigned = preview.getByRole('button', { name: 'Assigned', exact: true });
    await assigned.press('Enter');
    await preview.getByText('The report goes to the ward team, which can post updates as work progresses.').waitFor();
    assert.equal(await assigned.getAttribute('aria-pressed'), 'true');
    await resolved.tap();
    await comparison.waitFor();
    const repairViews = preview.getByRole('group', { name: 'Repair photo view' });
    await repairViews.getByRole('button', { name: 'After', exact: true }).tap();
    assert.equal(await comparison.inputValue(), '0');
    await repairViews.getByRole('button', { name: 'Before', exact: true }).press('Enter');
    assert.equal(await comparison.inputValue(), '100');
    const splitView = repairViews.getByRole('button', { name: 'Side by side', exact: true });
    await splitView.tap();
    assert.equal(await comparison.inputValue(), '50');
    assert.equal(await splitView.getAttribute('aria-pressed'), 'true');
    const moreIssues = page.getByText('More issue types', { exact: true });
    const drainage = page.getByRole('link', { name: 'Drainage', exact: true });
    await drainage.waitFor({ state: 'hidden' });
    await moreIssues.press('Enter');
    assert.equal(await drainage.getAttribute('href'), '/signup?category=drainage');
    const faq = page.getByRole('region', { name: 'Frequently asked questions' });
    const routingQuestion = faq.getByText('Who receives my report?', { exact: true });
    const routingAnswer = faq.getByText(/We use the location and type of problem/);
    await routingQuestion.click();
    await routingAnswer.waitFor();
    await faq.getByText('How can I check what was fixed?', { exact: true }).press('Enter');
    await routingAnswer.waitFor({ state: 'hidden' });
    assert.equal(await faq.getByRole('link', { name: 'Help & support' }).getAttribute('href'), '/support');
    const phoneGuide = page.getByRole('region', { name: 'Add FixMyCity to your home screen' });
    await phoneGuide.getByText(/Open FixMyCity in Chrome/).waitFor();
    await phoneGuide.getByRole('button', { name: 'iPhone', exact: true }).tap();
    await phoneGuide.getByText(/Open FixMyCity in Safari/).waitFor();
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, {
        prompt: async () => { window.dispatchEvent(new Event('appinstalled')); },
        userChoice: Promise.resolve({ outcome: 'accepted' }),
      });
      window.dispatchEvent(event);
    });
    await phoneGuide.getByRole('button', { name: 'Install FixMyCity', exact: true }).click();
    await phoneGuide.getByRole('status').getByText('FixMyCity is installed on this device.').waitFor();
    await page.getByLabel('Site language').selectOption('mr');
    await page.getByRole('heading', { name: /स्थानिक समस्या/ }).waitFor();
    await page.getByRole('heading', { name: 'बस थांब्याजवळ खड्डा' }).waitFor();
    await page.getByRole('heading', { name: 'तक्रार कशी नोंदवावी' }).waitFor();
    await page.getByRole('heading', { name: 'वारंवार विचारले जाणारे प्रश्न' }).waitFor();
    await page.getByRole('heading', { name: 'FixMyCity होम स्क्रीनवर जोडा' }).waitFor();
    await page.setViewportSize({ width: 320, height: 780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const afterLabel = page.locator('.repair-comparison-photo').getByText('नंतर', { exact: true });
    assert.equal(await afterLabel.evaluate((node) =>
      node.getBoundingClientRect().right <= node.closest('figure').getBoundingClientRect().right), true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Site language').selectOption('en');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.evaluate(() => scrollTo(0, 0));
    await capture('public-mobile');
    if (process.env.FIXMYCITY_SCREENSHOTS) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await capture('public-desktop');
      await page.locator('.public-report-shortcuts').evaluate((section) => section.scrollIntoView());
      await capture('public-desktop-issues');
      await phoneGuide.evaluate((section) => section.scrollIntoView({ block: 'center' }));
      await capture('public-desktop-phone-guide');
      await faq.evaluate((section) => section.scrollIntoView({ block: 'end' }));
      await capture('public-desktop-faq');
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await comparison.focus();
    await comparison.press('ArrowRight');
    assert.equal(await comparison.inputValue(), '51');
    await repairPhoto.scrollIntoViewIfNeeded();
    const photoBox = await repairPhoto.boundingBox();
    await page.mouse.click(photoBox.x + photoBox.width * 0.75, photoBox.y + photoBox.height * 0.5);
    assert.ok(Number(await comparison.inputValue()) >= 74);

    await selectRole('Verified Citizen');
    await page.waitForURL('**/app/feed');
    const pothole = page.getByRole('link', { name: 'Pothole', exact: true }).first();
    const blockedDrain = page.getByRole('link', { name: 'Drainage', exact: true });
    await pothole.waitFor();
    await blockedDrain.waitFor();
    const category = page.getByLabel('Type of problem', { exact: true });
    await category.selectOption('pothole');
    await blockedDrain.waitFor({ state: 'hidden' });
    await pothole.waitFor();
    await page.getByRole('status').filter({ hasText: 'Reports shown (2)' }).waitFor();
    const statusFilters = page.getByRole('group', { name: 'Filter by status', exact: true });
    await statusFilters.getByRole('button', { name: 'Submitted', exact: true }).click();
    await blockedDrain.waitFor({ state: 'hidden' });
    assert.equal(await category.inputValue(), 'pothole');
    await statusFilters.getByRole('button', { name: 'All', exact: true }).click();
    await pothole.waitFor();
    const feedSearch = page.getByRole('searchbox');
    await feedSearch.fill('pothole');
    await feedSearch.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Reports shown (2)' }).waitFor();
    assert.equal(await page.getByText('Pothole near the bus stop', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    assert.equal(await feedSearch.inputValue(), '');
    await feedSearch.fill('No matching reports');
    await page.getByRole('status').filter({ hasText: 'Reports shown (0)' }).waitFor();
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await pothole.waitFor();
    assert.equal(await feedSearch.inputValue(), '');
    assert.equal(await statusFilters.getByRole('button', { name: 'All', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await capture('citizen-mobile');
    assert.equal((await request('get', '/users')).status, 403);
    assert.equal((await request('post', '/reports/demo-report-1001/upvote')).status, 400);
    await page.getByRole('link', { name: 'Map', exact: true }).click();
    await page.waitForURL('**/app/map');
    await page.context().grantPermissions(['geolocation'], { origin: base });
    await page.context().setGeolocation({ latitude: 18.5121, longitude: 73.8081 });
    await page.getByRole('button', { name: 'Use my location' }).click();
    await page.getByRole('status').getByText(/The blue dot shows your current location/).waitFor();
    const liveMap = page.locator('.leaflet-container');
    await liveMap.locator('.civic-current-location').waitFor();
    assert.equal(await liveMap.locator('img.leaflet-marker-icon').count(), 0);
    await liveMap.click({ position: { x: 90, y: 190 } });
    await liveMap.locator('img.leaflet-marker-icon').evaluate((img) => img.decode());
    await liveMap.locator('img.leaflet-marker-icon').click();
    await page.getByRole('button', { name: /Report Issue Here/ }).click();
    await page.waitForURL(/\/app\/report\?lat=[^&]+&lng=/);

    await page.goto(`${base}/app/report?lat=18.5038&lng=73.8206`);
    await page.getByText('Location selected', { exact: true }).waitFor();
    await page.locator('img.leaflet-marker-icon').evaluate((img) => img.decode());
    const publicNearby = await request('get', '/reports/nearby?lat=18.5038&lng=73.8206&radius=15&category=pothole&activeOnly=true');
    assert.deepEqual(publicNearby.data.reports, []);
    assert.equal(await page.getByRole('button', { name: 'Vote for existing report' }).count(), 0);
    const locationSearch = page.getByLabel('Search for a report location');
    await locationSearch.fill('Market');
    await locationSearch.press('Enter');
    await page.getByRole('button', { name: 'Market entrance, Ward 01', exact: true }).click();
    const reportAddress = page.getByLabel('Address or nearby landmark');
    assert.equal(await reportAddress.inputValue(), 'Market entrance, Ward 01');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.goto(`${base}/app/report?lat=18.5121`);
    await page.getByText('No location selected', { exact: true }).waitFor();
    const galleryPicker = page.getByLabel('Choose photo', { exact: true });
    assert.equal(await galleryPicker.getAttribute('capture'), null);
    const [gallery] = await Promise.all([page.waitForEvent('filechooser'), galleryPicker.tap()]);
    await gallery.setFiles(fileURLToPath(new URL('../src/assets/demo/road-before.webp', import.meta.url)));
    await page.getByText(/Image ready/).waitFor();
    const evidencePreview = page.getByAltText('Selected photo');
    await evidencePreview.evaluate((image) => image.decode());
    const galleryPreview = await evidencePreview.getAttribute('src');

    const openCamera = page.getByRole('button', { name: 'Open camera', exact: true });
    const cameraDialog = page.getByRole('dialog', { name: 'Report camera' });
    await page.evaluate(() => {
      const media = navigator.mediaDevices;
      const getUserMedia = media.getUserMedia;
      media.getUserMedia = async () => {
        media.getUserMedia = getUserMedia;
        throw new DOMException('Camera access denied', 'NotAllowedError');
      };
    });
    await openCamera.tap();
    await page.getByRole('alert').getByText(/Camera access is blocked/).waitFor();
    assert.equal(await evidencePreview.getAttribute('src'), galleryPreview);
    await page.context().grantPermissions(['geolocation', 'camera'], { origin: base });
    await openCamera.tap();
    await page.waitForFunction(() => document.querySelector('dialog video')?.srcObject != null);
    const videoStream = await cameraDialog.locator('video').evaluateHandle((video) => video.srcObject);
    await cameraDialog.getByRole('button', { name: 'Take photo', exact: true }).tap();
    await cameraDialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await videoStream.evaluate((stream) => stream.getTracks().map((track) => [track.kind, track.readyState])), [['video', 'ended']]);
    await videoStream.dispose();
    await page.waitForFunction((previous) => document.querySelector('.civic-report-photo img')?.src !== previous, galleryPreview);
    await evidencePreview.evaluate((image) => image.decode());
    await page.locator('textarea').fill('Demo pothole beside the community park gate');
    const submitReport = page.getByRole('button', { name: 'Send Report', exact: true });
    await submitReport.click();
    await page.getByText('Choose a location for the issue before submitting.', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Search for a report location').evaluate((input) => input === document.activeElement), true);
    await page.getByRole('button', { name: 'Use my location' }).click();
    await page.getByText('18.51210, 73.80810', { exact: true }).waitFor();
    await reportAddress.fill('Community park, east gate');
    const previousRewards = (await request('get', '/users/me/stats')).data;
    await submitReport.click();
    await page.waitForURL('**/app/ticket/*');
    const reportId = new URL(page.url()).pathname.split('/').at(-1);
    const submittedReport = (await request('get', `/reports/${reportId}`)).data.report;
    assert.equal(submittedReport.authorityId._id, 'ward-01');
    assert.deepEqual(submittedReport.location.coordinates, [73.8081, 18.5121]);
    assert.equal(submittedReport.address, 'Community park, east gate');
    const vote = await request('post', '/reports/demo-report-1002/upvote');
    assert.equal(vote.data.upvoted, true);
    const rewards = (await request('get', '/users/me/stats')).data;
    assert.equal(rewards.stats.reportCount, previousRewards.stats.reportCount + 1);
    assert.equal(rewards.stats.votesGiven, previousRewards.stats.votesGiven + 1);
    assert.equal(rewards.points, previousRewards.points + 10);
    await page.goto(`${base}/app/rewards`);
    await page.getByText(`${rewards.points} Points`, { exact: true }).waitFor();
    const given = page.locator('dl > div').filter({ hasText: 'Votes you gave' });
    assert.equal(await given.locator('dd').innerText(), String(rewards.stats.votesGiven));

    await page.getByRole('link', { name: 'My Reports', exact: true }).click();
    const myReport = page.getByRole('link', { name: /Demo pothole beside the community park gate/ });
    const pastRepair = page.getByRole('link', { name: /Pothole near the bus stop/ });
    await myReport.waitFor();
    await pastRepair.getByText('Repair photo', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open 1', exact: true }).click();
    await pastRepair.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Refresh my reports' }).click();
    await myReport.waitFor();
    await page.getByRole('button', { name: 'Rejected 0', exact: true }).click();
    await page.getByText('No reports match this status.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Show all my reports' }).click();
    await pastRepair.waitFor();
    const reportList = page.getByRole('region', { name: 'My Reports', exact: true }).getByRole('list');
    assert.equal(await reportList.getByRole('listitem').count(), 2);
    await capture('my-reports-mobile');
    await page.setViewportSize({ width: 320, height: 780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 1440, height: 900 });
    const reportBounds = await myReport.boundingBox();
    const repairBounds = await pastRepair.boundingBox();
    assert.equal(reportBounds.x, repairBounds.x);
    assert.ok(repairBounds.y >= reportBounds.y + reportBounds.height, 'Reports stay in one column on desktop');
    await capture('my-reports-desktop');
    await page.setViewportSize({ width: 390, height: 844 });

    await selectRole('Ward Officer');
    await page.waitForURL('**/admin');
    await page.getByText('Demo pothole beside the community park gate', { exact: false }).first().waitFor();
    const mobileMenu = page.getByRole('button', { name: 'Toggle navigation' });
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true');
    await page.getByRole('link', { name: 'Report Stats' }).waitFor();
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Table', exact: true }).getAttribute('aria-pressed'), 'true');
    const moreFilters = page.getByText('More filters', { exact: true });
    await moreFilters.click();
    const queueCategory = page.getByLabel('Filter tickets by category');
    const queueSearch = page.getByRole('searchbox', { name: 'Search tickets' });
    const selectAllTickets = page.getByRole('checkbox', { name: 'Select all tickets on this page' });
    await page.getByRole('checkbox', { name: 'Select ticket Demo pothole beside the community park gate' }).check();
    assert.equal(await selectAllTickets.evaluate((checkbox) => checkbox.indeterminate), true);
    await queueCategory.selectOption('drainage');
    await page.getByRole('checkbox', { name: 'Select ticket Blocked drain near the school entrance' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Apply Status' }).count(), 0);
    assert.equal(await selectAllTickets.isChecked(), false);
    await queueCategory.selectOption('pothole');
    await moreFilters.click();
    await queueSearch.fill('community park');
    await page.getByRole('button', { name: 'Remove filter community park' }).click();
    assert.equal(await queueSearch.inputValue(), '');
    assert.equal(await queueCategory.inputValue(), 'pothole');
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    assert.equal(await queueCategory.inputValue(), '');
    assert.equal((await request('get', '/reports/demo-report-1003')).status, 403);
    assert.equal((await request('patch', `/reports/${reportId}/status`, { status: 'resolved', note: 'Fixed the pothole.' })).status, 400);
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await mobileMenu.isVisible(), false);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    assert.equal(await page.getByRole('region', { name: 'Report map', exact: true }).count(), 0);
    await capture('operations-desktop');
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    const desktopMap = page.getByRole('region', { name: 'Report map', exact: true }).locator('.leaflet-container');
    await desktopMap.waitFor();
    assert.ok((await desktopMap.boundingBox()).height >= 630, 'The map should fill at least 70% of the desktop viewport.');
    await capture('report-map-desktop');
    await page.goto(`${base}/admin?ticket=${reportId}`);
    const dossier = page.getByRole('dialog', { name: 'Report details' });
    await dossier.getByLabel('Staff note').fill('Fixed the pothole and inspected the surface.');
    assert.equal(await dossier.getByRole('region', { name: 'Reporter contact details' }).count(), 0);
    await dossier.getByLabel('Add repair photo').setInputFiles(fileURLToPath(new URL('../src/assets/demo/road-after.webp', import.meta.url)));
    await dossier.getByRole('button', { name: 'Mark Resolved', exact: true }).click();
    await dossier.getByAltText('After the repair').waitFor();
    assert.equal((await request('get', `/reports/${reportId}`)).data.report.status, 'resolved');
    await dossier.getByTitle('Close Inspector (Esc)').click();
    await dossier.waitFor({ state: 'hidden' });
    await page.locator('summary[aria-label="Demo role switcher"]').click();
    await page.getByRole('button', { name: 'Simulate incoming report' }).click();
    await page.getByRole('status').filter({ hasText: 'Sample report sent to the ward queue.' }).waitFor();
    await page.locator('summary[aria-label="Demo role switcher"]').click();
    await page.getByText(/New sample report: damaged asphalt beside a pedestrian route/).first().waitFor();
    await page.goto(`${base}/admin/analytics`);
    await page.getByRole('heading', { name: 'Report Stats', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Reports by ward' }).waitFor();
    assert.equal((await request('get', '/reports/analytics')).data.analytics.wardBreakdown.every((ward) => ward.id === 'ward-01'), true);
    await page.goto(`${base}/admin/super`);
    await page.waitForURL('**/admin');
    assert.equal(await page.getByRole('heading', { name: 'Super Admin' }).count(), 0);

    await selectRole('Super Admin');
    await page.getByRole('heading', { name: 'Super Admin' }).waitFor();
    await capture('super-admin-desktop');
    assert.equal((await request('get', '/users')).data.users.length, 12);
    await page.getByRole('link', { name: /Wards and teams/ }).click();
    await page.getByRole('button', { name: 'Test routing', exact: true }).click();
    await page.getByText('Enter coordinates', { exact: true }).click();
    await page.getByLabel('Latitude', { exact: true }).fill('18.5099');
    await page.getByLabel('Longitude', { exact: true }).fill('73.8081');
    await page.getByRole('button', { name: 'Check Ward' }).click();
    await page.getByText('1 active officer handles reports for this team.', { exact: true }).waitFor();
    assert.equal((await request('get', '/authorities/locate?lat=18.5099&lng=73.8081&category=pothole')).data.authority._id, 'ward-01');
    await page.getByLabel('Problem type for this test').selectOption('water');
    await page.getByRole('button', { name: 'Check Ward' }).click();
    await page.getByText('A super admin checks this report', { exact: true }).waitFor();
    await page.getByText('The Water and general teams do not cover this spot.', { exact: true }).waitFor();
    await page.getByLabel('Latitude', { exact: true }).fill('18.523');
    await page.getByLabel('Longitude', { exact: true }).fill('73.856');
    await page.getByLabel('Problem type for this test').selectOption('streetlight');
    await page.getByRole('button', { name: 'Check Ward' }).click();
    await page.getByRole('link', { name: 'Assign officers', exact: true }).waitFor();
    await selectRole('Verified Citizen');
    await page.getByRole('heading', { name: 'Local Reports' }).waitFor();
    await capture('citizen-desktop');
    const accountCard = page.locator('.atlas-citizen-rail .atlas-rail-context');
    await accountCard.getByText('Demo Citizen', { exact: true }).waitFor();
    const accountContrast = await accountCard.evaluate((card) => {
      const luminance = (rgb) => rgb.match(/\d+/g).map(Number).slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
      const foreground = luminance(getComputedStyle(card.lastElementChild).color);
      const background = luminance(getComputedStyle(card).backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
    assert(accountContrast >= 4.5, 'The desktop account name should contrast with its card.');
    await page.getByRole('button', { name: 'Notifications', exact: true }).click();
    await page.getByText('Report status updated', { exact: true }).click();
    await page.waitForURL(`**/app/ticket/${reportId}`);
    await page.getByLabel('Repair comparison').waitFor();
    await page.goto(`${base}/app/emergency`);
    await page.getByRole('heading', { name: 'Emergency contacts' }).waitFor();
    await selectRole('Public');
    await page.waitForURL(base + '/', { timeout: 5000 }).catch(() => {
      throw new Error('Switching to Public should open the homepage. Current URL ' + page.url());
    });
    await page.getByRole('link', { name: 'Water Leak', exact: true }).click();
    await page.waitForURL('**/signup?category=water');
    await page.locator('input[type=text]').fill('Demo Resident');
    await page.locator('input[type=email]').fill('tester@fixmycity.example');
    await page.locator('input[type=tel]').fill('9876543210');
    await page.locator('input[type=password]').nth(0).fill('DemoPass#123');
    await page.locator('input[type=password]').nth(1).fill('DemoPass#123');
    await page.getByRole('button', { name: 'Create Citizen Account' }).click();
    await page.waitForURL('**/verify-otp');
    const shownCode = page.locator('span.font-mono').filter({ hasText: /^\d{6}$/ });
    await shownCode.waitFor();
    await page.getByLabel('Six-digit verification code').fill(await shownCode.innerText());
    await page.getByRole('button', { name: 'Verify & Continue' }).click();
    await page.waitForURL('**/app/report?category=water');
    await page.getByRole('button', { name: /Water Leak/, pressed: true }).waitFor();
    assert.equal((await request('get', '/auth/me')).data.user.isEmailVerified, true);

    await page.getByRole('link', { name: 'Profile', exact: true }).click();
    await page.getByRole('link', { name: 'Verify by SMS' }).click();
    await page.getByRole('heading', { name: 'Verify your phone' }).waitFor();
    assert.equal(await shownCode.count(), 0);
    await page.getByRole('button', { name: 'Send Code', exact: true }).click();
    await shownCode.waitFor();
    await page.getByLabel('Six-digit verification code').fill(await shownCode.innerText());
    await page.getByRole('button', { name: 'Verify & Continue' }).click();
    await page.waitForURL('**/app/profile');
    await page.getByText('Phone verified', { exact: true }).waitFor();
    assert.equal((await request('get', '/auth/me')).data.user.isPhoneVerified, true);

    await selectRole('Public');
    await page.getByRole('link', { name: 'Streetlight', exact: true }).click();
    await page.getByRole('link', { name: 'Already have an account? Sign In' }).click();
    await page.waitForURL('**/login');
    await page.getByLabel('Email address', { exact: true }).fill('tester@fixmycity.example');
    await page.getByLabel('Password', { exact: true }).fill('DemoPass#123');
    await page.getByRole('button', { name: 'Sign In to FixMyCity' }).click();
    await page.waitForURL('**/app/report?category=streetlight');
    await page.getByRole('button', { name: /Streetlight/, pressed: true }).waitFor();
    await page.getByRole('button', { name: /Garbage and waste/ }).click();
    await page.getByRole('button', { name: /Garbage and waste/, pressed: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('live homepage and GIS show actual totals or unavailable states, with citizen-only Remember me', { timeout: 120000 }, async () => {
  const server = await createServer({
    mode: 'production',
    define: {
      'import.meta.env.VITE_DEMO_MODE': 'true',
      'import.meta.env.VITE_SUPPORT_EMAIL': '""',
      'import.meta.env.VITE_API_URL': '"/api"',
      'import.meta.env.VITE_SOCKET_URL': '"/"',
    },
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const context = await browser.newContext({ reducedMotion: 'reduce',
      geolocation: { latitude: 19.711, longitude: 72.771, accuracy: 8 },
      permissions: ['geolocation', 'camera', 'microphone'],
    });
    const resident = { id: 'resident', role: 'citizen', name: 'Resident', isEmailVerified: true };
    const staff = { id: 'staff', role: 'admin', name: 'Municipal staff', isEmailVerified: true };
    let analyticsAvailable = true;
    let analyticsRequests = 0;
    let publicStatsAvailable = true;
    const captures = [];
    const submittedEvidence = [];
    let repairEvidenceReady = false;
    const fixtureCity = { _id: 'coverage-city', name: 'Local Body A', type: 'municipality', ancestorIds: [] };
    const fixtureBoundary = {
      id: 'R9042', label: 'Coverage fixture',
      geometry: { type: 'Polygon', coordinates: [[[73, 19], [73.1, 19], [73.1, 19.1], [73, 19.1], [73, 19]]] },
    };
    let coverageRequest;
    const oldReport = {
      _id: 'old-report', description: 'Older pothole near the culvert', address: 'Ward 04',
      category: 'pothole', status: 'submitted', createdAt: '2025-01-01T00:00:00Z',
    };
    let analytics = {
      totalReports: 2, resolutionRate: 100, avgHours: 531.8, timedResolutionCount: 2, totalUpvotes: 11, flaggedCount: 0,
      byStatus: { resolved: 2 }, last7: [{ day: 'Mon', count: 0 }],
    };
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth/login') {
        const user = route.request().postDataJSON().email.startsWith('staff') ? staff : resident;
        return route.fulfill({ json: { user, token: user.id + '-session' } });
      }
      if (url.pathname === '/api/auth/me') {
        const user = route.request().headers().authorization === 'Bearer staff-session' ? staff : resident;
        return route.fulfill({ json: { user } });
      }
      if (url.pathname === '/api/jurisdictions') return route.fulfill({ json: { areas: [fixtureCity] } });
      if (url.pathname === '/api/jurisdictions/staff') return route.fulfill({ json: { staff: [], pages: 1 } });
      if (url.pathname === '/api/jurisdictions/city-boundaries') {
        return route.fulfill({ json: { results: [{ id: fixtureBoundary.id, label: fixtureBoundary.label }] } });
      }
      if (url.pathname === '/api/jurisdictions/city-boundaries/R9042') return route.fulfill({ json: { boundary: fixtureBoundary } });
      if (url.pathname === '/api/jurisdictions/coverage-city/city-coverage') {
        coverageRequest = route.request().postDataJSON();
        return route.fulfill({ json: { area: { ...fixtureCity, coverageRef: fixtureBoundary.id, coverageLabel: fixtureBoundary.label } } });
      }
      if (url.pathname === '/api/reports/analytics') {
        analyticsRequests++;
        return analyticsAvailable
          ? route.fulfill({ json: { analytics } })
          : route.fulfill({ status: 503, json: { message: 'Analytics service unavailable' } });
      }
      if (url.pathname === '/api/reports/repair-evidence') {
        if (url.searchParams.get('category') === 'water') {
          const nextPage = url.searchParams.get('before') === 'water-2';
          return route.fulfill({ json: {
            reports: [{
              _id: nextPage ? 'water-1' : 'water-2',
              description: nextPage ? 'Earlier resolved water report' : 'Latest resolved water report',
              photoUrl: '/src/assets/demo/road-before.webp', resolvedPhotoUrl: '/src/assets/demo/road-after.webp',
              authorityId: { name: 'Ward 01', department: 'Water' },
            }],
            nextCursor: nextPage ? null : 'water-2',
          } });
        }
        const categories = Object.entries({ pothole: 'Roads', streetlight: 'Electrical', water: 'Water', drainage: 'Drainage',
          sanitation: 'Sanitation', tree: 'Parks and Trees', traffic_signal: 'Traffic Signals', stray_animals: 'Animal Services',
          vandalism: 'Public Property', other: 'General' }).map(([id, department]) => ({ id, department,
          logged: repairEvidenceReady && id === 'water' ? 1200 : 0,
          proven: repairEvidenceReady && id === 'water' ? 48 : 0,
        }));
        return route.fulfill({ json: { categories } });
      }
      if (url.pathname === '/api/public/stats') {
        return publicStatsAvailable
          ? route.fulfill({ json: { reportCount: 27, resolvedCount: 5, wardCount: 3 } })
          : route.fulfill({ status: 503, json: { message: 'Totals unavailable' } });
      }
      if (url.pathname === '/api/public/wards') {
        return route.fulfill({ status: 404, json: { success: false, message: 'Route not found' } });
      }
      if (url.pathname === '/api/reports/feed') {
        return route.fulfill({ json: { reports: url.searchParams.get('q') === 'pothole' ? [oldReport] : [] } });
      }
      if (url.pathname === '/api/reports') {
        if (route.request().method() === 'POST') {
          submittedEvidence.push(route.request().postDataBuffer().toString());
          return route.fulfill({ status: 201, json: { report: { _id: 'capture-report' } } });
        }
        return route.fulfill({ json: { reports: [], totalCount: 0, totalPages: 1 } });
      }
      if (url.pathname === '/api/reports/capture') {
        captures.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: {
          captureId: 'test-capture-' + captures.length, expiresAt: new Date(Date.now() + 60000).toISOString(),
        } });
      }
      if (url.pathname === '/api/reports/capture-report') {
        return route.fulfill({ json: { report: { ...oldReport, _id: 'capture-report', reporterId: { name: 'Citizen' }, isOwnReport: true } } });
      }
      if (url.pathname === '/api/users/me/stats') {
        return route.fulfill({ json: {
          points: 10, stats: { reportCount: 1, resolvedCount: 0, totalUpvotes: 0, votesGiven: 2, photosAdded: 1 },
          badges: ['first_reporter'], allBadges: [{ id: 'first_reporter', label: 'First Reporter' }],
        } });
      }
      if (url.pathname === '/api/users/leaderboard') {
        return route.fulfill({ status: 503, json: { success: false } });
      }
      return route.fulfill({ json: { reports: [], authorities: [], notifications: [] } });
    });

    const page = await context.newPage();
    await page.goto(base);
    const publicTotals = page.getByRole('region', { name: 'FixMyCity report totals' });
    await publicTotals.getByText('27', { exact: true }).waitFor();
    await publicTotals.getByText('5', { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'See an example repair' }).count(), 0);
    assert.equal(await page.getByLabel('Demo role switcher').count(), 0);
    publicStatsAvailable = false;
    await page.reload();
    await publicTotals.getByText('Report totals are temporarily unavailable.').waitFor();
    assert.equal(await publicTotals.locator('dd').count(), 0);
    await page.goto(base + '/signup');
    const addResidence = page.getByRole('checkbox', { name: 'Add my permanent address (optional)' });
    const createAccount = page.getByRole('button', { name: 'Create Citizen Account' });
    await addResidence.check();
    await page.getByText(/Address saving is temporarily unavailable/).waitFor();
    assert.equal(await createAccount.isEnabled(), false);
    await addResidence.uncheck();
    assert.equal(await createAccount.isEnabled(), true);
    await page.goto(base + '/support');
    await page.getByRole('heading', { name: 'Support & FAQ' }).waitFor();
    assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
    await page.getByText('FixMyCity currently has no public support email.', { exact: false }).waitFor();
    await page.getByRole('searchbox', { name: 'Search help articles' }).fill('delete profile');
    await page.getByText('1 matching question', { exact: true }).waitFor();
    const remember = page.getByRole('checkbox', { name: /Remember me/ });
    const signIn = async (account) => {
      await page.getByLabel('Email address', { exact: true }).fill(account + '@fixmycity.example');
      await page.getByLabel('Password', { exact: true }).fill('TestPassword#123');
      await page.getByRole('button', { name: 'Sign In to FixMyCity' }).click();
    };
    await page.goto(base + '/login');
    assert.equal(await remember.isChecked(), false);
    await signIn('resident');
    await page.waitForURL('**/app/feed');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('token')), 'resident-session');
    assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    await page.setViewportSize({ width: 390, height: 844 });
    const issueSearch = page.getByRole('searchbox', { name: 'Search by issue type' });
    await issueSearch.fill('pothole');
    await issueSearch.press('Enter');
    await page.getByRole('link', { name: 'Pothole', exact: true }).waitFor();
    assert.equal(await page.getByText(oldReport.description, { exact: true }).count(), 0);
    await page.getByLabel('Type of problem', { exact: true }).selectOption('pothole');
    const combinedFilters = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/reports/feed' && url.searchParams.get('category') === 'pothole' && url.searchParams.get('status') === 'submitted';
    });
    await page.getByRole('group', { name: 'Filter by status', exact: true }).getByRole('button', { name: 'Submitted', exact: true }).click();
    assert.equal((await combinedFilters).ok(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await page.goto(base + '/app/report?lat=1&lng=1');
    await page.getByText('The GPS pin appears after you capture your evidence.').waitFor();
    assert.equal(await page.locator('input[type=file]').count(), 0);
    assert.equal(await page.getByRole('searchbox', { name: 'Search for a report location' }).count(), 0);
    await page.getByRole('button', { name: 'Open camera' }).click();
    await page.getByRole('button', { name: 'Take photo', exact: true }).click();
    await page.getByText('19.71100, 72.77100', { exact: true }).waitFor();
    await page.locator('textarea').fill('Road surface damaged');
    await page.getByRole('button', { name: 'Send Report', exact: true }).click();
    await page.waitForURL('**/app/ticket/capture-report');
    assert.equal(captures[0].modality, 'photo');
    assert.equal(captures[0].lat, 19.711);
    assert.match(submittedEvidence[0], /name="photo";/);
    assert.match(submittedEvidence[0], /test-capture-1/);
    assert.doesNotMatch(submittedEvidence[0], /name="lat"|name="lng"/);

    await page.goto(base + '/app/report');
    await page.getByRole('button', { name: 'Record voice instead' }).click();
    await page.getByText('Recording · up to 45 seconds', { exact: true }).waitFor();
    await page.locator('textarea').fill('A voice report for the same issue');
    await page.getByRole('button', { name: 'Stop recording' }).click();
    await page.locator('audio[aria-label="Your voice recording"]').waitFor();
    await page.locator('textarea').clear();
    await page.getByRole('button', { name: 'Send Report', exact: true }).click();
    await page.waitForURL('**/app/ticket/capture-report');
    assert.equal(captures[1].modality, 'voice');
    assert.match(submittedEvidence[1], /name="voice";/);
    assert.match(submittedEvidence[1], /test-capture-2/);
    await page.goto(base + '/app/report');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('mr');
    await page.getByRole('heading', { name: 'समस्या नोंदवा', exact: true }).waitFor();
    await page.goto(base + '/app/rewards');
    await page.getByText('१० गुण', { exact: true }).waitFor();
    await page.getByText('तुम्ही दिलेली मते', { exact: true }).waitFor();
    await page.getByRole('status').getByText('क्रमवारी उघडता आली नाही.').waitFor();
    await page.getByRole('combobox', { name: 'भाषा' }).selectOption('hi');
    await page.getByText('पहली शिकायत', { exact: true }).waitFor();
    await page.getByText('आपके दिए वोट', { exact: true }).waitFor();
    await page.getByRole('combobox', { name: 'भाषा' }).selectOption('en');
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(base + '/login');
    await remember.check();
    await signIn('resident');
    await page.waitForURL('**/app/feed');
    const anotherTab = await context.newPage();
    await anotherTab.goto(base + '/app/feed');
    await anotherTab.getByRole('heading', { name: 'Local Reports' }).waitFor();
    assert.equal(await anotherTab.evaluate(() => localStorage.getItem('token')), 'resident-session');
    assert.equal(await anotherTab.evaluate(() => sessionStorage.getItem('token')), null);
    await anotherTab.getByRole('button', { name: 'Sign Out' }).click();
    await anotherTab.waitForURL('**/login');
    assert.equal(await anotherTab.evaluate(() => localStorage.getItem('token')), null);

    await page.goto(base + '/admin/analytics');
    await page.waitForURL('**/login/staff');
    await page.getByRole('heading', { name: 'Staff sign-in' }).waitFor();
    assert.equal(await remember.count(), 0);

    await page.goto(base + '/login');
    await remember.check();
    await signIn('staff');
    await page.waitForURL('**/admin');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('token')), 'staff-session');
    assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    await page.goto(base + '/admin/analytics');
    await page.getByRole('heading', { name: 'Reports by ward' }).waitFor();
    await page.getByText('Last updated at').waitFor();
    await page.getByText('22 d 3 h 48 min', { exact: true }).waitFor();
    await page.getByText('Based on 2 reports.').waitFor();
    await page.getByText('No reports were submitted in the last 7 days.').waitFor();
    analyticsAvailable = false;
    await page.getByRole('button', { name: 'Refresh analytics' }).click();
    await page.getByRole('alert').filter({ hasText: 'Showing the last stats' }).waitFor();
    assert.equal(await page.getByText('Total reports', { exact: true }).isVisible(), true);
    analyticsAvailable = true;
    analytics = { ...analytics, totalReports: 0, avgHours: null, timedResolutionCount: 0, resolutionRate: null, byStatus: {} };
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('button', { name: 'Refresh analytics' }).waitFor();
    await page.getByText('No reports with both dates recorded.').waitFor();
    assert.equal(await page.getByText('22 d 3 h 48 min', { exact: true }).count(), 0);
    assert.equal(await page.getByText('0%', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('alert').count(), 0);
    analyticsAvailable = false;
    await page.goto(base + '/admin');
    await page.getByText('Ticket totals unavailable').waitFor();
    await page.getByRole('button', { name: '— All Tickets' }).waitFor();
    const summaryRequestsBeforeSearch = analyticsRequests;
    await page.setViewportSize({ width: 390, height: 844 });
    const queueSearch = page.getByRole('searchbox', { name: 'Search tickets' });
    await queueSearch.fill('#00000001');
    const searchedQueue = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return url.pathname === '/api/reports' && url.searchParams.get('q') === '#00000001';
    });
    await queueSearch.press('Enter');
    await searchedQueue;
    await page.getByText('0 matching tickets', { exact: true }).waitFor();
    assert.equal(analyticsRequests, summaryRequestsBeforeSearch);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    await page.goto(`${base}/admin/repair-evidence`);
    await page.getByRole('heading', { name: 'Repair evidence' }).waitFor();
    const proofList = page.getByRole('list', { name: 'Reports by issue type' });
    await proofList.waitFor();
    assert.equal(await proofList.getByRole('heading').count(), 10);
    assert.equal(await proofList.getByRole('button', { name: /View before and after/ }).count(), 0);
    await proofList.getByText('0 logged', { exact: true }).first().waitFor();
    repairEvidenceReady = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await proofList.getByText('1,200 logged', { exact: true }).waitFor();
    await proofList.getByText('48 with both photos', { exact: true }).waitFor();
    await page.getByRole('checkbox', { name: 'Only show issue types with photos' }).check();
    assert.equal(await proofList.getByRole('heading').count(), 1);
    const viewProof = proofList.getByRole('button', { name: /View before and after · Water Leak/i });
    await viewProof.click();
    await page.getByRole('heading', { name: 'Latest resolved water report' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Open report' }).getAttribute('href'), '/admin?ticket=water-2');
    await page.getByRole('img', { name: 'Before repair', exact: true }).waitFor();
    await page.getByRole('img', { name: 'After repair', exact: true }).waitFor();
    const fullPhoto = page.getByRole('button', { name: 'View full photo (After repair)' });
    await fullPhoto.click();
    const photoDialog = page.getByRole('dialog', { name: 'After repair' });
    await photoDialog.getByRole('img', { name: 'After repair' }).waitFor();
    await page.keyboard.press('Escape');
    await photoDialog.waitFor({ state: 'hidden' });
    const photoPages = page.getByRole('navigation', { name: 'Photo gallery pages' });
    await photoPages.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByRole('heading', { name: 'Earlier resolved water report' }).waitFor();
    assert.equal(await photoPages.getByRole('button', { name: 'Next page', exact: true }).isDisabled(), true);
    await photoPages.getByRole('button', { name: 'Previous page', exact: true }).click();
    await page.getByRole('heading', { name: 'Latest resolved water report' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.FIXMYCITY_SCREENSHOTS) {
      await mkdir(process.env.FIXMYCITY_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: resolve(process.env.FIXMYCITY_SCREENSHOTS, 'repair-evidence-mobile.png'), animations: 'disabled' });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: resolve(process.env.FIXMYCITY_SCREENSHOTS, 'repair-evidence-desktop.png'), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/admin/areas`);
    await page.getByRole('button', { name: 'Local Body A', exact: true }).click();
    await page.getByRole('button', { name: 'Set city coverage' }).click();
    const coverage = page.getByRole('dialog', { name: 'Set city coverage' });
    await coverage.getByRole('searchbox', { name: 'Find a city or town' }).press('Enter');
    await coverage.getByRole('button', { name: 'Coverage fixture', exact: true }).click();
    await coverage.locator('.leaflet-overlay-pane path').waitFor({ state: 'attached' });
    await coverage.getByRole('button', { name: 'Use this boundary' }).click();
    await page.getByText('City coverage active', { exact: true }).waitFor();
    assert.deepEqual(coverageRequest, { reference: 'R9042' });
    await page.getByRole('button', { name: 'Set city coverage' }).click();
    await coverage.getByLabel('Or upload an approved city boundary (GeoJSON)').setInputFiles({
      name: 'city.geojson',
      mimeType: 'application/geo+json',
      buffer: Buffer.from(JSON.stringify({ type: 'Feature', geometry: fixtureBoundary.geometry })),
    });
    await coverage.locator('.leaflet-overlay-pane path').waitFor({ state: 'attached' });
    await coverage.getByRole('button', { name: 'Use this boundary' }).click();
    await coverage.waitFor({ state: 'hidden' });
    assert.deepEqual(coverageRequest, { geometry: fixtureBoundary.geometry });
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('a national admin can choose a city location and assign a report to its queue from a phone-sized screen', { timeout: 45000 }, async () => {
  const server = await createServer({ mode: 'production', define: { 'import.meta.env.VITE_API_URL': '"/api"', 'import.meta.env.VITE_SOCKET_URL': '"/"' }, server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(10000);
    const user = { id: 'national', name: 'National administrator', role: 'admin' };
    const city = { _id: 'location-city', name: 'Local Body A', type: 'municipality', ancestorIds: [] };
    const location = { id: 'N9100', label: 'Local Body A, District A, State A, India' };
    const catalogBoundary = { id: '1001', label: 'Local Body A, District A, State A', release: 'catalog-fixture', source: 'Boundary catalog fixture',
      geometry: { type: 'Polygon', coordinates: [[[73, 19], [73.1, 19], [73.1, 19.1], [73, 19]]] } };
    const report = { _id: 'needs-review', description: 'Damage to public property', category: 'vandalism', status: 'submitted', createdAt: '2025-01-01T00:00:00Z' };
    let staffAccount = { _id: 'selected-staff', name: 'Area staff', email: 'staff@example.invalid', jurisdictionId: city };
    let locationRequest;
    let cityAssignmentRequest;
    let boundaryRequest;
    const matchingRequests = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user } });
      if (url.pathname === '/api/jurisdictions') return route.fulfill({ json: { areas: [city] } });
      if (url.pathname === '/api/jurisdictions/staff') return route.fulfill({ json: { staff: [staffAccount], pages: 1 } });
      if (url.pathname === '/api/jurisdictions/staff/selected-staff/official') {
        staffAccount = { ...staffAccount, isAreaOfficial: route.request().postDataJSON().enabled };
        return route.fulfill({ json: { user: staffAccount } });
      }
      if (url.pathname === '/api/jurisdictions/city-locations') return route.fulfill({ json: { results: [location] } });
      if (url.pathname === `/api/jurisdictions/${city._id}/city-location`) {
        locationRequest = route.request().postDataJSON();
        return route.fulfill({ json: { area: { ...city, locationRef: location.id, locationLabel: location.label } } });
      }
      if (url.pathname === `/api/jurisdictions/${city._id}/catalog-boundaries`) return route.fulfill({ json: { results: [catalogBoundary] } });
      if (url.pathname === `/api/jurisdictions/${city._id}/catalog-boundaries/${catalogBoundary.id}`) {
        if (route.request().method() === 'GET') return route.fulfill({ json: { boundary: catalogBoundary } });
        boundaryRequest = route.request().postDataJSON();
        return route.fulfill({ json: { area: { ...city, coverageRef: 'file:test-coverage', coverageLabel: catalogBoundary.label } } });
      }
      if (url.pathname === `/api/jurisdictions/${city._id}/reconcile-reports`) {
        matchingRequests.push(route.request().postDataJSON());
        return route.fulfill({ json: matchingRequests.length === 1 ? { matched: 2, next: 'next-batch' }
          : { matched: matchingRequests.length === 2 ? 1 : 0, next: null } });
      }
      if (url.pathname === `/api/reports/${report._id}`) return route.fulfill({ json: {
        report, canViewReporterContact: true,
      } });
      if (url.pathname === `/api/reports/${report._id}/reporter-contact`) return route.fulfill({ json: {
        reporter: { name: 'Test resident', email: 'resident@example.invalid', phone: '1234567890' },
      } });
      if (url.pathname === `/api/reports/${report._id}/manage`) {
        cityAssignmentRequest = route.request().postDataJSON();
        return route.fulfill({ json: { report: { ...report, municipalityId: city } } });
      }
      return route.fulfill({ json: { authorities: [], reports: [], notifications: [] } });
    });
    await page.addInitScript((account) => {
      sessionStorage.setItem('token', 'national-session');
      sessionStorage.setItem('user', JSON.stringify(account));
    }, user);
    await page.goto(`${base}/admin/areas`);
    await page.getByRole('button', { name: 'Designate as official' }).click();
    await page.getByRole('dialog', { name: 'Designate as official' }).getByRole('button', { name: 'Designate as official' }).click();
    await page.getByRole('button', { name: 'Revoke official appointment' }).click();
    await page.getByRole('dialog', { name: 'Revoke official appointment' }).getByRole('button', { name: 'Revoke official appointment' }).click();
    await page.getByRole('button', { name: 'Designate as official' }).waitFor();
    await page.getByRole('button', { name: city.name, exact: true }).click();
    await page.getByRole('button', { name: 'Set city location' }).click();
    const cityLocation = page.getByRole('dialog', { name: 'Set city location' });
    const saveLocation = cityLocation.getByRole('button', { name: 'Save city location' });
    assert.equal(await saveLocation.isEnabled(), false);
    await cityLocation.getByRole('searchbox', { name: 'Find a city or town' }).press('Enter');
    await cityLocation.getByRole('button', { name: location.label }).click();
    assert.equal(await cityLocation.locator('.leaflet-container').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await saveLocation.click();
    await cityLocation.waitFor({ state: 'hidden' });
    await page.getByText(location.label, { exact: true }).waitFor();
    assert.deepEqual(locationRequest, { reference: location.id });
    await page.getByRole('button', { name: 'Find city boundary' }).click();
    const catalog = page.getByRole('dialog', { name: 'Find city boundary' });
    await catalog.getByRole('searchbox').press('Enter');
    await catalog.getByRole('button', { name: catalogBoundary.label, exact: true }).click();
    await catalog.locator('.leaflet-overlay-pane path').waitFor({ state: 'attached' });
    const useBoundary = catalog.getByRole('button', { name: 'Use this boundary' });
    assert.equal(await useBoundary.isEnabled(), false);
    await catalog.getByRole('checkbox').check();
    await useBoundary.click();
    await catalog.waitFor({ state: 'hidden' });
    assert.deepEqual(boundaryRequest, { release: catalogBoundary.release, reviewed: true, currentCoverageRef: null });
    await page.getByText('Reports added to the city queue: 3', { exact: true }).waitFor();
    assert.deepEqual(matchingRequests.map(({ after }) => after), [null, 'next-batch']);
    await page.getByRole('button', { name: 'Match earlier reports' }).click();
    await page.getByText('No unassigned reports matched this city.', { exact: true }).waitFor();
    await page.goto(`${base}/admin?ticket=${report._id}`);
    const reporter = page.getByRole('region', { name: 'Reporter contact details' });
    await reporter.waitFor();
    assert.equal(await reporter.getByText('resident@example.invalid', { exact: true }).count(), 0);
    await reporter.getByLabel('Reason for viewing contact details').selectOption('clarify_report');
    await reporter.getByRole('button', { name: 'View contact details' }).click();
    await reporter.getByText('resident@example.invalid', { exact: true }).waitFor();
    await reporter.getByText('1234567890', { exact: true }).waitFor();
    const savedAssignment = page.waitForResponse((response) => response.url().endsWith(`/reports/${report._id}/manage`) && response.ok());
    await page.getByLabel('Send to city queue').selectOption(city._id);
    await savedAssignment;
    assert.deepEqual(cityAssignmentRequest, { municipalityId: city._id });
  } finally {
    await browser?.close();
    await server.close();
  }
});
