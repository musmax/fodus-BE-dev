const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { bannerService } = require('../services');

const getActiveBanners = catchAsync(async (req, res) => {
  const banners = await bannerService.fetchActiveBanners();
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Active banners fetched',
    data: banners,
  });
});

const getBanners = catchAsync(async (req, res) => {
  const banners = await bannerService.fetchAllBanners();
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Banners fetched',
    data: banners,
  });
});

const createBanner = catchAsync(async (req, res) => {
  const banner = await bannerService.createBanner(req.body);
  res.status(httpStatus.CREATED).send({
    success: true,
    message: 'Banner created',
    data: banner,
  });
});

const updateBanner = catchAsync(async (req, res) => {
  const banner = await bannerService.updateBannerById(req.params.id, req.body);
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Banner updated',
    data: banner,
  });
});

const deleteBanner = catchAsync(async (req, res) => {
  await bannerService.deleteBannerById(req.params.id);
  res.status(httpStatus.OK).send({
    success: true,
    message: 'Banner deleted',
  });
});

module.exports = {
  getActiveBanners,
  getBanners,
  createBanner,
  updateBanner,
  deleteBanner,
};
