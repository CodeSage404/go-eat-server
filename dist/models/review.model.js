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
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const reviewSchema = new mongoose_1.Schema({
    user: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'User',
        required: [true, 'Review must belong to a user'],
    },
    restaurant: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'Restaurant',
        required: [true, 'Review must belong to a restaurant'],
    },
    order: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'Order',
        required: [true, 'Review must belong to an order'],
        unique: true, // One review per order
    },
    rating: {
        type: Number,
        required: [true, 'Please provide an overall kitchen experience rating'],
        min: 1,
        max: 5,
    },
    itemRatings: [
        {
            foodItem: {
                type: mongoose_1.Schema.Types.ObjectId,
                ref: 'FoodItem',
                required: true,
            },
            name: {
                type: String,
                trim: true,
            },
            rating: {
                type: Number,
                required: true,
                min: 1,
                max: 5,
            },
        },
    ],
    comment: {
        type: String,
        trim: true,
    },
    vendorReply: {
        type: String,
        trim: true,
    },
    vendorReplyDate: {
        type: Date,
    },
}, {
    timestamps: true,
});
reviewSchema.index({ restaurant: 1, createdAt: -1 });
reviewSchema.index({ 'itemRatings.foodItem': 1 });
// Calculate independent overall kitchen rating: Total stars received / Number of ratings (1 decimal)
reviewSchema.statics.calcAverageRating = async function (restaurantId) {
    const objectId = new mongoose_1.default.Types.ObjectId(restaurantId);
    const stats = await this.aggregate([
        { $match: { restaurant: objectId } },
        {
            $group: {
                _id: '$restaurant',
                numReviews: { $sum: 1 },
                totalStars: { $sum: '$rating' },
                star1: { $sum: { $cond: [{ $eq: ['$rating', 1] }, 1, 0] } },
                star2: { $sum: { $cond: [{ $eq: ['$rating', 2] }, 1, 0] } },
                star3: { $sum: { $cond: [{ $eq: ['$rating', 3] }, 1, 0] } },
                star4: { $sum: { $cond: [{ $eq: ['$rating', 4] }, 1, 0] } },
                star5: { $sum: { $cond: [{ $eq: ['$rating', 5] }, 1, 0] } },
            },
        },
    ]);
    const breakdown = {
        1: stats[0]?.star1 || 0,
        2: stats[0]?.star2 || 0,
        3: stats[0]?.star3 || 0,
        4: stats[0]?.star4 || 0,
        5: stats[0]?.star5 || 0,
    };
    const numReviews = stats[0]?.numReviews || 0;
    const rating = numReviews > 0
        ? Math.round((stats[0].totalStars / numReviews) * 10) / 10
        : 0;
    await mongoose_1.default.model('Restaurant').findByIdAndUpdate(objectId, {
        rating,
        numReviews,
        ratingBreakdown: breakdown,
    });
    return { rating, numReviews, ratingBreakdown: breakdown };
};
// Calculate individual food item rating: Total stars received / Number of ratings (1 decimal)
reviewSchema.statics.calcFoodItemRating = async function (foodItemId) {
    const objectId = new mongoose_1.default.Types.ObjectId(foodItemId);
    const stats = await this.aggregate([
        { $match: { 'itemRatings.foodItem': objectId } },
        { $unwind: '$itemRatings' },
        { $match: { 'itemRatings.foodItem': objectId } },
        {
            $group: {
                _id: '$itemRatings.foodItem',
                numReviews: { $sum: 1 },
                totalStars: { $sum: '$itemRatings.rating' },
                star1: { $sum: { $cond: [{ $eq: ['$itemRatings.rating', 1] }, 1, 0] } },
                star2: { $sum: { $cond: [{ $eq: ['$itemRatings.rating', 2] }, 1, 0] } },
                star3: { $sum: { $cond: [{ $eq: ['$itemRatings.rating', 3] }, 1, 0] } },
                star4: { $sum: { $cond: [{ $eq: ['$itemRatings.rating', 4] }, 1, 0] } },
                star5: { $sum: { $cond: [{ $eq: ['$itemRatings.rating', 5] }, 1, 0] } },
            },
        },
    ]);
    const breakdown = {
        1: stats[0]?.star1 || 0,
        2: stats[0]?.star2 || 0,
        3: stats[0]?.star3 || 0,
        4: stats[0]?.star4 || 0,
        5: stats[0]?.star5 || 0,
    };
    const numReviews = stats[0]?.numReviews || 0;
    const rating = numReviews > 0
        ? Math.round((stats[0].totalStars / numReviews) * 10) / 10
        : 0;
    await mongoose_1.default.model('FoodItem').findByIdAndUpdate(objectId, {
        rating,
        numReviews,
        ratingBreakdown: breakdown,
    });
    return { rating, numReviews, ratingBreakdown: breakdown };
};
reviewSchema.post('save', async function () {
    const ReviewModel = this.constructor;
    try {
        await ReviewModel.calcAverageRating(this.restaurant);
        if (Array.isArray(this.itemRatings) && this.itemRatings.length > 0) {
            const uniqueIds = Array.from(new Set(this.itemRatings.map((ir) => ir.foodItem.toString())));
            await Promise.all(uniqueIds.map((id) => ReviewModel.calcFoodItemRating(new mongoose_1.default.Types.ObjectId(id))));
        }
    }
    catch (err) {
        console.error('Error recalculating ratings after review save:', err);
    }
});
const Review = mongoose_1.default.model('Review', reviewSchema);
exports.default = Review;
