/**
 * One-off: copy all tables + data from Aiven (source) → Raff (dest).
 * Usage: node scripts/migrate-avn-to-raff.js
 */
const mysql = require("mysql2/promise");

const SOURCE_URL = process.env.SOURCE_DB_URL;
const DEST_URL = process.env.DEST_DB_URL;

if (!SOURCE_URL || !DEST_URL) {
  console.error("Set SOURCE_DB_URL and DEST_DB_URL before running.");
  process.exit(1);
}

function parseMysqlUrl(urlString) {
  const u = new URL(urlString);
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, "").split("?")[0],
    ssl: { rejectUnauthorized: false },
  };
}

const BATCH = 200;

async function main() {
  const sourceCfg = parseMysqlUrl(SOURCE_URL);
  const destCfg = parseMysqlUrl(DEST_URL);

  console.log(`Source: ${sourceCfg.host}/${sourceCfg.database}`);
  console.log(`Dest:   ${destCfg.host}/${destCfg.database}`);

  const source = await mysql.createConnection(sourceCfg);
  const dest = await mysql.createConnection(destCfg);

  try {
    const [tables] = await source.query(
      `SELECT TABLE_NAME AS name
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
         AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
      [sourceCfg.database]
    );

    if (!tables.length) {
      throw new Error("No tables found on source database.");
    }

    console.log(`Found ${tables.length} tables on source.`);

    await dest.query("SET FOREIGN_KEY_CHECKS = 0");
    await dest.query("SET UNIQUE_CHECKS = 0");
    await dest.query("SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO'");

    for (const { name } of tables) {
      process.stdout.write(`\n→ ${name} ... `);

      const [[{ "Create Table": createSql }]] = await source.query(
        `SHOW CREATE TABLE \`${name}\``
      );

      // Aiven may emit ANSI double-quoted identifiers; Raff expects backticks.
      const createForDest = createSql.replace(/"([^"]+)"/g, "`$1`");

      await dest.query(`DROP TABLE IF EXISTS \`${name}\``);
      await dest.query(createForDest);

      const [countRows] = await source.query(
        `SELECT COUNT(*) AS c FROM \`${name}\``
      );
      const total = Number(countRows[0].c);
      if (total === 0) {
        console.log("0 rows");
        continue;
      }

      let offset = 0;
      let copied = 0;
      while (offset < total) {
        const [rows] = await source.query(
          `SELECT * FROM \`${name}\` LIMIT ? OFFSET ?`,
          [BATCH, offset]
        );
        if (!rows.length) break;

        const cols = Object.keys(rows[0]);
        const colList = cols.map((c) => `\`${c}\``).join(", ");
        const placeholders = `(${cols.map(() => "?").join(", ")})`;
        const values = [];
        const valuePlaceholders = [];

        for (const row of rows) {
          valuePlaceholders.push(placeholders);
          for (const col of cols) {
            let v = row[col];
            if (v === undefined) v = null;
            if (typeof v === "boolean") v = v ? 1 : 0;
            // JSON columns come back as objects/arrays — store as JSON text
            if (v !== null && typeof v === "object" && !(v instanceof Date) && !Buffer.isBuffer(v)) {
              v = JSON.stringify(v);
            }
            values.push(v);
          }
        }

        await dest.query(
          `INSERT INTO \`${name}\` (${colList}) VALUES ${valuePlaceholders.join(
            ", "
          )}`,
          values
        );

        copied += rows.length;
        offset += rows.length;
        process.stdout.write(`${copied}/${total} `);
      }
      console.log("done");
    }

    await dest.query("SET FOREIGN_KEY_CHECKS = 1");
    await dest.query("SET UNIQUE_CHECKS = 1");

    console.log("\nVerifying row counts...");
    let ok = true;
    for (const { name } of tables) {
      const [[s]] = await source.query(`SELECT COUNT(*) AS c FROM \`${name}\``);
      const [[d]] = await dest.query(`SELECT COUNT(*) AS c FROM \`${name}\``);
      const match = Number(s.c) === Number(d.c);
      if (!match) ok = false;
      console.log(
        `  ${name}: source=${s.c} dest=${d.c} ${match ? "✓" : "MISMATCH"}`
      );
    }

    if (!ok) {
      throw new Error("Row count mismatch on one or more tables.");
    }
    console.log("\nMigration complete.");
  } finally {
    await source.end().catch(() => {});
    await dest.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error("\nMigration failed:", err.message);
  process.exit(1);
});
