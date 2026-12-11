const { Op } = require('sequelize');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const { buildWhereCondition } = require('../utils/FilterSort');
const { Product } = require('../models/product.model');
const { ProductImages } = require('../models/productImage.model');

const productImageInclude = {
  association: 'product_images',
  attributes: ['id', 'url', 'createdAt'],
};

const normalizeImageUrls = (productImages, fallbackImage) => {
  const urls = Array.isArray(productImages)
    ? productImages.map((item) => (typeof item === 'string' ? item : item?.url)).filter(Boolean)
    : [];

  if (!urls.length && fallbackImage) {
    urls.push(fallbackImage);
  }

  return [...new Set(urls)];
};

const replaceProductImages = async (productId, urls) => {
  await ProductImages.destroy({ where: { productId } });
  if (!urls.length) return [];
  return Promise.all(urls.map((url) => ProductImages.create({ url, productId })));
};

/**
 * Fetch all Products
 * @param {Object} filter
 * @param {Object} options
 * @param {Object} user - User object (optional, for admin filtering)
 * @returns {Promise<*>}
 */
const fetchAllProducts = async (filter, options, user = null) => {
  try {
    let whereCondition = { hasBeenDeleted: false };

    // Public shop: hide anything marked out of stock. Admin still sees all.
    if (!user) {
      whereCondition = {
        ...whereCondition,
        isOutOfStock: false,
      };
    }

    const finalFilter = { ...whereCondition, ...buildWhereCondition(filter) };

    const { docs, pages, total } = await Product.paginate({
      where: finalFilter,
      include: [productImageInclude],
      order: [['createdAt', 'DESC']],
      ...options,
    });

    return {
      products: docs,
      pagination: {
        limit: options.paginate,
        page: options.page,
        totalResults: total,
        totalPages: pages,
      },
    };
  } catch (error) {
    console.error('Database connection error in fetchAllProducts:', error);

    if (error.name === 'SequelizeConnectionError' || error.name === 'SequelizeConnectionRefusedError') {
      console.log('Attempting to reconnect to database...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      return fetchAllProducts(filter, options, user);
    }

    throw error;
  }
};

/**
 * Fetch a Product by id
 * @param {number} id
 * @returns {Promise<ProductObject>}
 */
const fetchProductById = async (id) => {
  const product = await Product.findByPk(id, {
    include: [
      {
        association: 'product_creator',
        attributes: ['id', 'firstname', 'lastname', 'email']
      },
      productImageInclude,
      {
        association: 'product_ratings',
      }
    ]
  });
  if (!product) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  }
  return product;
};

/**
 * Create a new Product
 * @param {Object} productBody
 * @returns {Promise<ProductObject>}
 */
const createProduct = async (productBody, currentUser) => {
  const { productImages, ...rest } = productBody;
  const urls = normalizeImageUrls(productImages, rest.productImage);

  if (!urls.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'At least one product image is required');
  }

  const product = await Product.create({
    ...rest,
    productImage: urls[0],
    userId: currentUser,
  });

  await replaceProductImages(product.id, urls);
  return fetchProductById(product.id);
};

/**
 * Update Product by id
 * @param {number} id
 * @param {Object} updateBody
 * @returns {Promise<ProductObject>}
 */
const updateProductById = async (id, updateBody) => {
  const product = await fetchProductById(id);
  const { productImages, ...productFields } = updateBody;

  Object.assign(product, productFields);

  if (productImages !== undefined) {
    const urls = normalizeImageUrls(productImages, productFields.productImage || product.productImage);
    if (!urls.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'At least one product image is required');
    }
    product.productImage = urls[0];
    await replaceProductImages(product.id, urls);
  } else if (productFields.productImage) {
    // Keep gallery in sync when only the primary image field is sent.
    const existing = (product.product_images || []).map((img) => img.url).filter(Boolean);
    const urls = normalizeImageUrls(
      [productFields.productImage, ...existing.filter((url) => url !== productFields.productImage)],
      productFields.productImage
    );
    await replaceProductImages(product.id, urls);
  }

  await product.save();
  return fetchProductById(product.id);
};

const deleteProductById = async (id) => {
  const product = await fetchProductById(id);
  product.hasBeenDeleted = true;
  await product.save();
  return product;
};

module.exports = {
  fetchAllProducts,
  fetchProductById,
  createProduct,
  updateProductById,
  deleteProductById,
};
