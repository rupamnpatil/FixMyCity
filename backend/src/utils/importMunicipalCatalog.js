const { readFile, stat } = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');
const { prepareMunicipalCatalog, publishMunicipalCatalog } = require('../services/municipalCatalog');

async function run() {
  const [filename, option] = process.argv.slice(2);
  if (!filename || ![undefined, '--apply'].includes(option)) {
    throw new Error('Usage: npm run catalog:municipal -- "path-to-sbm-ulbs.geojson" [--apply]');
  }
  const { size } = await stat(filename);
  if (size > 100_000_000) throw new Error('Choose the SBM urban local body GeoJSON file (up to 100 MB).');
  const prepared = prepareMunicipalCatalog(await readFile(filename));
  console.log(`Catalog contains ${prepared.records.length} selectable boundaries and ${prepared.skipped} records to review.`);
  if (!option) return console.log('Checked the file. Run with --apply to publish to your configured database.');

  require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
  const database = await require('../config/db')();
  console.log(`Publishing the reference catalog in database ${database.connection.name}.`);
  await publishMunicipalCatalog(prepared);
  console.log('The catalog is available in Areas and staff. Select and confirm a boundary to activate city routing.');
}

run().catch((error) => {
  console.error(error.name === 'Error' ? error.message : `Municipal catalog import failed (${error.name}).`);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
