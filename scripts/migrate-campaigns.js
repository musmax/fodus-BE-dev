/**
 * Creates the campaign tables if they do not already exist.
 *
 * Run from backend/fodus-BE-dev:
 *   node scripts/migrate-campaigns.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { sequelize } = require('../src/config/database');
const { Campaign } = require('../src/models/campaign.model');
const { CampaignUnsubscribe } = require('../src/models/campaignUnsubscribe.model');

const run = async () => {
  await sequelize.authenticate();
  await Campaign.sync();
  await CampaignUnsubscribe.sync();
  console.log('Campaign tables are ready');
  await sequelize.close();
};

run().catch(async (error) => {
  console.error('Failed to create campaign tables:', error.message);
  try {
    await sequelize.close();
  } catch (closeError) {
    // ignore close errors after a failed migration
  }
  process.exit(1);
});
