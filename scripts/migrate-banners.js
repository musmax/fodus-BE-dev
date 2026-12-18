/**
 * Creates the banners table if it does not already exist.
 * Dates are stored as UTC DATETIME values.
 *
 * Run from backend/fodus-BE-dev:
 *   node scripts/migrate-banners.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { sequelize } = require('../src/config/database');
const { Banner } = require('../src/models/banner.model');

const run = async () => {
  await sequelize.authenticate();
  await Banner.sync();
  console.log('Banners table is ready');
  await sequelize.close();
};

run().catch(async (error) => {
  console.error('Failed to create banners table:', error.message);
  try {
    await sequelize.close();
  } catch (closeError) {
    // ignore close errors after a failed migration
  }
  process.exit(1);
});
