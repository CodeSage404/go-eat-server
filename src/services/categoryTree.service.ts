import Category from '../models/category.model';
import CategoryTombstone from '../models/categoryTombstone.model';
import logger from '../utils/logger';

/**
 * Outlet verticals are the only permanent categories on the platform.
 * They describe WHAT KIND OF BUSINESS a partner runs (Restaurant, Grocery...).
 *
 * Menu sections (Starters, Drinks, Soups, ...) are NOT presets. Partners type
 * their own sections and items, so nothing menu-related is seeded here.
 */
export const PERMANENT_CATEGORIES = [
  {
    name: 'Restaurant',
    systemCode: 'RESTAURANT',
    sellingModel: 'FOOD_MENU' as const,
    order: 1,
    sortOrder: 1,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Freshly prepared meals, dine-in and takeaway delicacies',
    icon: 'restaurant-category',
    image: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Grocery',
    systemCode: 'GROCERY',
    sellingModel: 'RETAIL_PRODUCT' as const,
    order: 2,
    sortOrder: 2,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Everyday fresh groceries, pantry staples and household essentials',
    icon: 'groceries-category',
    image: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Convenience',
    systemCode: 'CONVENIENCE',
    sellingModel: 'RETAIL_PRODUCT' as const,
    order: 3,
    sortOrder: 3,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Quick snacks, drinks, emergency supplies and everyday essentials',
    icon: 'convenience-category',
    image: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Specialty Store',
    systemCode: 'SPECIALTY_STORE',
    sellingModel: 'RETAIL_PRODUCT' as const,
    order: 4,
    sortOrder: 4,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Curated wellness, pet and floral boutiques',
    icon: 'specialty-category',
    image: 'https://images.unsplash.com/photo-1527061011665-3652c757a4d4?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Smokey-Wheels',
    systemCode: 'SMOKEY_WHEELS',
    sellingModel: 'FOOD_MENU' as const,
    order: 5,
    sortOrder: 5,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Street-side grills, gourmet food trucks and mobile barbecue pits',
    icon: 'smokey-category',
    image: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Signature Chef',
    systemCode: 'SIGNATURE_CHEF',
    sellingModel: 'FOOD_MENU' as const,
    order: 6,
    sortOrder: 6,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Artisanal private chefs, bespoke meal creations and culinary masters',
    icon: 'chef-category',
    image: 'https://images.unsplash.com/photo-1577219491135-ce391730fb2c?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Home Chef',
    systemCode: 'HOME_CHEF',
    sellingModel: 'FOOD_MENU' as const,
    order: 7,
    sortOrder: 7,
    isSystemPermanent: true,
    isGlobal: true,
    categoryKind: 'OUTLET' as const,
    description: 'Home cooks selling freshly prepared meals from their own kitchen',
    icon: 'home-chef-category',
    image: 'https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=600&q=80',
  },
];

/**
 * Ensures the permanent outlet verticals exist and are locked in MongoDB.
 * Menu categories are never seeded — partners create them themselves.
 */
export async function syncPermanentCategoryTree(): Promise<void> {
  try {
    // Admins may delete an outlet type from the Categories page. Those deletions
    // are recorded as tombstones and must survive a restart.
    const tombstones = await CategoryTombstone.find().select('systemCode');
    const deletedCodes = new Set(tombstones.map((t) => t.systemCode));

    // New permanent categories go to the end. Existing categories keep the
    // display order that the admin saved, so reordering survives restarts.
    const lastCategory = await Category.findOne().sort({ order: -1, sortOrder: -1 }).select('order sortOrder');
    let nextOrder = Math.max(Number(lastCategory?.order ?? 0), Number(lastCategory?.sortOrder ?? 0)) + 1;
    if (!lastCategory) nextOrder = 1;

    for (const catDef of PERMANENT_CATEGORIES) {
      if (deletedCodes.has(catDef.systemCode)) continue;

      const existing = await Category.findOne({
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
        if (!existing.description) existing.description = catDef.description;
        if (!existing.image) existing.image = catDef.image;
        if (!existing.icon) existing.icon = catDef.icon;
        await existing.save();
      } else {
        await Category.create({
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

    logger.info('✅ Verified permanent outlet types (restaurant, grocery, convenience, specialty, smokey wheels, signature chef).');
  } catch (err: any) {
    logger.warn('Failed to sync permanent outlet types:', err.message);
  }
}
