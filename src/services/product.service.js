const { Op } = require('sequelize');
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const { buildWhereCondition } = require('../utils/FilterSort');
const { sequelize } = require('../config/database');
const { Product } = require('../models/product.model');
const { isAdminUser } = require('../middlewares/auth');
const { ProductImages } = require('../models/productImage.model');
const { Order } = require('../models/order.model');
const { OrderProducts } = require('../models/order_products.model');

const LOW_STOCK_THRESHOLD = 10;
const DEFAULT_QUANTITY = 100;

const parseWeightFromName = (name) => {
  const text = String(name || '').trim().toLowerCase();
  const kilograms = text.match(/^(\d+(?:\.\d+)?)\s*kg$/);
  if (kilograms) return Number(kilograms[1]);
  const grams = text.match(/^(\d+(?:\.\d+)?)\s*g$/);
  if (grams) return Number(grams[1]) / 1000;
  const bare = text.match(/^(\d+(?:\.\d+)?)$/);
  if (bare) {
    const value = Number(bare[1]);
    if (value > 0 && value <= 30) return value;
  }
  return null;
};

const variationWeightKg = (variation) => {
  const stored = Number(variation && variation.weight);
  if (Number.isFinite(stored) && stored > 0) return stored;
  return parseWeightFromName(variation && variation.variety_name);
};

const variationQuantity = (variation) => {
  if (!variation || variation.quantity === undefined || variation.quantity === null || variation.quantity === '') {
    return DEFAULT_QUANTITY;
  }
  return Number(variation.quantity);
};

const availableQuantity = (product, variationName) => {
  const variations = Array.isArray(product && product.product_variation_prices) ? product.product_variation_prices : [];
  const requested = String(variationName || '').trim().toLowerCase();
  if (requested) {
    const matched = variations.find(
      (variation) => String(variation.variety_name || '').trim().toLowerCase() === requested
    );
    if (matched) return variationQuantity(matched);
  }
  if (!product || product.quantity === undefined || product.quantity === null || product.quantity === '') {
    return DEFAULT_QUANTITY;
  }
  return Number(product.quantity);
};

const withVariationQuantities = (variations) => {
  if (!Array.isArray(variations)) return variations;
  return variations.map((variation) => {
    const weight = variationWeightKg(variation);
    return {
      ...variation,
      quantity: variationQuantity(variation),
      ...(weight ? { weight } : {}),
    };
  });
};

const normalizeVariations = (variations) => {
  if (!Array.isArray(variations)) return variations;
  return variations.map((variation) => {
    const weight = variationWeightKg(variation);
    return {
      ...variation,
      quantity: variationQuantity(variation),
      ...(weight ? { weight } : {}),
    };
  });
};

const toPublicProduct = (product) => {
  const data = product && typeof product.toJSON === 'function' ? product.toJSON() : { ...product };
  delete data.quantity;
  delete data.availableQuantity;
  if (Array.isArray(data.product_variation_prices)) {
    data.product_variation_prices = data.product_variation_prices.map((variation) => {
      const copy = { ...variation };
      delete copy.quantity;
      const weight = variationWeightKg(variation);
      if (weight) copy.weight = weight;
      return copy;
    });
  }
  return data;
};

const toAdminProduct = (product) => {
  const data = product && typeof product.toJSON === 'function' ? product.toJSON() : { ...product };
  data.product_variation_prices = withVariationQuantities(data.product_variation_prices);
  return data;
};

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
    if (!isAdminUser(user)) {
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
    quantity: rest.quantity === undefined || rest.quantity === null ? DEFAULT_QUANTITY : rest.quantity,
    product_variation_prices: normalizeVariations(rest.product_variation_prices),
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

  if (productFields.product_variation_prices !== undefined) {
    productFields.product_variation_prices = normalizeVariations(productFields.product_variation_prices);
  }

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

const fetchLowStockProducts = async () => {
  const products = await Product.findAll({
    where: { hasBeenDeleted: false },
    include: [productImageInclude],
    order: [['name', 'ASC']],
  });

  return products
    .map((product) => {
      const data = toAdminProduct(product);
      const lowItems = [];
      if (Number(data.quantity) <= LOW_STOCK_THRESHOLD) {
        lowItems.push({ label: 'Main product', quantity: Number(data.quantity) });
      }
      (data.product_variation_prices || []).forEach((variation) => {
        if (Number(variation.quantity) <= LOW_STOCK_THRESHOLD) {
          lowItems.push({ label: variation.variety_name, quantity: Number(variation.quantity) });
        }
      });
      return { ...data, lowStockItems: lowItems };
    })
    .filter((product) => product.lowStockItems.length > 0)
    .sort((a, b) => {
      const aMin = Math.min(...a.lowStockItems.map((item) => item.quantity));
      const bMin = Math.min(...b.lowStockItems.map((item) => item.quantity));
      return aMin - bMin;
    });
};

const adjustInventoryForOrder = async (orderId) => {
  if (!orderId) return;

  await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!order || order.inventoryAdjusted) return;

    const items = await OrderProducts.findAll({
      where: { orderId },
      transaction,
    });

    const totals = new Map();
    items.forEach((item) => {
      const productId = Number(item.productId);
      const quantity = Number(item.quantity || 0);
      const variation = item.variation ? String(item.variation).trim() : '';
      if (!productId || !quantity) return;
      const key = `${productId}::${variation}`;
      const current = totals.get(key) || { productId, variation, quantity: 0 };
      current.quantity += quantity;
      totals.set(key, current);
    });

    for (const entry of totals.values()) {
      const product = await Product.findByPk(entry.productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) continue;

      const variations = Array.isArray(product.product_variation_prices) ? product.product_variation_prices : [];
      const variationIndex = entry.variation
        ? variations.findIndex((variation) => variation.variety_name === entry.variation)
        : -1;

      if (variationIndex >= 0) {
        const nextVariations = variations.map((variation, index) => {
          if (index !== variationIndex) return variation;
          return {
            ...variation,
            quantity: Math.max(0, variationQuantity(variation) - entry.quantity),
          };
        });
        product.product_variation_prices = nextVariations;
        product.changed('product_variation_prices', true);
        await product.save({ transaction });
      } else {
        await sequelize.query('UPDATE products SET quantity = GREATEST(0, COALESCE(quantity, 0) - :quantity) WHERE id = :productId', {
          replacements: { quantity: entry.quantity, productId: entry.productId },
          transaction,
        });
      }
    }

    order.inventoryAdjusted = true;
    await order.save({ transaction });
  });
};

module.exports = {
  fetchAllProducts,
  fetchProductById,
  createProduct,
  updateProductById,
  deleteProductById,
  fetchLowStockProducts,
  adjustInventoryForOrder,
  toPublicProduct,
  toAdminProduct,
  variationWeightKg,
  availableQuantity,
  LOW_STOCK_THRESHOLD,
};
