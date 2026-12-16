"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PERMANENT_CATEGORIES = void 0;
exports.syncPermanentCategoryTree = syncPermanentCategoryTree;
const category_model_1 = __importDefault(require("../models/category.model"));
const categoryTombstone_model_1 = __importDefault(require("../models/categoryTombstone.model"));
const logger_1 = __importDefault(require("../utils/logger"));
/**
 * Outlet verticals are the only permanent categories on the platform.
 * They describe WHAT KIND OF BUSINESS a partner runs (Restaurant, Grocery...).
 *
 * Menu sections (Starters, Drinks, Soups, ...) are NOT presets. Partners type
 * their own sections and items, so nothing menu-related is seeded here.
 */
exports.PERMANENT_CATEGORIES = [
    {
        name: 'Restaurant',
        systemCode: 'RESTAURANT',
        sellingModel: 'FOOD_MENU',
        order: 1,
        sortOrder: 1,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Freshly prepared meals, dine-in and takeaway delicacies',
        icon: 'restaurant-category',
        image: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Grocery',
        systemCode: 'GROCERY',
        sellingModel: 'RETAIL_PRODUCT',
        order: 2,
        sortOrder: 2,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Everyday fresh groceries, pantry staples and household essentials',
        icon: 'groceries-category',
        image: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Convenience',
        systemCode: 'CONVENIENCE',
        sellingModel: 'RETAIL_PRODUCT',
        order: 3,
        sortOrder: 3,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Quick snacks, drinks, emergency supplies and everyday essentials',
        icon: 'convenience-category',
        image: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Specialty Store',
        systemCode: 'SPECIALTY_STORE',
        sellingModel: 'RETAIL_PRODUCT',
        order: 4,
        sortOrder: 4,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Curated wellness, pet and floral boutiques',
        icon: 'specialty-category',
        image: 'https://images.unsplash.com/photo-1527061011665-3652c757a4d4?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Smokey-Wheels',
        systemCode: 'SMOKEY_WHEELS',
        sellingModel: 'FOOD_MENU',
        order: 5,
        sortOrder: 5,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Street-side grills, gourmet food trucks and mobile barbecue pits',
        icon: 'smokey-category',
        image: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Signature Chef',
        systemCode: 'SIGNATURE_CHEF',
        sellingModel: 'FOOD_MENU',
        order: 6,
        sortOrder: 6,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Artisanal private chefs, bespoke meal creations and culinary masters',
        icon: 'chef-category',
        image: 'https://images.unsplash.com/photo-1577219491135-ce391730fb2c?auto=format&fit=crop&w=600&q=80',
    },
    {
        name: 'Home Chef',
        systemCode: 'HOME_CHEF',
        sellingModel: 'FOOD_MENU',
        order: 7,
        sortOrder: 7,
        isSystemPermanent: true,
        isGlobal: true,
        categoryKind: 'OUTLET',
        description: 'Home cooks selling freshly prepared meals from their own kitchen',
        icon: 'home-chef-category',
        image: 'https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=600&q=80',
    },
];
/**
 * Ensures the permanent outlet verticals exist and are locked in MongoDB.
 * Menu categories are never seeded — partners create them themselves.
 */
async function syncPermanentCategoryTree() {
    try {
        // Admins may delete an outlet type from the Categories page. Those deletions
        // are recorded as tombstones and must survive a restart.
        const tombstones = await categoryTombstone_model_1.default.find().select('systemCode');
        const deletedCodes = new Set(tombstones.map((t) => t.systemCode));
        // New permanent categories go to the end. Existing categories keep the
        // display order that the admin saved, so reordering survives restarts.
        const lastCategory = await category_model_1.default.findOne().sort({ order: -1, sortOrder: -1 }).select('order sortOrder');
        let nextOrder = Math.max(Number(lastCategory?.order ?? 0), Number(lastCategory?.sortOrder ?? 0)) + 1;
        if (!lastCategory)
            nextOrder = 1;
        for (const catDef of exports.PERMANENT_CATEGORIES) {
            if (deletedCodes.has(catDef.systemCode))
                continue;
            const existing = await category_model_1.default.findOne({
                $or: [
                    { systemCode: catDef.systemCode },
                    { name: { $regex: new RegExp(`^${catDef.name}$`, 'i') }, isGlobal: true },
                ],
            });
            if (existing) {
                existing.systemCode = catDef.systemCode;
                existing.sellingModel = catDef.sellingModel;
                existing.isSystemPermanent = true;
                existing.categoryKind = 'OUTLET';
                if (!existing.description)
                    existing.description = catDef.description;
                if (!existing.image)
                    existing.image = catDef.image;
                if (!existing.icon)
                    existing.icon = catDef.icon;
                await existing.save();
            }
            else {
                await category_model_1.default.create({
                    name: catDef.name,
                    systemCode: catDef.systemCode,
                    sellingModel: catDef.sellingModel,
                    order: nextOrder,
                    sortOrder: nextOrder,
                    isSystemPermanent: true,
                    isGlobal: true,
                    isActive: true,
                    categoryKind: 'OUTLET',
                    description: catDef.description,
                    icon: catDef.icon,
                    image: catDef.image,
                });
                nextOrder += 1;
            }
        }
        logger_1.default.info('✅ Verified permanent outlet types (restaurant, grocery, convenience, specialty, smokey wheels, signature chef).');
    }
    catch (err) {
        logger_1.default.warn('Failed to sync permanent outlet types:', err.message);
    }
}
