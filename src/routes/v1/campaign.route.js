const express = require('express');
const validate = require('../../middlewares/validate');
const { campaignValidation } = require('../../validations');
const { campaignController } = require('../../controllers');

const router = express.Router();

router.get('/unsubscribe', validate(campaignValidation.unsubscribe), campaignController.unsubscribe);

module.exports = router;
