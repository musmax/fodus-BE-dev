/**
 * Seed the product catalogue from exported.csv.
 *
 * WhatsApp exported the photos as base64 data URIs. Those cannot be stored
 * on the product the way the shop expects (productImage is a Cloudinary URL).
 * This script uploads each data URI to Cloudinary and saves the https URL.
 *
 * Usage (from fodus-BE-dev):
 *   node scripts/seed-catalogue.js            # first sellable row only
 *   node scripts/seed-catalogue.js --limit 1
 *   node scripts/seed-catalogue.js --all
 */
process.env.NODE_ENV = 'development';

const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const cloudinary = require('cloudinary').v2;
const config = require('../src/config/config');
const { sequelize } = require('../src/config/database');
const { Product } = require('../src/models/product.model');
const { Media } = require('../src/models/media.model');

cloudinary.config({
  cloud_name: config.cloudinary.CLOUD_NAME,
  api_key: config.cloudinary.CLOUDINARY_API_KEY,
  api_secret: config.cloudinary.CLOUDINARY_API_SECRET,
});

const CSV_PATH = path.join(__dirname, '..', 'exported.csv');
const DEFAULT_STOCK = 10;

function parseArgs(argv) {
  const limitFlag = argv.indexOf('--limit');
  const all = argv.includes('--all');
  let limit = 1;
  if (all) limit = Infinity;
  if (limitFlag !== -1 && argv[limitFlag + 1]) limit = Number(argv[limitFlag + 1]);
  return { limit };
}

function parseWeightKg(text) {
  if (!text) return null;
  const value = String(text).toLowerCase();
  const kg = value.match(/(\d+(?:\.\d+)?)\s*kg/);
  if (kg) return Number(kg[1]);
  const grams = value.match(/(\d+(?:\.\d+)?)\s*g\b/);
  if (grams) return Number(grams[1]) / 1000;
  const mls = value.match(/(\d+(?:\.\d+)?)\s*mls?\b/);
  if (mls) return Number(mls[1]) / 1000;
  return null;
}

function guessCategory(name, description) {
  const text = `${name} ${description}`.toLowerCase();
  if (/zobo|tigernut|drink/.test(text)) return 'Healthy drinks';
  if (/pap|ogi|tom brown/.test(text)) return 'Pap/Ogi';
  if (/bread|loaf/.test(text)) return 'Edibles foods';
  if (/deal|combo|4-in-1/.test(text)) return 'Snacks combo';
  return 'Naija snacks';
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function loadSellableRows() {
  const text = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
  const rows = parse(text, { columns: true, skip_empty_lines: true, relax_quotes: true });
  return rows.filter((row) => row.name && row.name.trim() && row.price_value);
}

async function uploadImage(row) {
  const dataUri = row.image_data;
  if (!dataUri || !dataUri.startsWith('data:image/')) {
    throw new Error(`Row ${row.index} (${row.name}) has no base64 image`);
  }

  const publicId = `fodus/catalogue/${slugify(`${row.name}-${row.description || row.index}`)}`;
  const uploaded = await cloudinary.uploader.upload(dataUri, {
    resource_type: 'image',
    public_id: publicId,
    overwrite: true,
  });

  await Media.create({
    url: uploaded.secure_url,
    publicId: uploaded.public_id,
    type: 'image/jpeg',
    title: row.name,
  });

  return uploaded.secure_url;
}

async function seedOne(row) {
  const name = row.name.trim();
  const description = (row.description || '').trim();
  const price = Number(row.price_value);
  const existing = await Product.findOne({
    where: { name, price, description, hasBeenDeleted: false },
  });

  if (existing) {
    return {
      skipped: true,
      id: existing.id,
      name,
      price,
      productImage: existing.productImage,
    };
  }

  const productImage = await uploadImage(row);
  const weight = parseWeightKg(description) || parseWeightKg(name);
  const product = await Product.create({
    name,
    description,
    section: 'edibles',
    category: guessCategory(name, description),
    productImage,
    price,
    weight,
    quantity: DEFAULT_STOCK,
    availableQuantity: DEFAULT_STOCK,
    isOutOfStock: false,
    discount: 0,
    hasBeenDeleted: false,
    availableColors: [],
    availableSizes: [],
    product_variation_prices: [],
  });

  return {
    skipped: false,
    id: product.id,
    name: product.name,
    price: product.price,
    category: product.category,
    weight: product.weight,
    productImage: product.productImage,
  };
}

async function main() {
  const { limit } = parseArgs(process.argv.slice(2));
  const rows = loadSellableRows();
  const selected = rows.slice(0, limit);

  await sequelize.authenticate();
  console.log(`Catalogue rows with a name and price: ${rows.length}`);
  console.log(`Seeding ${selected.length}`);

  const results = [];
  for (const row of selected) {
    // Sequential on purpose: one Cloudinary upload at a time, and easier to stop after a failure.
    // eslint-disable-next-line no-await-in-loop
    const result = await seedOne(row);
    results.push(result);
    console.log(JSON.stringify(result, null, 2));
  }

  await sequelize.close();
  return results;
}

main().catch(async (error) => {
  console.error(error.message || error);
  try {
    await sequelize.close();
  } catch (closeError) {
    // connection may never have opened
  }
  process.exit(1);
});
