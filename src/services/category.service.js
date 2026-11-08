const httpStatus = require('http-status');
const { Category } = require('../models/category.model');
const { Product } = require('../models/product.model');
const ApiError = require('../utils/ApiError');
const { buildWhereCondition } = require('../utils/FilterSort');

/**
 * check for name duplicate
 */
const checkNameDuplicate = async (name, excludeId) => {
  const category = await Category.findOne({ where: { name } });
  if (category && Number(category.id) !== Number(excludeId)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Category name already exists');
  }
};


/**
 * Fetch all categories
 * @param {Object} filter
 * @param {string} filter.name
 * @returns {Promise<*>}
 */
const fetchAllCategories = async (filter) => {
  return Category.findAll({
    where: buildWhereCondition(filter),
    order: [['name', 'ASC']],
  });
};

/**
 * Fetch a category by id
 * @param {number} id
 * @returns {Promise<*>}
 */
const fetchCategoryById = async (id) => {
  const category =  await Category.findByPk(id);
  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Category not found');
  }
  return category;
};

/**
 * Create category
 * @param {Object} categoryBody
 * @returns {Promise<*>}
 */
const createCategory = async (categoryBody) => {
  await checkNameDuplicate(categoryBody.name);

  return Category.create(categoryBody);
};

/**
 * Update category by id
 * @param {number} categoryId
 * @param {Object} updateBody
 * @param {string} updateBody.name
 * @param {number} updateBody.parentId
 * @param {string} updateBody.url
 * @returns {Promise<*>}
 */
const updateCategoryById = async (categoryId, updateBody) => {
  const category = await fetchCategoryById(categoryId);
  const previousName = category.name;

  if (updateBody.name && updateBody.name !== previousName) {
    await checkNameDuplicate(updateBody.name, category.id);
  }

  Object.assign(category, updateBody);
  await category.save();

  if (updateBody.name && updateBody.name !== previousName) {
    await Product.update(
      { category: updateBody.name },
      { where: { category: previousName, hasBeenDeleted: false } }
    );
  }

  return category;
};

/**
 * Delete category by id
 * @param {number} categoryId
 * @returns {Promise<*>}
 */
const deleteCategoryById = async (categoryId) => {
  const category = await fetchCategoryById(categoryId);
  const inUse = await Product.count({
    where: { category: category.name, hasBeenDeleted: false },
  });
  if (inUse > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Move the products out of this category before deleting it');
  }

  await category.destroy();
  return category;
};

module.exports = {
  fetchAllCategories,
  fetchCategoryById,
  createCategory,
  updateCategoryById,
  deleteCategoryById,
};
