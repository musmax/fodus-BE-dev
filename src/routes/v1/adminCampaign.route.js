const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { campaignValidation } = require('../../validations');
const { campaignController } = require('../../controllers');

const router = express.Router();

router.get('/recipients', auth(), campaignController.getRecipients);

router
  .route('/')
  .get(auth(), campaignController.getCampaigns)
  .post(auth(), validate(campaignValidation.createCampaign), campaignController.createCampaign);

module.exports = router;
