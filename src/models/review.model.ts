import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IItemRating {
  foodItem: mongoose.Types.ObjectId;
  name?: string;
  rating: number;
}

export interface IReview extends Document {
  user: mongoose.Types.ObjectId;
  restaurant: mongoose.Types.ObjectId;
  order: mongoose.Types.ObjectId;
  rating: number; // Overall kitchen experience rating (1-5), calculated independently
  itemRatings?: IItemRating[]; // Individual food item ratings (1-5 per ordered dish)
  comment?: string;
  vendorReply?: string;
  vendorReplyDate?: Date;
  createdAt: Date;
}

interface IReviewModel extends Model<IReview> {
  calcAverageRating(restaurantId: mongoose.Types.ObjectId): Promise<{
    rating: number;
    numReviews: number;
    ratingBreakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  }>;
  calcFoodItemRating(foodItemId: mongoose.Types.ObjectId): Promise<{
    rating: number;
    numReviews: number;
    ratingBreakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  }>;
}

const reviewSchema = new Schema<IReview>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Review must belong to a user'],
    },
    restaurant: {
      type: Schema.Types.ObjectId,
      ref: 'Restaurant',
      required: [true, 'Review must belong to a restaurant'],
    },
    order: {
      type: Schema.Types.ObjectId,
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
          type: Schema.Types.ObjectId,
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
  },
  {
    timestamps: true,
  }
);

reviewSchema.index({ restaurant: 1, createdAt: -1 });
reviewSchema.index({ 'itemRatings.foodItem': 1 });

// Calculate independent overall kitchen rating: Total stars received / Number of ratings (1 decimal)
reviewSchema.statics.calcAverageRating = async function (
  restaurantId: mongoose.Types.ObjectId
) {
  const objectId = new mongoose.Types.ObjectId(restaurantId);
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

  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: stats[0]?.star1 || 0,
    2: stats[0]?.star2 || 0,
    3: stats[0]?.star3 || 0,
    4: stats[0]?.star4 || 0,
    5: stats[0]?.star5 || 0,
  };

  const numReviews = stats[0]?.numReviews || 0;
  const rating =
    numReviews > 0
      ? Math.round((stats[0].totalStars / numReviews) * 10) / 10
      : 0;

  await mongoose.model('Restaurant').findByIdAndUpdate(objectId, {
    rating,
    numReviews,
    ratingBreakdown: breakdown,
  });

  return { rating, numReviews, ratingBreakdown: breakdown };
};

// Calculate individual food item rating: Total stars received / Number of ratings (1 decimal)
reviewSchema.statics.calcFoodItemRating = async function (
  foodItemId: mongoose.Types.ObjectId
) {
  const objectId = new mongoose.Types.ObjectId(foodItemId);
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

  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: stats[0]?.star1 || 0,
    2: stats[0]?.star2 || 0,
    3: stats[0]?.star3 || 0,
    4: stats[0]?.star4 || 0,
    5: stats[0]?.star5 || 0,
  };

  const numReviews = stats[0]?.numReviews || 0;
  const rating =
    numReviews > 0
      ? Math.round((stats[0].totalStars / numReviews) * 10) / 10
      : 0;

  await mongoose.model('FoodItem').findByIdAndUpdate(objectId, {
    rating,
    numReviews,
    ratingBreakdown: breakdown,
  });

  return { rating, numReviews, ratingBreakdown: breakdown };
};

reviewSchema.post('save', async function () {
  const ReviewModel = this.constructor as IReviewModel;
  try {
    await ReviewModel.calcAverageRating(this.restaurant);
    if (Array.isArray(this.itemRatings) && this.itemRatings.length > 0) {
      const uniqueIds = Array.from(
        new Set(this.itemRatings.map((ir) => ir.foodItem.toString()))
      );
      await Promise.all(
        uniqueIds.map((id) =>
          ReviewModel.calcFoodItemRating(new mongoose.Types.ObjectId(id))
        )
      );
    }
  } catch (err) {
    console.error('Error recalculating ratings after review save:', err);
  }
});

const Review = mongoose.model<IReview, IReviewModel>('Review', reviewSchema);

export default Review;
