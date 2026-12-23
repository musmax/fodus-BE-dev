const app = require('./app');
const config = require('./config/config');
const logger = require('./config/logger');
const { sequelize } = require('./config/database');
const { association } = require('./models');
const { initializeDatabase } = require('./utils/MockData');
const { Product } = require('./models/product.model');
const { initializeBackupCron, runBackupNow } = require('./cron/backup.cron');
const { Order } = require('./models/order.model');
const { AuditTrail } = require('./models/auditTrail.model');
const { Banner } = require('./models/banner.model');
const { Campaign } = require('./models/campaign.model');
const { CampaignUnsubscribe } = require('./models/campaignUnsubscribe.model');
const { resumeSendingCampaigns } = require('./services/campaign.service');

const ensureOrderProductVariationColumn = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const table = await queryInterface.describeTable('orderProducts');
  if (!table.variation) {
    await queryInterface.addColumn('orderProducts', 'variation', {
      type: require('sequelize').DataTypes.STRING,
      allowNull: true,
    });
  }
};

const ensureOrderPricingColumns = async () => {
  const { DataTypes } = require('sequelize');
  const queryInterface = sequelize.getQueryInterface();

  const orders = await queryInterface.describeTable('orders');
  if (!orders.fulfilmentMethod) {
    await queryInterface.addColumn('orders', 'fulfilmentMethod', {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'delivery',
    });
  }
  if (!orders.deliveryFee) {
    await queryInterface.addColumn('orders', 'deliveryFee', { type: DataTypes.DOUBLE, allowNull: true });
  }
  // Whole-number columns were dropping the pence from order totals
  if (/^int/i.test(orders.amount.type)) {
    await queryInterface.changeColumn('orders', 'amount', { type: DataTypes.DOUBLE, allowNull: true });
  }

  const transactions = await queryInterface.describeTable('Transactions');
  if (/^int/i.test(transactions.amount.type)) {
    await queryInterface.changeColumn('Transactions', 'amount', { type: DataTypes.DOUBLE, allowNull: true });
  }

  const orderProducts = await queryInterface.describeTable('orderProducts');
  if (!orderProducts.unitPrice) {
    await queryInterface.addColumn('orderProducts', 'unitPrice', { type: DataTypes.DOUBLE, allowNull: true });
  }
};

let server;

try {
  // authenticate database
  sequelize.authenticate();

  // Initialize associations
  association();

  // sync database
  // AuditTrail.sync({
  //   alter: true,
  // });

  // Order.sync({
  //   alter: true,
  // });

  Banner.sync();
  Campaign.sync();
  CampaignUnsubscribe.sync();

  // intit DB
  sequelize
    .sync({
      // alter: true,
      // force: true,
      // logging: false,
    })
    .then(() => ensureOrderProductVariationColumn())
    .then(() => ensureOrderPricingColumns())
    .then(() => {
      // Load dummy data
      if (config.env !== 'test') {
        initializeDatabase()
          .then(() => {
            logger.info('Database initialization complete'.bgBlue); // bgBlue is a color code for blue background
            return resumeSendingCampaigns().catch((error) => {
              logger.error('Could not resume campaigns:', error);
            });
          })
          .catch((error) => {
            logger.error('Error initializing database:', error);
          });
        
        // Initialize backup cron job (runs every Tuesday at 2:00 AM)
        // try {
        //   // initializeBackupCron();
          
        //   // Run backup immediately for testing (remove this in production)
        //   runBackupNow()
        //     .then((backupPath) => {
        //       logger.info(`Initial test backup completed: ${backupPath}`.green);
        //     })
        //     .catch((error) => {
        //       logger.error('Initial test backup failed:', error);
        //     });
        // } catch (error) {
        //   logger.error('Error initializing backup cron job:', error);
        // }
      }
    })
    .catch((error) => {
      logger.error('Error syncing database:', error);
    });

  server = app.listen(config.port, () => {
    logger.info(`Listening on port: ${config.port}`.cyan);
  });
} catch (error) {
  logger.error(error);
  process.exit(1);
}

const exitHandler = () => {
  if (server) {
    server.close(() => {
      logger.info('Server closed');
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
};

const unexpectedErrorHandler = (error) => {
  logger.error(error);
  exitHandler();
};

process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);

process.on('SIGTERM', () => {
  logger.info('SIGTERM received');
  if (server) {
    server.close();
  }
});
