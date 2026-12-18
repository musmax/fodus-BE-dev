const express = require('express');
const authRoute = require('./auth.route');
const userRoute = require('./user.route');
const docsRoute = require('./docs.route');
const config = require('../../config/config');
const messageTemplateRoute = require('./message_template.route');
const variableRoute = require('./variable.route');
const roleRoute = require('./role.route');
const permissionRoute = require('./permission.route');
const uploadRoute = require('./upload.route');
const countryRoute = require('./country.route');
const categoryRoute = require('./category.route');
const productRoute = require('./product.route');
const ratingRoute = require('./rating.route');
const billingRoute = require('./billing.route');
const feedbackRoute = require('./feedback.route');
const emailQueueRoute = require('./emailQueue.route');
const deliveryFeeRoute = require('./deliveryFee.route');
const shopStatsRoute = require('./shopStats.route');
const bannerRoute = require('./banner.route');
const adminBannerRoute = require('./adminBanner.route');
const campaignRoute = require('./campaign.route');
const adminCampaignRoute = require('./adminCampaign.route');

const router = express.Router();

const defaultRoutes = [
  {
    path: '/auth',
    route: authRoute,
  },
  {
    path: '/users',
    route: userRoute,
  },
  {
    path: '/variables',
    route: variableRoute,
  },
  {
    path: '/message-templates',
    route: messageTemplateRoute,
  },
  {
    path: '/roles',
    route: roleRoute,
  },
  {
    path: '/permissions',
    route: permissionRoute,
  },
  {
    path: '/uploads',
    route: uploadRoute,
  },
  {
    path: '/countries',
    route: countryRoute,
  },
  {
    path: '/categories',
    route: categoryRoute,
  },
  {
    path: '/products',
    route: productRoute,
  },
  {
    path: '/ratings',
    route: ratingRoute,
  },
  {
    path: '/billings',
    route: billingRoute,
  },
  {
    path: '/feedback',
    route: feedbackRoute,
  },
  {
    path: '/email-queue',
    route: emailQueueRoute,
  },
  {
    path: '/delivery-fees',
    route: deliveryFeeRoute,
  },
  {
    path: '/shop-stats',
    route: shopStatsRoute,
  },
  {
    path: '/banners',
    route: bannerRoute,
  },
  {
    path: '/admin/banners',
    route: adminBannerRoute,
  },
  {
    path: '/campaigns',
    route: campaignRoute,
  },
  {
    path: '/admin/campaigns',
    route: adminCampaignRoute,
  },
];

const devRoutes = [
  // routes available only in development mode
  {
    path: '/docs',
    route: docsRoute,
  },
];

defaultRoutes.forEach((route) => {
  router.use(route.path, route.route);
});

/* istanbul ignore next */
if (config.env === 'development') {
  devRoutes.forEach((route) => {
    router.use(route.path, route.route);
  });
}

module.exports = router;
