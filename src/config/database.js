const { Sequelize } = require('sequelize');
const { sequelize: dbConfig } = require('./config');

const parsedUrl = new URL(dbConfig.url);
parsedUrl.searchParams.delete('ssl-mode');

exports.sequelize = new Sequelize(parsedUrl.toString(), {
  dialect: 'mysql',
  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: false,
    },
  },
}); // sequelize is a database connection object