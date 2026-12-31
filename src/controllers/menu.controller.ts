import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import menuService from '../services/menu.service';
import restaurantService, { syncRestaurantPromoStatus } from '../services/restaurant.service';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';
import FoodItem from '../models/foodItem.model';
import Category from '../models/category.model';
import Restaurant, { RestaurantStatus } from '../models/restaurant.model';
import { resolveRequestLocation, buildCountryFilter } from '../utils/locationResolver';
import { processBase64Image } from '../utils/upload';
import { escapeRegex } from '../utils/security.util';

const categorySchema = z.object({
  name: z.string().min(1, 'Category name is required'),
  description: z.string().optional(),
  order: z.number().optional(),
});

const foodItemSchema = z.object({
  name: z.string().min(1, 'Food item name is required'),
  description: z.string().optional(),
  price: z.coerce.number().positive('Price must be positive'),
  category: z.string().min(1, 'Category ID is required'),
  image: z.string().optional(),
  isVegetarian: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  isVegan: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  isSpicy: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  spiceLevel: z.coerce.number().min(0).max(3).optional(),
  isGlutenFree: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  isHalal: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  isAvailable: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  isCombo: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  comboRequired: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  comboOptions: z.union([
    z.array(z.object({
      name: z.string(),
      price: z.coerce.number(),
      description: z.string().optional(),
      image: z.string().optional(),
    })),
    z.string().transform(val => {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
      return [];
    })
  ]).optional(),
  optionGroups: z.union([
    z.array(z.object({
      name: z.string().min(1, 'Option group name is required'),
      required: z.boolean().default(false),
      selectionType: z.enum(['single', 'multiple']).default('single'),
      minSelections: z.coerce.number().optional().default(0),
      maxSelections: z.coerce.number().optional(),
      options: z.array(z.object({
        name: z.string().min(1, 'Option name is required'),
        price: z.coerce.number().default(0),
        description: z.string().optional(),
        image: z.string().optional(),
        isDefault: z.boolean().optional().default(false),
      })).default([]),
    })),
    z.string().transform(val => {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
      return [];
    })
  ]).optional(),
  calories: z.coerce.number().optional(),
  preparationTime: z.coerce.number().optional(),
  prepTime: z.coerce.number().optional(),
  originalPrice: z.coerce.number().optional().nullable(),
  discountPercentage: z.coerce.number().min(0).max(100).optional(),
  sellingModel: z.enum(['FOOD_MENU', 'RETAIL_PRODUCT']).optional().default('FOOD_MENU'),
  sku: z.string().optional(),
  brand: z.string().optional(),
  variantName: z.string().optional(),
  stockQuantity: z.coerce.number().optional().default(100),
  inStock: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional().default(true),
  salePrice: z.coerce.number().optional().nullable(),
  saleStartDate: z.coerce.date().optional().nullable(),
  saleEndDate: z.coerce.date().optional().nullable(),
  removals: z.union([
    z.array(z.object({
      name: z.string().min(1, 'Removal name is required'),
      price: z.coerce.number().optional().default(0),
    })),
    z.string().transform(val => {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) {
          return parsed.map((item: any) => typeof item === 'string' ? { name: item, price: 0 } : item);
        }
      } catch {}
      return val.split(',').map(s => ({ name: s.trim(), price: 0 })).filter(x => Boolean(x.name));
    })
  ]).optional(),
  isChefSpecial: z.union([z.boolean(), z.enum(['true', 'false', '']).transform(val => val === 'true')]).optional(),
  chefMealType: z.string().optional(),
  allergens: z.union([
    z.array(z.string()),
    z.string().transform(val => {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
      return val.split(',').map(s => s.trim()).filter(Boolean);
    })
  ]).optional(),
});

class MenuController {
  private async checkRestaurantOwnership(restaurantId: string, userId: any, userRole: string, userRestaurantId?: any) {
    const restaurant = await restaurantService.getRestaurantById(restaurantId);
    if (!restaurant) {
      throw new AppError('Restaurant not found', 404);
    }
    const ownerId = (restaurant.owner?._id || restaurant.owner?.id || restaurant.owner)?.toString();
    const currentUserId = userId?.toString();
    const matchesOwner = Boolean(ownerId && currentUserId && ownerId === currentUserId);
    const matchesRestaurantId = Boolean(
      userRestaurantId &&
      (userRestaurantId.toString() === restaurantId.toString() ||
       userRestaurantId.toString() === restaurant._id?.toString())
    );
    const isOwner = matchesOwner || matchesRestaurantId;
    if (!isOwner && userRole !== 'admin') {
      throw new AppError('You do not have permission to manage this menu', 403);
    }
  }

  // Category Controllers
  public createCategory = catchAsync(async (req: any, res: Response) => {
    const { restaurantId } = req.params;
    await this.checkRestaurantOwnership(restaurantId as string, req.user._id, req.user.role, req.user.restaurantId);

    const validatedData = categorySchema.safeParse(req.body);
    if (!validatedData.success) {
      throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
    }

    const category = await menuService.createCategory({
      ...req.body,
      restaurant: restaurantId as any,
    });

    res.status(201).json({
      status: 'success',
      data: { category },
    });
  });

  public getMenu = catchAsync(async (req: Request, res: Response) => {
    const { restaurantId } = req.params;
    const menu = await menuService.getFullMenu(restaurantId as string);

    // Direct flat list of all food items belonging to this restaurant
    const items = await FoodItem.find({ restaurant: restaurantId })
      .populate('category', 'name image description');

    res.status(200).json({
      status: 'success',
      data: {
        menu,
        categories: menu,
        items,
      },
    });
  });

  public getAllFoodItems = catchAsync(async (req: Request, res: Response) => {
    const { category, restaurant, search, isAvailable } = req.query;
    // Products hidden by the seller or by the subscription listing allowance are
    // not shown on the storefront, but remain in the seller's dashboard.
    const query: any = { isAvailable: isAvailable !== 'false', isListed: { $ne: false } };

    if (restaurant) {
      query.restaurant = restaurant;
    } else {
      const { country, countryCode } = resolveRequestLocation(req);
      if (country || countryCode) {
        const countryFilter = buildCountryFilter(country, countryCode);
        const restIds = await Restaurant.find({
          status: RestaurantStatus.ACTIVE,
          ...countryFilter,
        }).distinct('_id');
        query.restaurant = { $in: restIds };
      }
    }

    if (category) {
      const catVal = String(category).trim();
      let matchedIds: any[] = [];
      if (catVal.match(/^[0-9a-fA-F]{24}$/)) {
        matchedIds.push(catVal);
        const catObj = await Category.findById(catVal);
        if (catObj && catObj.name) {
          const sames = await Category.find({
            name: {
              $regex: new RegExp(
                `^${catObj.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
                'i'
              ),
            },
          });
          matchedIds.push(...sames.map((s) => s._id));
        }
      } else {
        const sames = await Category.find({
          name: {
            $regex: new RegExp(
              `^${catVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
              'i'
            ),
          },
        });
        matchedIds.push(...sames.map((s) => s._id));
      }
      if (matchedIds.length > 0) {
        query.category = { $in: matchedIds };
      }
    }

    if (search) {
      query.name = { $regex: new RegExp(escapeRegex(String(search).trim().slice(0, 100)), 'i') };
    }

    const foodItems = await FoodItem.find(query)
      .populate(
        'restaurant',
        'name description images rating estimatedDeliveryTime deliveryFee address country countryCode'
      )
      .populate('category', 'name image');

    res.status(200).json({
      status: 'success',
      results: foodItems.length,
      data: {
        foodItems,
        items: foodItems,
      },
    });
  });

  // Food Item Controllers
  public addFoodItem = catchAsync(async (req: any, res: Response) => {
    const { restaurantId } = req.params;
    await this.checkRestaurantOwnership(restaurantId as string, req.user._id, req.user.role, req.user.restaurantId);

    const validatedData = foodItemSchema.safeParse(req.body);
    if (!validatedData.success) {
      throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
    }

    if (validatedData.data.salePrice !== undefined && validatedData.data.salePrice !== null) {
      if (validatedData.data.salePrice <= 0) {
        throw new AppError('Sale Price must be greater than zero', 400);
      }
      if (validatedData.data.salePrice >= validatedData.data.price) {
        throw new AppError('Sale Price must be lower than Product Price', 400);
      }
    }

    let finalImage = req.file?.path || validatedData.data.image || req.body?.image || 'default-food.png';
    if (finalImage && typeof finalImage === 'string' && finalImage.startsWith('data:image')) {
      finalImage = await processBase64Image(finalImage, req);
    }

    const foodItemData: any = {
      ...validatedData.data,
      category: validatedData.data.category as any,
      restaurant: restaurantId as any,
      image: finalImage,
      preparationTime: validatedData.data.preparationTime || validatedData.data.prepTime || 20,
    };

    if (foodItemData.comboOptions && Array.isArray(foodItemData.comboOptions)) {
      foodItemData.comboOptions = await Promise.all(
        foodItemData.comboOptions
          .filter((opt: any) => opt && opt.name && String(opt.name).trim() !== '')
          .map(async (opt: any) => ({
            ...opt,
            name: String(opt.name).trim(),
            price: !isNaN(parseFloat(opt.price)) ? parseFloat(opt.price) : 0,
            image: opt.image ? await processBase64Image(opt.image, req) : undefined,
          }))
      );
      if (foodItemData.comboOptions.length > 0) {
        foodItemData.isCombo = true;
      }
    }

    const foodItem = await menuService.addFoodItem(foodItemData);
    syncRestaurantPromoStatus(restaurantId as string).catch(() => {});

    res.status(201).json({
      status: 'success',
      data: { foodItem },
    });
  });

  public updateFoodItem = catchAsync(async (req: any, res: Response) => {
    const { restaurantId, id } = req.params;
    await this.checkRestaurantOwnership(restaurantId as string, req.user._id, req.user.role, req.user.restaurantId);

    const existingItem = await FoodItem.findById(id);
    if (!existingItem) {
      throw new AppError('Food item not found', 404);
    }
    if (existingItem.restaurant.toString() !== String(restaurantId)) {
      throw new AppError('Food item does not belong to this restaurant', 403);
    }

    const updateData: any = { ...req.body };

    const effectivePrice = updateData.price !== undefined ? Number(updateData.price) : existingItem.price;
    if (updateData.salePrice !== undefined && updateData.salePrice !== null && updateData.salePrice !== '') {
      const saleVal = Number(updateData.salePrice);
      if (saleVal <= 0) {
        throw new AppError('Sale Price must be greater than zero', 400);
      }
      if (saleVal >= effectivePrice) {
        throw new AppError('Sale Price must be lower than Product Price', 400);
      }
      updateData.salePrice = saleVal;
    } else if (updateData.salePrice === '' || updateData.salePrice === null) {
      updateData.salePrice = null;
    }
    if (req.file?.path) {
      updateData.image = req.file.path;
    } else if (updateData.image && typeof updateData.image === 'string' && updateData.image.startsWith('data:image')) {
      updateData.image = await processBase64Image(updateData.image, req);
    }
    if (updateData.prepTime && !updateData.preparationTime) {
      updateData.preparationTime = Number(updateData.prepTime);
    }
    if (updateData.calories !== undefined) {
      updateData.calories = Number(updateData.calories) || undefined;
    }
    if (updateData.originalPrice !== undefined) {
      updateData.originalPrice = updateData.originalPrice === '' || updateData.originalPrice === null ? null : Number(updateData.originalPrice);
    }
    if (updateData.discountPercentage !== undefined) {
      updateData.discountPercentage = updateData.discountPercentage === '' ? 0 : Number(updateData.discountPercentage);
    }
    if (updateData.isCombo !== undefined) {
      updateData.isCombo = updateData.isCombo === true || updateData.isCombo === 'true';
    }
    if (updateData.comboRequired !== undefined) {
      updateData.comboRequired = updateData.comboRequired === true || updateData.comboRequired === 'true';
    }
    if (typeof updateData.comboOptions === 'string') {
      try {
        updateData.comboOptions = JSON.parse(updateData.comboOptions);
      } catch {
        updateData.comboOptions = [];
      }
    }
    if (Array.isArray(updateData.comboOptions)) {
      updateData.comboOptions = await Promise.all(
        updateData.comboOptions
          .filter((opt: any) => opt && opt.name && String(opt.name).trim() !== '')
          .map(async (opt: any) => ({
            ...opt,
            name: String(opt.name).trim(),
            price: !isNaN(parseFloat(opt.price)) ? parseFloat(opt.price) : 0,
            image: opt.image ? await processBase64Image(opt.image, req) : undefined,
          }))
      );
      if (updateData.comboOptions.length > 0) {
        updateData.isCombo = true;
      }
    }
    if (typeof updateData.optionGroups === 'string') {
      try {
        updateData.optionGroups = JSON.parse(updateData.optionGroups);
      } catch {
        updateData.optionGroups = [];
      }
    }

    const foodItem = await menuService.updateFoodItem(id, updateData);

    if (!foodItem) {
      throw new AppError('Food item not found', 404);
    }

    syncRestaurantPromoStatus(restaurantId as string).catch(() => {});

    res.status(200).json({
      status: 'success',
      data: { foodItem },
    });
  });

  public deleteFoodItem = catchAsync(async (req: any, res: Response) => {
    const { restaurantId, id } = req.params;
    await this.checkRestaurantOwnership(restaurantId as string, req.user._id, req.user.role, req.user.restaurantId);

    const existingItem = await FoodItem.findById(id);
    if (!existingItem) {
      throw new AppError('Food item not found', 404);
    }
    if (existingItem.restaurant.toString() !== String(restaurantId)) {
      throw new AppError('Food item does not belong to this restaurant', 403);
    }

    await menuService.deleteFoodItem(id as string);
    syncRestaurantPromoStatus(restaurantId as string).catch(() => {});

    res.status(204).json({
      status: 'success',
      data: null,
    });
  });
}

export default new MenuController();
