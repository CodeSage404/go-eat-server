import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import restaurantService from '../services/restaurant.service';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';
import Restaurant, { RestaurantStatus } from '../models/restaurant.model';
import PartnerApplication from '../models/partnerApplication.model';
import { resolveRequestLocation } from '../utils/locationResolver';

const daySchedule = z
  .object({
    isOpen: z.boolean().default(true),
    open: z.string().optional(),
    close: z.string().optional(),
    openTime: z.string().optional(),
    closeTime: z.string().optional(),
  })
  .transform((d) => ({
    isOpen: d.isOpen,
    open: d.open || d.openTime || '09:00',
    close: d.close || d.closeTime || '22:00',
  }));

const openingHoursSchema = z.object({
  Monday: daySchedule,
  Tuesday: daySchedule,
  Wednesday: daySchedule,
  Thursday: daySchedule,
  Friday: daySchedule,
  Saturday: daySchedule,
  Sunday: daySchedule,
});

const restaurantSchema = z.object({
  name: z.string().min(2, 'Name is too short'),
  description: z.string().min(10, 'Description is too short'),
  address: z.object({
    street: z.string(),
    city: z.string(),
    state: z.string(),
    zipCode: z.string(),
  }),
  location: z.object({
    type: z.literal('Point'),
    coordinates: z.tuple([z.number(), z.number()]), // [lng, lat]
  }),
  cuisine: z.array(z.string()).optional(),
  isSponsored: z.boolean().optional(),
  isTopSpot: z.boolean().optional(),
  openingHours: openingHoursSchema,
});

const vendorUpdateRestaurantSchema = z.object({
  name: z.string().min(2, 'Name is too short').optional(),
  description: z.string().min(10, 'Description is too short').optional(),
  address: z.object({
    street: z.string(),
    city: z.string(),
    state: z.string(),
    zipCode: z.string(),
  }).optional(),
  location: z.object({
    type: z.literal('Point'),
    coordinates: z.tuple([z.number(), z.number()]), 
  }).optional(),
  cuisine: z.array(z.string()).optional(),
  openingHours: openingHoursSchema.optional(),
  images: z.object({
    logo: z.string().optional(),
    cover: z.string().optional(),
  }).optional(),
  businessPhone: z.string().optional(),
  phone: z.string().optional(),
  phoneNumber: z.string().optional(),
  phoneContact: z.string().optional(),
  businessEmail: z.string().email().optional(),
  businessWebsite: z.string().optional(),
  tradingName: z.string().optional(),
  businessCategory: z.string().optional(),
  bankDetails: z.object({
    bankName: z.string().optional(),
    accountNumber: z.string().optional(),
    accountName: z.string().optional(),
  }).optional(),
  autoAcceptOrders: z.boolean().optional(),
  orderAlerts: z.boolean().optional(),
  isSelfPickup: z.boolean().optional(),
  specialDays: z.array(z.object({
    name: z.string(),
    date: z.string(),
    description: z.string().optional(),
    isClosed: z.boolean(),
    open: z.string().optional(),
    close: z.string().optional(),
  })).optional(),
  hasPromo: z.boolean().optional(),
  acceptsPromos: z.boolean().optional(),
  promoText: z.string().optional(),
  allowStampCards: z.boolean().optional(),
  allowFreeGift: z.boolean().optional(),
  promos: z.array(z.any()).optional(),
  isSignatureChef: z.boolean().optional(),
  chefProfile: z.object({
    bio: z.string().optional(),
    culinaryBackground: z.string().optional(),
    specialties: z.array(z.string()).optional(),
    minimumLeadTimeHours: z.number().optional(),
    profilePhoto: z.string().optional(),
    bannerImage: z.string().optional(),
  }).optional(),
  buildYourOwnMealEnabled: z.boolean().optional(),
  availableBases: z.array(z.object({
    name: z.string(),
    price: z.number(),
  })).optional(),
  ingredients: z.array(z.object({
    name: z.string(),
    category: z.enum(['protein', 'side', 'sauce', 'extra']),
    price: z.number(),
  })).optional(),
});

class RestaurantController {
  /**
   * Create a new restaurant (For Vendors)
   */
  public createRestaurant = catchAsync(async (req: any, res: Response) => {
    const validatedData = restaurantSchema.safeParse(req.body);
    if (!validatedData.success) {
      throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
    }

    const restaurant = await restaurantService.createRestaurant({
      ...validatedData.data,
      owner: req.user._id, // Assuming req.user is populated by auth middleware
      status: RestaurantStatus.PENDING,
      isVerified: false,
      isFoundingPartner: false,
      subscriptionPlan: 'payg',
    } as any);

    res.status(201).json({
      status: 'success',
      data: { restaurant },
    });
  });

  /**
   * Get all active restaurants with optional filters
   */
  public getAllRestaurants = catchAsync(async (req: Request, res: Response) => {
    const { cuisine, search, dist, isTopSpot, tags, sort, shuffle } = req.query;
    const { country, countryCode, lat, lng } = resolveRequestLocation(req);

    let restaurants;

    if (lat !== undefined && lng !== undefined) {
      // Find nearby if lat/lng are provided, filtered by country/countryCode if detected.
      // Automatically shuffle nearby outlets for fair exposure across user sessions unless explicitly disabled.
      const shouldShuffle = shuffle !== undefined 
        ? (shuffle === 'true' || shuffle === '1') 
        : true;

      restaurants = await restaurantService.findNearbyRestaurants(
        lng,
        lat,
        dist ? parseInt(dist as string) : 10000,
        { country, countryCode },
        { 
          sort: sort as string,
          shuffle: shouldShuffle 
        }
      );

      // If no outlets found within the strict distance radius, gracefully fallback to country-level outlets
      if (!restaurants || restaurants.length === 0) {
        restaurants = await restaurantService.getAllRestaurants({ 
          cuisine, 
          search, 
          isTopSpot: isTopSpot === 'true',
          tags: tags ? (Array.isArray(tags) ? tags : [tags]) : undefined,
          sort: sort as string,
          country,
          countryCode,
          shuffle: shouldShuffle
        });
      }
    } else {
      restaurants = await restaurantService.getAllRestaurants({ 
        cuisine, 
        search, 
        isTopSpot: isTopSpot === 'true',
        tags: tags ? (Array.isArray(tags) ? tags : [tags]) : undefined,
        sort: sort as string,
        country,
        countryCode,
        shuffle: shuffle === 'true' || shuffle === '1'
      });
    }

    res.status(200).json({
      status: 'success',
      results: restaurants.length,
      data: { restaurants },
    });
  });

  /**
   * Get a single restaurant by ID
   */
  public getRestaurantById = catchAsync(async (req: Request, res: Response) => {
    const restaurant = await restaurantService.getRestaurantById(req.params.id as string);

    if (!restaurant) {
      throw new AppError('No restaurant found with that ID', 404);
    }

    res.status(200).json({
      status: 'success',
      data: { restaurant },
    });
  });

  /**
   * Get logged in vendor's restaurant
   */
  public getMyRestaurant = catchAsync(async (req: any, res: Response) => {
    let restaurant = await Restaurant.findOne({ owner: req.user._id }).populate('owner', 'name email profileImage phoneNumber phone');

    if (!restaurant && req.user.restaurantId) {
      restaurant = await Restaurant.findById(req.user.restaurantId).populate('owner', 'name email profileImage phoneNumber phone');
      if (restaurant && !restaurant.owner) {
        restaurant.owner = req.user._id;
        await restaurant.save();
      }
    }

    if (!restaurant) {
      throw new AppError('No restaurant profile found for this user', 404);
    }

    res.status(200).json({
      status: 'success',
      data: { restaurant },
    });
  });

  /**
   * Update logged in vendor's restaurant
   */
  public updateMyRestaurant = catchAsync(async (req: any, res: Response) => {
    let restaurant = await Restaurant.findOne({ owner: req.user._id });

    if (!restaurant && req.user.restaurantId) {
      restaurant = await Restaurant.findById(req.user.restaurantId);
      if (restaurant && !restaurant.owner) {
        restaurant.owner = req.user._id;
        await restaurant.save();
      }
    }

    if (!restaurant) {
      throw new AppError('No restaurant profile found for this user', 404);
    }

    const validatedData = vendorUpdateRestaurantSchema.safeParse(req.body);
    if (!validatedData.success) {
      throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
    }

    // validatedData.data now only contains the fields allowed in vendorUpdateRestaurantSchema
    // all extra fields (like status, isTopSpot, popularityScore) have been stripped out.
    const updatePayload: any = { ...validatedData.data };

    // Prevent unverified partners from going live or enabling open hours before verification approval
    const wantsToOpen =
      updatePayload.isOpen === true ||
      (updatePayload.openingHours &&
        typeof updatePayload.openingHours === 'object' &&
        Object.values(updatePayload.openingHours).some((h: any) => h && h.isOpen === true));
    const isVerifiedPartner =
      restaurant.isVerified === true || restaurant.complianceStatus === 'approved';
    if (wantsToOpen && !isVerifiedPartner) {
      throw new AppError(
        'Please submit and verify your business documents before going live or accepting orders.',
        403
      );
    }
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const uploadedLogo = files?.logo?.[0]?.path;
    const uploadedCover = files?.cover?.[0]?.path;
    if (uploadedLogo || uploadedCover) {
      updatePayload.images = {
        ...(restaurant.images || {}),
        ...(updatePayload.images || {}),
        ...(uploadedLogo ? { logo: uploadedLogo } : {}),
        ...(uploadedCover ? { cover: uploadedCover } : {}),
      };
    }
    const phoneVal = updatePayload.businessPhone || updatePayload.phone || updatePayload.phoneNumber || updatePayload.phoneContact;
    if (phoneVal) {
      updatePayload.businessPhone = phoneVal;
      updatePayload.phone = phoneVal;
      updatePayload.phoneNumber = phoneVal;
      updatePayload.phoneContact = phoneVal;
    }

    const updatedRestaurant = await restaurantService.updateRestaurant(
      restaurant._id.toString(), 
      updatePayload
    );

    res.status(200).json({
      status: 'success',
      data: { restaurant: updatedRestaurant },
    });
  });

  /**
   * Get logged in vendor's verification status
   */
  public getMyVerificationStatus = catchAsync(async (req: any, res: Response) => {
    let restaurant = await Restaurant.findOne({ owner: req.user._id });

    if (!restaurant && req.user.restaurantId) {
      restaurant = await Restaurant.findById(req.user.restaurantId);
    }

    if (!restaurant) {
      throw new AppError('No restaurant profile found for this user', 404);
    }

    const docs = restaurant.verificationDocuments;
    const now = new Date();
    const expiredList: string[] = [];

    if (docs?.ninExpiryDate && new Date(docs.ninExpiryDate) < now) {
      expiredList.push('Identity / NIN Document');
    }
    if (docs?.foodHygieneExpiryDate && new Date(docs.foodHygieneExpiryDate) < now) {
      expiredList.push('Food Safety & Hygiene Certificate');
    }
    if (docs?.cacExpiryDate && new Date(docs.cacExpiryDate) < now) {
      expiredList.push('CAC Certificate');
    }
    if (docs?.healthSafetyExpiryDate && new Date(docs.healthSafetyExpiryDate) < now) {
      expiredList.push('Health & Safety Certificate');
    }

    const isDocumentExpired = expiredList.length > 0 || Boolean(restaurant.isDocumentExpired);
    if (isDocumentExpired && restaurant.complianceStatus !== 'expired') {
      restaurant.isDocumentExpired = true;
      restaurant.complianceStatus = 'expired';
      restaurant.documentExpiryFlagReason = `Required operating documents have expired: ${expiredList.join(', ')}`;
      restaurant.expiredDocumentsList = expiredList;
      await restaurant.save();
    }

    const isVerified =
      !isDocumentExpired &&
      restaurant.complianceStatus === 'approved' &&
      restaurant.status === RestaurantStatus.ACTIVE;

    const hasSubmittedDocuments = Boolean(
      restaurant.verificationDocuments?.ninUrl &&
      restaurant.verificationDocuments?.foodHygieneUrl
    );

    res.status(200).json({
      status: 'success',
      data: {
        isVerified,
        complianceStatus: restaurant.complianceStatus || 'pending',
        isDocumentExpired,
        expiredDocumentsList: expiredList,
        flagReason: restaurant.documentExpiryFlagReason || '',
        status: restaurant.status,
        hasSubmittedDocuments,
        documents: restaurant.verificationDocuments || {},
        ninVerification: restaurant.ninVerification || {},
      },
    });
  });

  /**
   * Upload or submit verification documents for vendor's restaurant
   */
  public uploadVerificationDocuments = catchAsync(async (req: any, res: Response) => {
    const restaurant = await Restaurant.findOne({ owner: req.user._id });

    if (!restaurant) {
      throw new AppError('No restaurant profile found for this user', 404);
    }

    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    let ninUrl = req.body.ninUrl || restaurant.verificationDocuments?.ninUrl || '';
    let foodHygieneUrl = req.body.foodHygieneUrl || restaurant.verificationDocuments?.foodHygieneUrl || '';
    let cacUrl = req.body.cacUrl || restaurant.verificationDocuments?.cacUrl || '';
    const idNumber = req.body.idNumber || req.body.nin || restaurant.verificationDocuments?.idNumber || '';

    if (files) {
      if (files['nin'] && files['nin'][0]) {
        ninUrl = files['nin'][0].path;
      }
      if (files['foodHygiene'] && files['foodHygiene'][0]) {
        foodHygieneUrl = files['foodHygiene'][0].path;
      }
      if (files['cac'] && files['cac'][0]) {
        cacUrl = files['cac'][0].path;
      }
    }

    if (!ninUrl && !foodHygieneUrl) {
      throw new AppError('Please provide at least one verification document (NIN or Food Hygiene Certificate)', 400);
    }

    const ninExpiryDate = req.body.ninExpiryDate ? new Date(req.body.ninExpiryDate) : restaurant.verificationDocuments?.ninExpiryDate;
    const foodHygieneExpiryDate = req.body.foodHygieneExpiryDate ? new Date(req.body.foodHygieneExpiryDate) : restaurant.verificationDocuments?.foodHygieneExpiryDate;
    const cacExpiryDate = req.body.cacExpiryDate ? new Date(req.body.cacExpiryDate) : restaurant.verificationDocuments?.cacExpiryDate;
    const healthSafetyExpiryDate = req.body.healthSafetyExpiryDate ? new Date(req.body.healthSafetyExpiryDate) : restaurant.verificationDocuments?.healthSafetyExpiryDate;

    const now = new Date();
    const expiredList: string[] = [];
    if (ninExpiryDate && ninExpiryDate < now) expiredList.push('NIN / Identity Document');
    if (foodHygieneExpiryDate && foodHygieneExpiryDate < now) expiredList.push('Food Safety & Hygiene Certificate');
    if (cacExpiryDate && cacExpiryDate < now) expiredList.push('CAC Certificate');
    if (healthSafetyExpiryDate && healthSafetyExpiryDate < now) expiredList.push('Health & Safety Certificate');

    const isDocumentExpired = expiredList.length > 0;
    restaurant.isDocumentExpired = isDocumentExpired;
    restaurant.expiredDocumentsList = expiredList;
    restaurant.complianceStatus = isDocumentExpired ? 'expired' : 'pending';
    if (isDocumentExpired) {
      restaurant.documentExpiryFlagReason = `Operating documents have expired: ${expiredList.join(', ')}`;
    } else {
      restaurant.documentExpiryFlagReason = '';
    }

    restaurant.verificationDocuments = {
      ninUrl,
      ninExpiryDate,
      foodHygieneUrl,
      foodHygieneExpiryDate,
      cacUrl,
      cacExpiryDate,
      healthSafetyUrl: req.body.healthSafetyUrl || restaurant.verificationDocuments?.healthSafetyUrl || '',
      healthSafetyExpiryDate,
      idNumber,
      submittedAt: new Date(),
    };

    if (idNumber) {
      restaurant.ninVerification = {
        ...(restaurant.ninVerification || {}),
        nin: idNumber,
        identityStatus: 'pending',
      };
    }

    restaurant.complianceStatus = 'pending';
    await restaurant.save();

    // Also update any matching PartnerApplication
    try {
      await PartnerApplication.findOneAndUpdate(
        {
          $or: [
            { onboardedRestaurant: restaurant._id },
            { email: req.user.email?.toLowerCase() },
          ],
        },
        {
          $set: {
            ninUrl,
            foodHygieneUrl,
            cacUrl,
            'documents.ninUrl': ninUrl,
            'documents.foodHygieneUrl': foodHygieneUrl,
            'documents.cacUrl': cacUrl,
            'documents.idNumber': idNumber,
            status: 'under_review',
          },
        }
      );
    } catch (appErr) {
      // non-blocking
    }

    res.status(200).json({
      status: 'success',
      message: 'Verification documents submitted successfully. Our team will review them promptly.',
      data: {
        restaurant,
        verificationDocuments: restaurant.verificationDocuments,
        complianceStatus: restaurant.complianceStatus,
      },
    });
  });

  /**
   * Update restaurant profile
   */
  public updateRestaurant = catchAsync(async (req: any, res: Response) => {
    // Check if the user is the owner (In a real app, use a middleware for this)
    const restaurant = await restaurantService.getRestaurantById(req.params.id as string);
    
    if (!restaurant) {
      throw new AppError('No restaurant found with that ID', 404);
    }

    if (restaurant.owner._id.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      throw new AppError('You do not have permission to perform this action', 403);
    }

    // We apply the strict vendor schema to strip unapproved fields if it is a vendor updating their own profile.
    // If it's an admin, we could allow more fields, but for safety, we'll apply it here too unless we want 
    // admins to be able to bypass it. Assuming we only want basic edits here.
    let updateData = req.body;
    if (req.user.role !== 'admin') {
      const validatedData = vendorUpdateRestaurantSchema.safeParse(req.body);
      if (!validatedData.success) {
        throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
      }
      updateData = { ...validatedData.data };
    } else {
      updateData = { ...updateData };
    }

    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const uploadedLogo = files?.logo?.[0]?.path;
    const uploadedCover = files?.cover?.[0]?.path;
    if (uploadedLogo || uploadedCover) {
      updateData.images = {
        ...(restaurant.images || {}),
        ...(updateData.images || {}),
        ...(uploadedLogo ? { logo: uploadedLogo } : {}),
        ...(uploadedCover ? { cover: uploadedCover } : {}),
      };
    }

    const phoneVal = updateData.businessPhone || updateData.phone || updateData.phoneNumber || updateData.phoneContact;
    if (phoneVal) {
      updateData.businessPhone = phoneVal;
      updateData.phone = phoneVal;
      updateData.phoneNumber = phoneVal;
      updateData.phoneContact = phoneVal;
    }

    const updatedRestaurant = await restaurantService.updateRestaurant(req.params.id as string, updateData);

    res.status(200).json({
      status: 'success',
      data: { restaurant: updatedRestaurant },
    });
  });

  /**
   * Deactivate restaurant
   */
  public deleteRestaurant = catchAsync(async (req: any, res: Response) => {
    const restaurant = await restaurantService.getRestaurantById(req.params.id as string);

    if (!restaurant) {
      throw new AppError('No restaurant found with that ID', 404);
    }

    if (restaurant.owner._id.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      throw new AppError('You do not have permission to perform this action', 403);
    }

    await restaurantService.deleteRestaurant(req.params.id as string);

    res.status(204).json({
      status: 'success',
      data: null,
    });
  });

  /**
   * Migrate and ensure promo fields on all existing restaurants
   */
  public migratePromoFields = catchAsync(async (req: Request, res: Response) => {
    const result = await Restaurant.updateMany(
      { $or: [{ hasPromo: { $exists: false } }, { acceptsPromos: { $exists: false } }] },
      { $set: { hasPromo: false, acceptsPromos: false, allowStampCards: false, promoText: '' } }
    );

    res.status(200).json({
      status: 'success',
      message: 'Successfully migrated promo fields across all restaurants',
      data: {
        modifiedCount: result.modifiedCount,
        matchedCount: result.matchedCount,
      },
    });
  });
}

export default new RestaurantController();
