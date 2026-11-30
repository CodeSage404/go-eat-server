"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
const category_model_1 = __importDefault(require("../models/category.model"));
const foodItem_model_1 = __importDefault(require("../models/foodItem.model"));
const restaurant_model_1 = __importStar(require("../models/restaurant.model"));
const user_model_1 = require("../models/user.model");
const locationResolver_1 = require("../utils/locationResolver");
const security_util_1 = require("../utils/security.util");
class CategoryController {
    constructor() {
        /**
         * Get all categories (Global / Cravings categories for Home Screen)
         * Automatically deduplicates any duplicate categories existing in the DB.
         */
        this.getAllCategories = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { country, countryCode } = (0, locationResolver_1.resolveRequestLocation)(req);
            const { restaurant, onlyMine, sellingModel, parentId, isSystemPermanent, includeCounts } = req.query;
            let filter = {};
            if (sellingModel) {
                filter.sellingModel = sellingModel;
            }
            if (parentId !== undefined) {
                if (parentId === 'null' || parentId === 'root') {
                    filter.parentId = null;
                }
                else if (mongoose_1.default.Types.ObjectId.isValid(parentId)) {
                    filter.parentId = new mongoose_1.default.Types.ObjectId(parentId);
                }
            }
            if (isSystemPermanent !== undefined) {
                filter.isSystemPermanent = isSystemPermanent === 'true';
            }
            if (restaurant && mongoose_1.default.Types.ObjectId.isValid(restaurant)) {
                const restObjId = new mongoose_1.default.Types.ObjectId(restaurant);
                if (onlyMine === 'true') {
                    // Return ONLY categories created by this specific restaurant
                    filter.restaurant = restObjId;
                    filter.isGlobal = false;
                }
                else {
                    // Return global categories + this restaurant's custom categories
                    filter.$or = [
                        { isGlobal: true },
                        { restaurant: restObjId },
                    ];
                }
            }
            else if (country || countryCode) {
                const countryFilter = (0, locationResolver_1.buildCountryFilter)(country, countryCode);
                const activeRestaurants = await restaurant_model_1.default.find({
                    status: restaurant_model_1.RestaurantStatus.ACTIVE,
                    ...countryFilter,
                }).select('_id');
                const activeRestIds = activeRestaurants.map(r => r._id);
                const orConditions = [
                    { isGlobal: true, country: { $exists: false } },
                    { isGlobal: true, country: null },
                ];
                if (country) {
                    orConditions.push({ country: { $regex: new RegExp(`^${(0, security_util_1.escapeRegex)(country)}$`, 'i') } });
                }
                if (countryCode) {
                    orConditions.push({ countryCode: { $regex: new RegExp(`^${(0, security_util_1.escapeRegex)(countryCode)}$`, 'i') } });
                }
                if (activeRestIds.length > 0) {
                    orConditions.push({ restaurant: { $in: activeRestIds } });
                }
                filter.$or = orConditions;
            }
            let categories = await category_model_1.default.find(filter)
                .populate('parentId', 'name systemCode')
                .sort({ order: 1, sortOrder: 1, name: 1 });
            // Check and remove any duplicate categories (case-insensitive per scope)
            const seen = new Map();
            const toDeleteIds = [];
            const replaceMap = new Map(); // dupId -> primaryId
            for (const cat of categories) {
                // Don't auto-delete permanent system categories
                if (cat.isSystemPermanent)
                    continue;
                const nameKey = (cat.name || '').trim().toLowerCase();
                const scopeKey = cat.restaurant ? cat.restaurant.toString() : 'global';
                const key = `${nameKey}___${scopeKey}`;
                if (seen.has(key)) {
                    const primary = seen.get(key);
                    toDeleteIds.push(cat._id);
                    replaceMap.set(cat._id.toString(), primary._id.toString());
                }
                else {
                    seen.set(key, cat);
                }
            }
            if (toDeleteIds.length > 0) {
                // Reassign any food items pointing to duplicates to their primary category
                try {
                    const FoodItemModel = mongoose_1.default.model('FoodItem');
                    for (const [dupId, primaryId] of replaceMap.entries()) {
                        await FoodItemModel.updateMany({ category: dupId }, { $set: { category: primaryId } });
                    }
                }
                catch (err) {
                    // Model might not be registered in standalone test environments; safe ignore
                }
                await category_model_1.default.deleteMany({ _id: { $in: toDeleteIds } });
                // Refresh categories after deduplication
                categories = await category_model_1.default.find(filter)
                    .populate('parentId', 'name systemCode')
                    .sort({ order: 1, sortOrder: 1, name: 1 });
            }
            // Optionally attach outlet counts and item counts for Admin monitoring
            let categoryResults = categories;
            if (includeCounts === 'true') {
                const catIds = categories.map((c) => c._id);
                const itemCountsAgg = await foodItem_model_1.default.aggregate([
                    { $match: { category: { $in: catIds } } },
                    { $group: { _id: '$category', count: { $sum: 1 }, activeCount: { $sum: { $cond: ['$isAvailable', 1, 0] } } } },
                ]);
                const itemCountMap = new Map(itemCountsAgg.map((a) => [a._id.toString(), a]));
                // For outlets: count by categoryCode or cuisine or direct association
                const restaurantsAgg = await restaurant_model_1.default.aggregate([
                    { $group: { _id: '$outletType', count: { $sum: 1 } } },
                ]);
                const outletTypeMap = new Map(restaurantsAgg.map((r) => [(r._id || '').toLowerCase(), r.count]));
                categoryResults = categories.map((cat) => {
                    const catObj = cat.toObject();
                    const itemData = itemCountMap.get(cat._id.toString());
                    const catNameLower = (cat.name || '').toLowerCase();
                    const outletCount = outletTypeMap.get(catNameLower) || 0;
                    return {
                        ...catObj,
                        itemCount: itemData?.count || 0,
                        activeItemCount: itemData?.activeCount || 0,
                        outletCount,
                    };
                });
            }
            res.status(200).json({
                status: 'success',
                results: categoryResults.length,
                data: {
                    categories: categoryResults,
                },
            });
        });
        /**
         * Get category by ID with its food items and restaurants
         */
        this.getCategoryById = (0, catchAsync_1.catchAsync)(async (req, res) => {
            let category = null;
            let categoryName = '';
            const rawId = req.params.id;
            const idStr = Array.isArray(rawId) ? String(rawId[0]) : String(rawId);
            if (mongoose_1.default.Types.ObjectId.isValid(idStr)) {
                category = await category_model_1.default.findById(idStr);
            }
            if (category) {
                categoryName = (category.name || '').trim();
            }
            else {
                categoryName = decodeURIComponent(idStr).trim();
                category = await category_model_1.default.findOne({
                    name: {
                        $regex: new RegExp(`^${categoryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                    },
                });
            }
            if (!category && !categoryName) {
                throw new appError_1.default('Category not found with that ID or name', 404);
            }
            const matchingCategories = await category_model_1.default.find({
                name: {
                    $regex: new RegExp(`^${categoryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                },
            });
            const categoryIds = matchingCategories.map((c) => c._id);
            const { country, countryCode } = (0, locationResolver_1.resolveRequestLocation)(req);
            const countryFilter = (0, locationResolver_1.buildCountryFilter)(country, countryCode);
            // Filter active restaurants in this country/location
            const activeRestFilter = { status: restaurant_model_1.RestaurantStatus.ACTIVE, ...countryFilter };
            const activeRestaurantsInCountry = await restaurant_model_1.default.find(activeRestFilter).select('_id');
            const activeRestIds = activeRestaurantsInCountry.map((r) => r._id);
            const foodItemQuery = {
                category: { $in: categoryIds },
                isAvailable: true,
            };
            if (country || countryCode) {
                foodItemQuery.restaurant = { $in: activeRestIds };
            }
            const foodItems = await foodItem_model_1.default.find(foodItemQuery)
                .populate('restaurant', 'name description images rating estimatedDeliveryTime deliveryFee address country countryCode')
                .populate('category', 'name image');
            const restaurantIds = new Set();
            const restaurantsList = [];
            for (const item of foodItems) {
                if (item.restaurant &&
                    typeof item.restaurant === 'object' &&
                    'name' in item.restaurant) {
                    const restId = item.restaurant._id?.toString();
                    if (restId && !restaurantIds.has(restId)) {
                        restaurantIds.add(restId);
                        restaurantsList.push(item.restaurant);
                    }
                }
            }
            const cuisineRestaurants = await restaurant_model_1.default.find({
                ...activeRestFilter,
                cuisine: { $regex: new RegExp((0, security_util_1.escapeRegex)(categoryName), 'i') },
            });
            for (const rest of cuisineRestaurants) {
                const restId = rest._id.toString();
                if (!restaurantIds.has(restId)) {
                    restaurantIds.add(restId);
                    restaurantsList.push(rest);
                }
            }
            res.status(200).json({
                status: 'success',
                data: {
                    category: category || { _id: idStr, name: categoryName },
                    foodItems,
                    items: foodItems,
                    restaurants: restaurantsList,
                },
            });
        });
        /**
         * Create a category
         */
        this.createCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const user = req.user;
            let targetRestaurantId = req.body.restaurant;
            // Enforce outlet scope for Vendors
            if (user && user.role === user_model_1.UserRole.VENDOR) {
                if (!targetRestaurantId) {
                    const vendorRest = await restaurant_model_1.default.findOne({ owner: user._id });
                    if (vendorRest) {
                        targetRestaurantId = vendorRest._id;
                    }
                }
                req.body.restaurant = targetRestaurantId;
                req.body.isGlobal = false;
            }
            const { name, restaurant, systemCode, parentId, sellingModel } = req.body;
            if (systemCode) {
                req.body.systemCode = String(systemCode).trim().toUpperCase();
                const existingCode = await category_model_1.default.findOne({ systemCode: req.body.systemCode });
                if (existingCode) {
                    throw new appError_1.default(`Permanent category code "${req.body.systemCode}" already exists.`, 409);
                }
            }
            if (name) {
                const trimmedName = String(name).trim();
                const existingQuery = {
                    name: {
                        $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                    },
                };
                if (parentId) {
                    existingQuery.parentId = parentId;
                }
                else {
                    existingQuery.$or = [
                        { parentId: { $exists: false } },
                        { parentId: null },
                    ];
                }
                if (restaurant) {
                    existingQuery.restaurant = restaurant;
                }
                else {
                    const restCondition = [
                        { restaurant: { $exists: false } },
                        { restaurant: null },
                    ];
                    if (existingQuery.$or) {
                        existingQuery.$and = [
                            { $or: existingQuery.$or },
                            { $or: restCondition },
                        ];
                        delete existingQuery.$or;
                    }
                    else {
                        existingQuery.$or = restCondition;
                    }
                }
                const existing = await category_model_1.default.findOne(existingQuery);
                if (existing) {
                    throw new appError_1.default(`Category "${trimmedName}" already exists. Please use a different name or edit your category.`, 409);
                }
            }
            // Check if an image was uploaded via multer (now Cloudinary URL is in req.file.path)
            if (req.file) {
                req.body.image = req.file.path;
            }
            const category = await category_model_1.default.create(req.body);
            res.status(201).json({
                status: 'success',
                data: {
                    category,
                },
            });
        });
        /**
         * Update a category
         */
        this.updateCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const targetCategory = await category_model_1.default.findById(req.params.id);
            if (!targetCategory) {
                throw new appError_1.default('Category not found with that ID', 404);
            }
            const user = req.user;
            if (user && user.role === user_model_1.UserRole.VENDOR) {
                const vendorRest = await restaurant_model_1.default.findOne({ owner: user._id });
                const vendorRestId = vendorRest?._id?.toString();
                const catRestId = targetCategory.restaurant?.toString();
                if (targetCategory.isGlobal || !catRestId || catRestId !== vendorRestId) {
                    throw new appError_1.default('You do not have permission to edit this category. Vendors can only edit categories created by their outlet.', 403);
                }
                // Prevent vendor from altering ownership or converting to global
                delete req.body.isGlobal;
                delete req.body.restaurant;
                delete req.body.isSystemPermanent;
            }
            // Permanent System Category Lock: prevent modifying systemCode or sellingModel
            if (targetCategory.isSystemPermanent) {
                if (req.body.systemCode && req.body.systemCode !== targetCategory.systemCode) {
                    throw new appError_1.default('System code of permanent categories cannot be altered.', 400);
                }
                if (req.body.sellingModel && req.body.sellingModel !== targetCategory.sellingModel) {
                    throw new appError_1.default('Selling model of permanent categories cannot be altered.', 400);
                }
                delete req.body.systemCode;
                delete req.body.sellingModel;
                delete req.body.isSystemPermanent;
            }
            if (req.body.name) {
                const trimmedName = String(req.body.name).trim();
                const restId = req.body.restaurant || targetCategory.restaurant;
                const parentId = req.body.parentId !== undefined ? req.body.parentId : targetCategory.parentId;
                const existingQuery = {
                    _id: { $ne: req.params.id },
                    name: {
                        $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                    },
                };
                if (parentId) {
                    existingQuery.parentId = parentId;
                }
                else {
                    existingQuery.$or = [
                        { parentId: { $exists: false } },
                        { parentId: null },
                    ];
                }
                if (restId) {
                    existingQuery.restaurant = restId;
                }
                else {
                    const restCondition = [
                        { restaurant: { $exists: false } },
                        { restaurant: null },
                    ];
                    if (existingQuery.$or) {
                        existingQuery.$and = [
                            { $or: existingQuery.$or },
                            { $or: restCondition },
                        ];
                        delete existingQuery.$or;
                    }
                    else {
                        existingQuery.$or = restCondition;
                    }
                }
                const existing = await category_model_1.default.findOne(existingQuery);
                if (existing) {
                    throw new appError_1.default(`Category "${trimmedName}" already exists. Please use a different name.`, 409);
                }
            }
            // Check if an image was uploaded via multer (now Cloudinary URL is in req.file.path)
            if (req.file) {
                req.body.image = req.file.path;
            }
            const category = await category_model_1.default.findByIdAndUpdate(req.params.id, req.body, {
                returnDocument: 'after',
                runValidators: true,
            });
            if (!category) {
                throw new appError_1.default('Category not found with that ID', 404);
            }
            res.status(200).json({
                status: 'success',
                data: {
                    category,
                },
            });
        });
        /**
         * Delete a category
         */
        this.deleteCategory = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const targetCategory = await category_model_1.default.findById(req.params.id);
            if (!targetCategory) {
                throw new appError_1.default('Category not found with that ID', 404);
            }
            if (targetCategory.isSystemPermanent) {
                throw new appError_1.default('Permanent system categories cannot be deleted. You can deactivate them instead.', 400);
            }
            // Block deletion if any items are assigned to this category
            const itemsCount = await foodItem_model_1.default.countDocuments({ category: req.params.id });
            if (itemsCount > 0) {
                throw new appError_1.default(`Category cannot be deleted because it is assigned to ${itemsCount} menu or retail item(s). Please deactivate or reassign them first.`, 400);
            }
            // Block deletion if any subcategories are linked
            const subCatsCount = await category_model_1.default.countDocuments({ parentId: req.params.id });
            if (subCatsCount > 0) {
                throw new appError_1.default(`Category cannot be deleted because it has ${subCatsCount} child subcategories. Please reassign or delete subcategories first.`, 400);
            }
            const user = req.user;
            if (user && user.role === user_model_1.UserRole.VENDOR) {
                const vendorRest = await restaurant_model_1.default.findOne({ owner: user._id });
                const vendorRestId = vendorRest?._id?.toString();
                const catRestId = targetCategory.restaurant?.toString();
                if (targetCategory.isGlobal || !catRestId || catRestId !== vendorRestId) {
                    throw new appError_1.default('You do not have permission to delete this category. Vendors can only delete categories created by their outlet.', 403);
                }
            }
            await category_model_1.default.findByIdAndDelete(req.params.id);
            res.status(204).json({
                status: 'success',
                data: null,
            });
        });
        /**
         * Reorder categories in bulk (Admin only)
         * Receives ordered list of category IDs: { orderedIds: string[] }
         */
        this.reorderCategories = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { orderedIds } = req.body;
            if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
                throw new appError_1.default('Please provide an array of ordered category IDs.', 400);
            }
            const bulkOps = orderedIds.map((id, index) => ({
                updateOne: {
                    filter: { _id: new mongoose_1.default.Types.ObjectId(id) },
                    update: { $set: { order: index, sortOrder: index } },
                },
            }));
            await category_model_1.default.bulkWrite(bulkOps);
            res.status(200).json({
                status: 'success',
                message: 'Categories reordered successfully.',
            });
        });
    }
}
exports.default = new CategoryController();
