import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Review from '../models/review.model';
import Order from '../models/order.model';
import Restaurant from '../models/restaurant.model';
import FoodItem from '../models/foodItem.model';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';

class ReviewController {
  /**
   * Create a new review for an order (overall kitchen experience + per-item ratings)
   */
  public createReview = catchAsync(async (req: Request, res: Response) => {
    const { orderId, rating, comment, itemRatings } = req.body;

    const numericOverallRating = Math.round(Number(rating));
    if (
      !Number.isFinite(numericOverallRating) ||
      numericOverallRating < 1 ||
      numericOverallRating > 5
    ) {
      throw new AppError(
        'Please provide an overall kitchen experience rating between 1 and 5.',
        400
      );
    }

    // 1. Check if order exists and belongs to user
    const order = await Order.findById(orderId);
    if (!order) throw new AppError('Order not found', 404);

    if (order.customer.toString() !== req.user!._id.toString()) {
      throw new AppError('You can only review your own orders', 403);
    }

    // 2. Check if a review already exists for this order
    const existingReview = await Review.findOne({
      order: orderId,
      user: req.user!._id,
    });
    if (existingReview) {
      throw new AppError('You have already reviewed this order. Thank you!', 400);
    }

    // 3. Validate and normalize individual food item ratings against items in this order
    const orderItemMap = new Map<string, string>();
    for (const item of order.items || []) {
      if (item.foodItem) {
        orderItemMap.set(item.foodItem.toString(), item.name);
      }
    }

    const sanitizedItemRatings: Array<{
      foodItem: mongoose.Types.ObjectId;
      name?: string;
      rating: number;
    }> = [];
    const seenFoodItems = new Set<string>();

    if (Array.isArray(itemRatings)) {
      for (const entry of itemRatings) {
        const rawId = String(entry?.foodItem || entry?.foodItemId || '').trim();
        const rawRating = Math.round(Number(entry?.rating));
        if (!rawId || !mongoose.Types.ObjectId.isValid(rawId)) continue;
        if (!Number.isFinite(rawRating) || rawRating < 1 || rawRating > 5) continue;
        if (seenFoodItems.has(rawId)) continue;
        // Only allow rating items that were actually part of the order (when order has item refs)
        if (orderItemMap.size > 0 && !orderItemMap.has(rawId)) continue;

        seenFoodItems.add(rawId);
        sanitizedItemRatings.push({
          foodItem: new mongoose.Types.ObjectId(rawId),
          name: orderItemMap.get(rawId) || entry?.name,
          rating: rawRating,
        });
      }
    }

    // 4. Create review (post-save hook recalculates restaurant and food item ratings)
    const review = await Review.create({
      user: req.user!._id,
      restaurant: order.restaurant,
      order: orderId,
      rating: numericOverallRating,
      itemRatings: sanitizedItemRatings,
      comment: typeof comment === 'string' ? comment.trim() : undefined,
    });

    // Ensure aggregated stats are immediately fresh in response
    const restaurantStats = await Review.calcAverageRating(order.restaurant);
    if (sanitizedItemRatings.length > 0) {
      await Promise.all(
        sanitizedItemRatings.map((ir) => Review.calcFoodItemRating(ir.foodItem))
      );
    }

    res.status(201).json({
      status: 'success',
      data: {
        review,
        restaurantStats,
      },
    });
  });

  /**
   * Get all reviews and rating summary for a restaurant
   */
  public getRestaurantReviews = catchAsync(async (req: Request, res: Response) => {
    const { restaurantId } = req.params;
    const [reviews, restaurant] = await Promise.all([
      Review.find({ restaurant: restaurantId })
        .populate('user', 'name profileImage')
        .sort('-createdAt'),
      Restaurant.findById(restaurantId).select('rating numReviews ratingBreakdown'),
    ]);

    res.status(200).json({
      status: 'success',
      results: reviews.length,
      data: {
        reviews,
        summary: {
          rating: restaurant?.rating || 0,
          numReviews: restaurant?.numReviews || 0,
          ratingBreakdown: restaurant?.ratingBreakdown || {
            1: 0,
            2: 0,
            3: 0,
            4: 0,
            5: 0,
          },
        },
      },
    });
  });

  /**
   * Get rating summary and breakdown for an individual food item
   */
  public getFoodItemRatings = catchAsync(async (req: Request, res: Response) => {
    const { foodItemId } = req.params;
    const foodItem = await FoodItem.findById(foodItemId).select(
      'name image rating numReviews ratingBreakdown'
    );
    if (!foodItem) {
      throw new AppError('Food item not found', 404);
    }

    res.status(200).json({
      status: 'success',
      data: {
        foodItem: {
          _id: foodItem._id,
          name: foodItem.name,
          image: foodItem.image,
          rating: foodItem.rating || 0,
          numReviews: foodItem.numReviews || 0,
          ratingBreakdown: foodItem.ratingBreakdown || {
            1: 0,
            2: 0,
            3: 0,
            4: 0,
            5: 0,
          },
        },
      },
    });
  });

  /**
   * Get all reviews for the logged-in vendor
   */
  public getVendorReviews = catchAsync(async (req: any, res: Response) => {
    const restaurant = await Restaurant.findOne({ owner: req.user._id });
    if (!restaurant) throw new AppError('No restaurant found for this vendor', 404);

    const reviews = await Review.find({ restaurant: restaurant._id })
      .populate('user', 'name profileImage')
      .sort('-createdAt');

    res.status(200).json({
      status: 'success',
      results: reviews.length,
      data: {
        reviews,
        summary: {
          rating: restaurant.rating || 0,
          numReviews: restaurant.numReviews || 0,
          ratingBreakdown: restaurant.ratingBreakdown || {
            1: 0,
            2: 0,
            3: 0,
            4: 0,
            5: 0,
          },
        },
      },
    });
  });

  /**
   * Vendor replies to a review
   */
  public replyToReview = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const { reply } = req.body;

    const restaurant = await Restaurant.findOne({ owner: req.user._id });
    if (!restaurant) throw new AppError('No restaurant found for this vendor', 404);

    const review = await Review.findOne({ _id: id, restaurant: restaurant._id });
    if (!review)
      throw new AppError('Review not found or does not belong to your restaurant', 404);

    review.vendorReply = reply;
    review.vendorReplyDate = new Date();
    await review.save();

    res.status(200).json({
      status: 'success',
      data: { review },
    });
  });
}

export default new ReviewController();
