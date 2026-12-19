/**
 * Sets every product quantity to 100 and prepares inventory tracking.
 *
 * Run from backend/fodus-BE-dev:
 *   node scripts/set-product-quantity.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const mysql = require('mysql2/promise');

function cfg(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ''),
    ssl: { rejectUnauthorized: false },
  };
}

(async () => {
  const conn = await mysql.createConnection(cfg(process.env.DB_URL));
  try {
    const [orderColumns] = await conn.query('SHOW COLUMNS FROM orders');
    const hasInventoryFlag = orderColumns.some((column) => column.Field === 'inventoryAdjusted');
    if (!hasInventoryFlag) {
      await conn.query('ALTER TABLE orders ADD COLUMN inventoryAdjusted TINYINT(1) NOT NULL DEFAULT 0');
    }

    const [updatedOrders] = await conn.query('UPDATE orders SET inventoryAdjusted = 1');
    const [updatedProducts] = await conn.query('UPDATE products SET quantity = 100');
    const [countRows] = await conn.query(
      'SELECT COUNT(*) AS total, SUM(quantity = 100) AS setToHundred FROM products'
    );

    console.log(
      JSON.stringify({
        ordersMarkedAdjusted: updatedOrders.affectedRows,
        productsUpdated: updatedProducts.affectedRows,
        products: countRows[0],
      })
    );
  } finally {
    await conn.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
