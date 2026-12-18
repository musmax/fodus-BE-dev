const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { campaignService } = require('../services');

const getRecipients = catchAsync(async (req, res) => {
  const recipients = await campaignService.listRecipients();
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Campaign recipients fetched',
    data: recipients,
  });
});

const getCampaigns = catchAsync(async (req, res) => {
  const campaigns = await campaignService.fetchCampaigns();
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Campaigns fetched',
    data: campaigns,
  });
});

const createCampaign = catchAsync(async (req, res) => {
  const campaign = await campaignService.createCampaign(req.body);
  res.status(httpStatus.ACCEPTED).send({
    success: true,
    message: 'Campaign is sending',
    data: campaign,
  });
});

const unsubscribe = catchAsync(async (req, res) => {
  await campaignService.unsubscribe(req.query.email, req.query.token);
  res.status(httpStatus.OK).send({
    success: true,
    message: 'You have been unsubscribed from campaign emails',
  });
});

module.exports = {
  getRecipients,
  getCampaigns,
  createCampaign,
  unsubscribe,
};
