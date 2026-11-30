const express = require('express');
const { shopStatsController } = require('../../controllers');

const router = express.Router();

router.route('/').get(shopStatsController.getShopStats);

module.exports = router;
