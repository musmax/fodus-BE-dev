const express = require('express');
const { bannerController } = require('../../controllers');

const router = express.Router();

router.route('/active').get(bannerController.getActiveBanners);

module.exports = router;
