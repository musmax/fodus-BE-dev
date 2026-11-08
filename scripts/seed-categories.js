/**
 * Store the shop's current category names as category records.
 * Names already on products are included, plus the fixed lists the admin forms used.
 *
 * Usage (from fodus-BE-dev):
 *   node scripts/seed-categories.js
 */
process.env.NODE_ENV = 'development';

const { sequelize } = require('../src/config/database');
const { Category } = require('../src/models/category.model');
const { Product } = require('../src/models/product.model');

const FORM_CATEGORIES = [
  'Naija snacks',
  'Healthy drinks',
  'Pap/Ogi',
  'Edibles foods',
  'Snacks combo',
  'Kitchen tools',
  'Soup type',
  'Sauce/stew type',
  'Local dishes',
  'Fish type/Sauce',
  'Side Attraction',
  'Soups',
  'Swallows',
  'Stews',
  'Rice dishes',
  'Protein dishes',
  'Main dishes',
  'Sides',
];

async function main() {
  await sequelize.authenticate();
  await Category.sync();

  const products = await Product.findAll({
    attributes: ['category'],
    where: { hasBeenDeleted: false },
  });
  const fromProducts = products.map((product) => (product.category || '').trim()).filter(Boolean);
  const names = [...new Set([...FORM_CATEGORIES, ...fromProducts])].sort((a, b) => a.localeCompare(b));

  const existing = await Category.findAll();
  const existingNames = new Set(existing.map((category) => category.name));
  const missing = names.filter((name) => !existingNames.has(name));

  if (missing.length > 0) {
    await Category.bulkCreate(missing.map((name) => ({ name })));
    console.log(`Added ${missing.length} categories.`);
  } else {
    console.log('Category records already include the current names.');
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
