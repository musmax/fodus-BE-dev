/**
 * Create the delivery_fees table and seed the current shop rates
 * when the table is empty.
 *
 * Usage (from fodus-BE-dev):
 *   node scripts/seed-delivery-fees.js
 */
process.env.NODE_ENV = 'development';

const { sequelize } = require('../src/config/database');
const { DeliveryFee } = require('../src/models/deliveryFee.model');

const DEFAULT_RATES = [
  { minWeight: 0, maxWeight: 1.99, fee: 5.5 },
  { minWeight: 2.01, maxWeight: 19.9, fee: 9.5 },
];

async function main() {
  await sequelize.authenticate();
  await DeliveryFee.sync();

  const count = await DeliveryFee.count();
  if (count === 0) {
    await DeliveryFee.bulkCreate(DEFAULT_RATES);
    console.log('Seeded the current delivery rates.');
  } else {
    console.log(`Delivery rates already stored: ${count}`);
  }

  const rows = await DeliveryFee.findAll({ order: [['minWeight', 'ASC']] });
  rows.forEach((row) => {
    console.log(`${row.id}: ${row.minWeight}kg–${row.maxWeight}kg £${row.fee}`);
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
