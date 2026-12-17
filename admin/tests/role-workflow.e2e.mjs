import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { createServer as createViteServer } from 'vite';

const backend = createRequire(new URL('../../backend/package.json', import.meta.url));

test('citizen, operational staff and officials open the same ticket through the website', { timeout: 90000 }, async () => {
  const port = Number(process.env.FIXMYCITY_PILOT_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'Choose a local test MongoDB port.');
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const mongoose = backend('mongoose');
  const dbName = 'fixmycity_roles_' + randomBytes(10).toString('hex');
  await mongoose.connect(`mongodb://127.0.0.1:${port}/${dbName}`, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  let web, io, browser;
  try {
    const app = backend('./src/app');
    const server = createHttpServer(app);
    io = new (backend('socket.io').Server)(server);
    backend('./src/sockets/socketHandler')(io);
    app.set('io', io);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const api = 'http://127.0.0.1:' + server.address().port;
    web = await createViteServer({ mode: 'production', define: {
      'import.meta.env.VITE_API_URL': JSON.stringify('/api'), 'import.meta.env.VITE_SOCKET_URL': JSON.stringify('/'),
    }, server: { host: '127.0.0.1', port: 0, proxy: { '/api': api, '/socket.io': { target: api, ws: true } } } });
    await web.listen();
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    const User = backend('./src/models/User');
    const Jurisdiction = backend('./src/models/Jurisdiction');
    const Report = backend('./src/models/Report');
    const AccessLog = backend('./src/models/ReporterAccessLog');
    const password = randomBytes(20).toString('hex');
    const account = (name, fields) => User.create({ name, email: name.toLowerCase() + '@example.invalid', password, isEmailVerified: true, ...fields });
    const national = await account('National', { role: 'admin' });
    const city = await Jurisdiction.create({ name: 'Municipal council', nameKey: 'municipal council', type: 'municipality', createdBy: national._id });
    const areaRole = { role: 'regional_admin', jurisdictionId: city._id };
    const official = await account('Official', { ...areaRole, isAreaOfficial: true });
    const staff = await account('Officer', areaRole);
    const resident = await account('Resident', { role: 'citizen' });
    const neighbor = await account('Neighbor', { role: 'citizen' });
    const report = await Report.create({ reporterId: resident._id, municipalityId: city._id, category: 'water',
      description: 'Burst pipe at the entrance', location: { type: 'Point', coordinates: [78, 21] } });
    browser = await chromium.launch({ channel: process.env.FIXMYCITY_TEST_BROWSER || 'chrome', headless: true });
    for (const user of [staff, official, national, resident, neighbor]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const citizen = user.role === 'citizen';
        await page.goto(origin + (citizen ? '/login' : '/login/staff'));
        await page.locator('#login-email').fill(user.email);
        await page.locator('#login-password').fill(password);
        await page.locator('form button[type=submit]').click();
        await page.waitForURL(citizen ? '**/app/feed' : '**/admin');
        const [response] = await Promise.all([
          page.waitForResponse(r => r.url() === origin + '/api/reports/' + report.id && r.request().method() === 'GET'),
          page.goto(origin + (citizen ? '/app/ticket/' : '/admin?ticket=') + report.id, { waitUntil: 'domcontentloaded' }),
        ]);
        assert.equal(response.status(), 200);
        const dto = await response.json();
        assert.equal(dto.reporter, undefined);
        assert.ok(!JSON.stringify(dto).includes(resident.email));
        const otherCitizen = user.id === neighbor.id;
        assert.equal(dto.report.description, otherCitizen ? undefined : report.description);
        if (!otherCitizen) await page.getByText(report.description, { exact: true }).first().waitFor();
        const contact = page.getByRole('region', { name: 'Reporter contact details' });
        if (user.id === official.id || user.id === national.id) {
          await contact.locator('select').selectOption('clarify_report');
          await contact.getByRole('button', { name: 'View contact details' }).click();
          await contact.getByText(resident.email, { exact: true }).waitFor();
          if (user.id === official.id) {
            await page.goto(origin + '/admin/areas');
            const officer = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Officer', exact: true }) });
            await officer.getByRole('button', { name: 'Complaint access' }).click();
            const dialog = page.getByRole('dialog', { name: 'Complaint access' });
            await dialog.getByLabel('Complaint access').selectOption('selected');
            await dialog.getByRole('checkbox', { name: 'Water Leak' }).check();
            await dialog.getByRole('button', { name: 'Save', exact: true }).click();
            await officer.getByText('Water Leak', { exact: true }).waitFor();
            assert.deepEqual((await User.findById(staff._id).lean()).reportCategories, ['water']);
          }
        } else {
          assert.equal(dto.canViewReporterContact, undefined);
          assert.equal(await contact.count(), 0);
        }
      } finally { await context.close(); }
    }
    assert.equal(await AccessLog.countDocuments({ reportId: report._id }), 2);
  } finally {
    await browser?.close();
    await web?.close();
    if (io) await new Promise(done => io.close(done));
    try {
      assert.equal(mongoose.connection.host, '127.0.0.1');
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  }
});
