"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const review_model_1 = __importDefault(require("../models/review.model"));
const order_model_1 = __importDefault(require("../models/order.model"));
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const foodItem_model_1 = __importDefault(require("../models/foodItem.model"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
class ReviewController {
    constructor() {
        /**
         * Create a new review for an order (overall kitchen experience + per-item ratings)
         */
        this.createReview = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { orderId, rating, comment, itemRatings } = req.body;
            const numericOverallRating = Math.round(Number(rating));
            if (!Number.isFinite(numericOverallRating) ||
                numericOverallRating < 1 ||
                numericOverallRating > 5) {
                throw new appError_1.default('Please provide an overall kitchen experience rating between 1 and 5.', 400);
            }
            // 1. Check if order exists and belongs to user
            const order = await order_model_1.default.findById(orderId);
            if (!order)
                throw new appError_1.default('Order not found', 404);
            if (order.customer.toString() !== req.user._id.toString()) {
                throw new appError_1.default('You can only review your own orders', 403);
            }
            // 2. Check if a review already exists for this order
            const existingReview = await review_model_1.default.findOne({
                order: orderId,
                user: req.user._id,
            });
            if (existingReview) {
                throw new appError_1.default('You have already reviewed this order. Thank you!', 400);
            }
            // 3. Validate and normalize individual food item ratings against items in this order
            const orderItemMap = new Map();
            for (const item of order.items || []) {
                if (item.foodItem) {
                    orderItemMap.set(item.foodItem.toString(), item.name);
                }
            }
            const sanitizedItemRatings = [];
            const seenFoodItems = new Set();
            if (Array.isArray(itemRatings)) {
                for (const entry of itemRatings) {
                    const rawId = String(entry?.foodItem || entry?.foodItemId || '').trim();
                    const rawRating = Math.round(Number(entry?.rating));
                    if (!rawId || !mongoose_1.default.Types.ObjectId.isValid(rawId))
                        continue;
                    if (!Number.isFinite(rawRating) || rawRating < 1 || rawRating > 5)
                        continue;
                    if (seenFoodItems.has(rawId))
                        continue;
                    // Only allow rating items that were actually part of the order (when order has item refs)
                    if (orderItemMap.size > 0 && !orderItemMap.has(rawId))
                        continue;
                    seenFoodItems.add(rawId);
                    sanitizedItemRatings.push({
                        foodItem: new mongoose_1.default.Types.ObjectId(rawId),
                        name: orderItemMap.get(rawId) || entry?.name,
                        rating: rawRating,
                    });
                }
            }
            // 4. Create review (post-save hook recalculates restaurant and food item ratings)
            const review = await review_model_1.default.create({
                user: req.user._id,
                restaurant: order.restaurant,
                order: orderId,
                rating: numericOverallRating,
                itemRatings: sanitizedItemRatings,
                comment: typeof comment === 'string' ? comment.trim() : undefined,
            });
            // Ensure aggregated stats are immediately fresh in response
            const restaurantStats = await review_model_1.default.calcAverageRating(order.restaurant);
            if (sanitizedItemRatings.length > 0) {
                await Promise.all(sanitizedItemRatings.map((ir) => review_model_1.default.calcFoodItemRating(ir.foodItem)));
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
        this.getRestaurantReviews = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { restaurantId } = req.params;
            const [reviews, restaurant] = await Promise.all([
                review_model_1.default.find({ restaurant: restaurantId })
                    .populate('user', 'name profileImage')
                    .sort('-createdAt'),
                restaurant_model_1.default.findById(restaurantId).select('rating numReviews ratingBreakdown'),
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
        this.getFoodItemRatings = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { foodItemId } = req.params;
            const foodItem = await foodItem_model_1.default.findById(foodItemId).select('name image rating numReviews ratingBreakdown');
            if (!foodItem) {
                throw new appError_1.default('Food item not found', 404);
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
        this.getVendorReviews = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const restaurant = await restaurant_model_1.default.findOne({ owner: req.user._id });
            if (!restaurant)
                throw new appError_1.default('No restaurant found for this vendor', 404);
            const reviews = await review_model_1.default.find({ restaurant: restaurant._id })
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
        this.replyToReview = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const { reply } = req.body;
            const restaurant = await restaurant_model_1.default.findOne({ owner: req.user._id });
            if (!restaurant)
                throw new appError_1.default('No restaurant found for this vendor', 404);
            const review = await review_model_1.default.findOne({ _id: id, restaurant: restaurant._id });
            if (!review)
                throw new appError_1.default('Review not found or does not belong to your restaurant', 404);
            review.vendorReply = reply;
            review.vendorReplyDate = new Date();
            await review.save();
            res.status(200).json({
                status: 'success',
                data: { review },
            });
        });
    }
}
exports.default = new ReviewController();
