const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { bannerValidation } = require('../../validations');
const { bannerController } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth(), bannerController.getBanners)
  .post(auth(), validate(bannerValidation.createBanner), bannerController.createBanner);

router
  .route('/:id')
  .patch(auth(), validate(bannerValidation.updateBanner), bannerController.updateBanner)
  .delete(auth(), validate(bannerValidation.bannerId), bannerController.deleteBanner);

module.exports = router;
