/**
 * Replace the shop categories with the client's final list and
 * remap every live product onto those names.
 *
 * Usage (from fodus-BE-dev):
 *   node scripts/seed-final-categories.js
 */
process.env.NODE_ENV = 'development';

const { Op } = require('sequelize');
const { sequelize } = require('../src/config/database');
const { Category } = require('../src/models/category.model');
const { Product } = require('../src/models/product.model');

const FINAL_CATEGORIES = [
  'Bakery & Pastries',
  'Pap (Ogi)',
  'Naija Snacks',
  'Food blends',
  'Drinks',
  'Naija delicacies',
];

function mapProductCategory(name, currentCategory) {
  const text = `${name || ''} ${currentCategory || ''}`.toUpperCase();

  if (
    text.includes('BREAD') ||
    text.includes('PASTR') ||
    text.includes('COOKIE') ||
    text.includes('GURUNDI') ||
    text.includes('COCONUT BALL')
  ) {
    return 'Bakery & Pastries';
  }

  if (text.includes('ZOBO') || text.includes('TIGERNUT') || text.includes('DRINK') || currentCategory === 'Healthy drinks') {
    return 'Drinks';
  }

  if (
    text.includes('TOM BROWN') ||
    text.includes('MIXED GRAINS') ||
    text.includes('NUTRI PAP') ||
    text.includes('LACTATION')
  ) {
    return 'Food blends';
  }

  if (text.includes('PAP') || text.includes('OGI') || currentCategory === 'Pap/Ogi') {
    return 'Pap (Ogi)';
  }

  if (
    text.includes('DELICAC') ||
    text.includes('SOUP') ||
    text.includes('STEW') ||
    text.includes('SWALLOW') ||
    text.includes('RICE') ||
    currentCategory === 'Local dishes' ||
    currentCategory === 'Main dishes'
  ) {
    return 'Naija delicacies';
  }

  return 'Naija Snacks';
}

async function main() {
  await sequelize.authenticate();
  await Category.sync();

  for (const name of FINAL_CATEGORIES) {
    const existing = await Category.findOne({ where: { name } });
    if (!existing) {
      await Category.create({ name });
      console.log(`Created category: ${name}`);
    } else {
      console.log(`Category already present: ${name}`);
    }
  }

  const products = await Product.findAll({ where: { hasBeenDeleted: false } });
  let updated = 0;

  for (const product of products) {
    const nextCategory = mapProductCategory(product.name, product.category);
    if (product.category !== nextCategory) {
      await product.update({ category: nextCategory });
      updated += 1;
      console.log(`Product ${product.id}: ${product.name} -> ${nextCategory}`);
    } else {
      console.log(`Product ${product.id}: ${product.name} already ${nextCategory}`);
    }
  }

  const removed = await Category.destroy({
    where: {
      name: {
        [Op.notIn]: FINAL_CATEGORIES,
      },
    },
  });

  console.log(`Updated ${updated} products.`);
  console.log(`Removed ${removed} old categories.`);

  const summary = {};
  for (const name of FINAL_CATEGORIES) {
    summary[name] = await Product.count({
      where: { category: name, hasBeenDeleted: false },
    });
  }
  console.log('SUMMARY');
  Object.entries(summary).forEach(([name, count]) => {
    console.log(`${name}: ${count}`);
  });

  await sequelize.close();
}

main().catch(async (error) => {
  console.error(error.message);
  try {
    await sequelize.close();
  } catch (_) {}
  process.exit(1);
});
