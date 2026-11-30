/**
 * Ensure the client's final category list exists.
 * Prefer scripts/seed-final-categories.js when remapping products too.
 *
 * Usage (from fodus-BE-dev):
 *   node scripts/seed-categories.js
 */
process.env.NODE_ENV = 'development';

const { sequelize } = require('../src/config/database');
const { Category } = require('../src/models/category.model');

const FINAL_CATEGORIES = [
  'Bakery & Pastries',
  'Pap (Ogi)',
  'Naija Snacks',
  'Food blends',
  'Drinks',
  'Naija delicacies',
];

async function main() {
  await sequelize.authenticate();
  await Category.sync();

  const existing = await Category.findAll();
  const existingNames = new Set(existing.map((category) => category.name));
  const missing = FINAL_CATEGORIES.filter((name) => !existingNames.has(name));

  if (missing.length > 0) {
    await Category.bulkCreate(missing.map((name) => ({ name })));
    console.log(`Added ${missing.length} categories.`);
  } else {
    console.log('Final categories already present.');
  }

  const rows = await Category.findAll({ order: [['name', 'ASC']] });
  rows.forEach((row) => {
    console.log(`${row.id}: ${row.name}`);
  });

  await sequelize.close();
}

main().catch(async (error) => {
  console.error(error.message);
  try {
    await sequelize.close();
  } catch (closeError) {
    // The connection may already be closed.
  }
  process.exit(1);
});
