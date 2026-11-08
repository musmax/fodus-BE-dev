const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { deliveryFeeValidation } = require('../../validations');
const { deliveryFeeController } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(deliveryFeeController.getDeliveryFees)
  .post(auth(), validate(deliveryFeeValidation.createDeliveryFee), deliveryFeeController.createDeliveryFee);

router
  .route('/:id')
  .patch(auth(), validate(deliveryFeeValidation.updateDeliveryFeeById), deliveryFeeController.updateDeliveryFeeById)
  .delete(auth(), validate(deliveryFeeValidation.deleteDeliveryFeeById), deliveryFeeController.deleteDeliveryFeeById);

module.exports = router;
