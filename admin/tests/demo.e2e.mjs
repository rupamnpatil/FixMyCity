import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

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
    const preview = page.getByRole('region', { name: 'Pothole near a bus stop' });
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
    await page.getByLabel('Site language').selectOption('mr');
    await page.getByRole('heading', { name: /स्थानिक समस्या/ }).waitFor();
    await page.getByRole('heading', { name: 'बस थांब्याजवळ खड्डा' }).waitFor();
    await page.getByRole('heading', { name: 'तक्रार कशी नोंदवावी' }).waitFor();
    await page.setViewportSize({ width: 320, height: 780 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const afterLabel = page.getByText('नंतर', { exact: true });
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
    const pothole = page.getByText('Pothole on Paud Road near the bus stop', { exact: true });
    const blockedDrain = page.getByText('Blocked drain near the school entrance', { exact: true });
    await pothole.waitFor();
    await blockedDrain.waitFor();
    const category = page.getByLabel('Issue Category', { exact: true });
    await category.selectOption('pothole');
    await blockedDrain.waitFor({ state: 'hidden' });
    assert.equal(await pothole.isVisible(), true);
    const statusFilters = page.getByRole('group', { name: 'Filter by status', exact: true });
    await statusFilters.getByRole('button', { name: 'Submitted', exact: true }).click();
    await blockedDrain.waitFor();
    assert.equal(await category.inputValue(), '');
    await statusFilters.getByRole('button', { name: 'All', exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await capture('citizen-mobile');
    assert.equal((await request('get', '/users')).status, 403);
    assert.equal((await request('post', '/reports/pune-1001/upvote')).status, 400);
    await page.goto(`${base}/app/report?lat=18.5038&lng=73.8206`);
    await page.getByText('Location selected', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Upvote existing ticket' }).waitFor();
    await page.getByRole('button', { name: 'Submit as corroboration' }).waitFor();
    await page.getByLabel('Search for a report location').fill('Karve');
    await page.getByRole('button', { name: 'Karve Road, Kothrud', exact: true }).click();
    const reportAddress = page.getByLabel('Address or nearby landmark');
    assert.equal(await reportAddress.inputValue(), 'Karve Road, Kothrud');
    await page.goto(`${base}/app/report?lat=18.5121`);
    await page.getByText('No location selected', { exact: true }).waitFor();
    await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../public/demo/road-before.webp', import.meta.url)));
    await page.getByText(/Image ready/).waitFor();
    await page.locator('textarea').fill('Demo pothole beside the community park gate');
    const submitReport = page.getByRole('button', { name: /Submit Grievance Report/ });
    await submitReport.click();
    await page.getByText('Choose a location for the issue before submitting.', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Search for a report location').evaluate((input) => input === document.activeElement), true);
    await page.context().grantPermissions(['geolocation'], { origin: base });
    await page.context().setGeolocation({ latitude: 18.5121, longitude: 73.8081 });
    await page.getByRole('button', { name: 'Use Current GPS' }).click();
    await page.getByText('18.51210, 73.80810', { exact: true }).waitFor();
    await reportAddress.fill('Community park, east gate');
    await submitReport.click();
    await page.waitForURL('**/app/ticket/*');
    const reportId = new URL(page.url()).pathname.split('/').at(-1);
    const submittedReport = (await request('get', `/reports/${reportId}`)).data.report;
    assert.equal(submittedReport.authorityId._id, 'kothrud');
    assert.deepEqual(submittedReport.location.coordinates, [73.8081, 18.5121]);
    assert.equal(submittedReport.address, 'Community park, east gate');

    await selectRole('Ward Officer');
    await page.waitForURL('**/admin');
    await page.getByText('Demo pothole beside the community park gate', { exact: false }).first().waitFor();
    const mobileMenu = page.getByRole('button', { name: 'Toggle navigation' });
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true');
    await page.getByRole('link', { name: 'GIS analytics' }).waitFor();
    await mobileMenu.click();
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Data Grid', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Data Grid', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal((await request('get', '/reports/pune-1003')).status, 403);
    assert.equal((await request('patch', `/reports/${reportId}/status`, { status: 'resolved', note: 'Fixed the pothole.' })).status, 400);
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await mobileMenu.isVisible(), false);
    await page.getByRole('button', { name: 'Queue & Map', exact: true }).click();
    await capture('operations-desktop');
    await page.goto(`${base}/admin?ticket=${reportId}`);
    const dossier = page.getByRole('dialog', { name: 'Report dossier' });
    await dossier.getByLabel('Officer remarks').fill('Fixed the pothole and inspected the surface.');
    await dossier.getByLabel('Attach repair proof photo').setInputFiles(fileURLToPath(new URL('../public/demo/road-after.webp', import.meta.url)));
    await dossier.getByRole('button', { name: 'Mark Resolved', exact: true }).click();
    await dossier.getByAltText('After proof').waitFor();
    assert.equal((await request('get', `/reports/${reportId}`)).data.report.status, 'resolved');
    await dossier.getByTitle('Close Inspector (Esc)').click();
    await dossier.waitFor({ state: 'hidden' });
    await page.locator('summary[aria-label="Demo role switcher"]').click();
    await page.getByRole('button', { name: 'Simulate incoming report' }).click();
    await page.getByRole('status').filter({ hasText: 'Sample report sent to the ward queue.' }).waitFor();
    await page.locator('summary[aria-label="Demo role switcher"]').click();
    await page.getByText(/New sample report: damaged asphalt beside a pedestrian route/).first().waitFor();
    await page.goto(`${base}/admin/analytics`);
    await page.getByRole('heading', { name: 'GIS analytics', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Ward performance' }).waitFor();
    assert.equal((await request('get', '/reports/analytics')).data.analytics.wardBreakdown.every((ward) => ward.id === 'kothrud'), true);
    await page.goto(`${base}/admin/super`);
    await page.waitForURL('**/admin');
    assert.equal(await page.getByRole('heading', { name: 'Super-admin workspace' }).count(), 0);

    await selectRole('Super Admin');
    await page.getByRole('heading', { name: 'Super-admin workspace' }).waitFor();
    await capture('super-admin-desktop');
    assert.equal((await request('get', '/users')).data.users.length, 12);
    await page.getByRole('link', { name: /Wards and authorities/ }).click();
    await page.getByLabel('Test latitude', { exact: true }).fill('18.5099');
    await page.getByLabel('Test longitude', { exact: true }).fill('73.8081');
    await page.getByRole('button', { name: 'Check Ward' }).click();
    assert.equal((await request('get', '/authorities/locate?lat=18.5099&lng=73.8081&category=pothole')).data.authority._id, 'kothrud');
    await selectRole('Verified Citizen');
    await page.getByRole('heading', { name: 'Neighborhood Civic Feed' }).waitFor();
    await capture('citizen-desktop');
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
    await page.locator('input[type=email]').fill('tester@fixmycity.example');
    await page.locator('input[type=password]').fill('DemoPass#123');
    await page.getByRole('button', { name: 'Sign In to FixMyCity' }).click();
    await page.waitForURL('**/app/report?category=streetlight');
    await page.getByRole('button', { name: /Streetlight/, pressed: true }).waitFor();
    await page.getByRole('button', { name: /Sanitation/ }).click();
    await page.getByRole('button', { name: /Sanitation/, pressed: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('remembers only opted-in citizens and lets staff retry a failed GIS refresh', { timeout: 60000 }, async () => {
  const server = await createServer({
    mode: 'test',
    define: {
      'import.meta.env.VITE_DEMO_MODE': 'false',
      'import.meta.env.VITE_API_URL': '"/api"',
      'import.meta.env.VITE_SOCKET_URL': '"/"',
    },
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const base = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const resident = { id: 'resident', role: 'citizen', name: 'Resident', isEmailVerified: true };
    const staff = { id: 'staff', role: 'admin', name: 'Municipal staff', isEmailVerified: true };
    let analyticsAvailable = true;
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
      if (url.pathname === '/api/reports/analytics') {
        return analyticsAvailable
          ? route.fulfill({ json: { analytics: { totalReports: 12, resolutionRate: 50, avgHours: '2.0', totalUpvotes: 3, flaggedCount: 0 } } })
          : route.fulfill({ status: 503, json: { message: 'Analytics service unavailable' } });
      }
      return route.fulfill({ json: { reports: [], authorities: [], notifications: [] } });
    });

    const page = await context.newPage();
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

    await page.goto(base + '/login');
    await remember.check();
    await signIn('resident');
    await page.waitForURL('**/app/feed');
    const anotherTab = await context.newPage();
    await anotherTab.goto(base + '/app/feed');
    await anotherTab.getByRole('heading', { name: 'Neighborhood Civic Feed' }).waitFor();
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
    await page.getByRole('heading', { name: 'Ward performance' }).waitFor();
    await page.getByText('Last updated at').waitFor();
    analyticsAvailable = false;
    await page.getByRole('button', { name: 'Refresh analytics' }).click();
    await page.getByRole('alert').filter({ hasText: 'Showing the last stats' }).waitFor();
    assert.equal(await page.getByText('Total reports', { exact: true }).isVisible(), true);
    analyticsAvailable = true;
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('button', { name: 'Refresh analytics' }).waitFor();
    assert.equal(await page.getByRole('alert').count(), 0);
  } finally {
    await browser?.close();
    await server.close();
  }
});
