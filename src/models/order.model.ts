import mongoose, { Schema, Document } from 'mongoose';

export enum OrderStatus {
  PAYMENT_PENDING = 'payment_pending',
  PAID = 'paid',
  SENT_TO_OUTLET = 'sent_to_outlet',
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  PREPARING = 'preparing',
  READY_FOR_COLLECTION = 'ready_for_collection',
  READY = 'ready',
  COURIER_ASSIGNED = 'courier_assigned',
  COURIER_COLLECTED = 'courier_collected',
  OUT_FOR_DELIVERY = 'out_for_delivery',
  DELIVERED = 'delivered',
  COMPLETED = 'completed',
  SETTLEMENT_AVAILABLE = 'settlement_available',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
  CANCELLED_BY_CUSTOMER = 'cancelled_by_customer',
  CANCELLED_BY_OUTLET = 'cancelled_by_outlet',
  CANCELLED_BY_GOEAT = 'cancelled_by_goeat',
  COURIER_REASSIGNMENT = 'courier_reassignment',
  REFUND_PENDING = 'refund_pending',
  PARTIALLY_REFUNDED = 'partially_refunded',
  FULLY_REFUNDED = 'fully_refunded',
  PAYMENT_DISPUTED = 'payment_disputed',
  SETTLEMENT_ON_HOLD = 'settlement_on_hold',
}

export enum PaymentMethod {
  CASH = 'cash',
  CARD = 'card',
}

export interface IOrderItem {
  foodItem: mongoose.Types.ObjectId;
  name: string;
  price: number;
  originalPrice?: number;
  salePrice?: number;
  quantity: number;
  image?: string;
  selectedAddons?: Array<{
    name: string;
    price: number;
    quantity?: number;
    [key: string]: any;
  }>;
  selectedRemovals?: string[];
  notes?: string;
}

export interface IOrder extends Document {
  customer: mongoose.Types.ObjectId;
  restaurant: mongoose.Types.ObjectId;
  rider?: mongoose.Types.ObjectId;
  items: IOrderItem[];
  totalAmount: number;
  currency?: string;
  grossAmount?: number;
  commissionRate?: number; // e.g. 0.15 for 15%
  commissionAmount?: number; // e.g. 1500
  outletNetSettlement?: number; // e.g. 8500
  courierEarnings?: number;
  deliveryFee: number;
  serviceFee?: number;
  smallOrderFee?: number;
  isExpressDelivery?: boolean;
  expressDeliveryFee?: number;
  isFreeDeliveryTierApplied?: boolean;
  freeDeliveryTierDistanceKm?: number;
  freeDeliveryTierMinBasket?: number;
  isRestaurantSponsoredDelivery?: boolean;
  deliverySubsidyAmount?: number;
  isFirstBiteFreeOrder?: boolean;
  firstBiteDiscount?: number;
  discountAmount?: number;
  promoCode?: string;
  distanceKm?: number;
  batchGroupId?: string;
  isBatchedDelivery?: boolean;
  batchSequence?: number;
  splitDelivery?: boolean;
  tipAmount?: number;
  orderType?: 'delivery' | 'pickup';
  deliveryOption?: 'standard' | 'chef_self' | 'gate_collection' | 'designated_collection';
  isHomeChefOrder?: boolean;
  collectionPoint?: {
    label?: string;
    address?: string;
    instructions?: string;
    coordinates?: [number, number];
  };
  collectionPin?: string;
  collectionPinVerified?: boolean;
  collectionPinVerifiedAt?: Date;
  taxRate?: number;
  taxLabel?: string;
  taxAmount?: number;
  deliveryAddress: {
    street?: string;
    building?: string;
    landmark?: string;
    address?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    coordinates?: [number, number]; // [lng, lat]
  };
  paymentMethod: PaymentMethod;
  paymentStatus: 'pending' | 'completed' | 'failed' | 'refunded';
  paymentResult?: {
    id: string;
    status: string;
    update_time: string;
    email_address: string;
  };
  status: OrderStatus;
  estimatedPrepTime?: number; // In minutes
  estimatedDeliveryTime?: Date;
  deliveredAt?: Date;
  deliveryMode?: string;
  deliveryProvider?: 'goeat' | 'stuart';
  stuartJobId?: string;
  stuartDeliveryId?: string;
  stuartTrackingUrl?: string;
  stuartStatus?: string;
  stuartPrice?: {
    amount?: number;
    amountWithTax?: number;
    currency?: string;
  };
  stuartDispatchedAt?: Date;
  stuartError?: string;
  stuartDispatchLockedAt?: Date;
  riderDispatchLockedAt?: Date;
  deliveryTime?: string;
  deliveryNotes?: string;
  deliveryInstructions?: string;
  deliveryPin?: string;
  deliveryPinVerified?: boolean;
  deliveryPinVerifiedAt?: Date;
  failedPinAttempts?: number;
  isInTraffic?: boolean;
  trafficDelayMinutes?: number;
  trafficReportedAt?: Date;
  cancellationInitiator?: 'customer' | 'outlet' | 'courier' | 'goeat';
  cancelReason?: string;
  refundAmount?: number;
  issuesReported?: Array<{
    _id?: any;
    reason: 'missing_item' | 'wrong_item' | 'damaged_item' | 'food_quality' | 'other';
    affectedItems: Array<{
      foodItem?: Schema.Types.ObjectId | string;
      name: string;
      quantity: number;
      price: number;
    }>;
    photoEvidence?: string[];
    details?: string;
    refundAmount: number;
    refundStatus: 'pending' | 'approved' | 'rejected' | 'processed';
    createdAt?: Date;
  }>;
  declinedRiders?: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<IOrder>(
  {
    customer: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Order must belong to a customer'],
    },
    restaurant: {
      type: Schema.Types.ObjectId,
      ref: 'Restaurant',
      required: [true, 'Order must belong to a restaurant'],
    },
    rider: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    items: [
      {
        foodItem: { type: Schema.Types.ObjectId, ref: 'FoodItem', required: true },
        name: { type: String, required: true },
        price: { type: Number, required: true },
        originalPrice: { type: Number },
        salePrice: { type: Number },
        quantity: { type: Number, required: true, min: 1 },
        image: { type: String },
        selectedAddons: { type: [Schema.Types.Mixed], default: [] },
        selectedRemovals: { type: [String], default: [] },
        notes: { type: String },
      },
    ],
    totalAmount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      uppercase: true,
      default: 'NGN',
    },
    grossAmount: {
      type: Number,
      default: 0,
    },
    commissionRate: {
      type: Number,
      default: 0, // Admin-controlled platform commission (0 until configured)
    },
    commissionAmount: {
      type: Number,
      default: 0,
    },
    outletNetSettlement: {
      type: Number,
      default: 0,
    },
    courierEarnings: {
      type: Number,
      default: 0,
    },
    deliveryFee: {
      type: Number,
      default: 0,
    },
    serviceFee: {
      type: Number,
      default: 0,
    },
    smallOrderFee: {
      type: Number,
      default: 0,
    },
    isExpressDelivery: {
      type: Boolean,
      default: false,
    },
    expressDeliveryFee: {
      type: Number,
      default: 0,
    },
    isFreeDeliveryTierApplied: {
      type: Boolean,
      default: false,
    },
    freeDeliveryTierDistanceKm: {
      type: Number,
    },
    freeDeliveryTierMinBasket: {
      type: Number,
    },
    isRestaurantSponsoredDelivery: {
      type: Boolean,
      default: false,
    },
    deliverySubsidyAmount: {
      type: Number,
      default: 0,
    },
    isFirstBiteFreeOrder: {
      type: Boolean,
      default: false,
    },
    firstBiteDiscount: {
      type: Number,
      default: 0,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    promoCode: {
      type: String,
      uppercase: true,
      trim: true,
    },
    distanceKm: {
      type: Number,
      default: 0,
    },
    batchGroupId: {
      type: String,
      index: true,
    },
    isBatchedDelivery: {
      type: Boolean,
      default: false,
    },
    batchSequence: {
      type: Number,
      default: 1,
    },
    splitDelivery: {
      type: Boolean,
      default: false,
    },
    tipAmount: {
      type: Number,
      default: 0,
    },
    orderType: {
      type: String,
      enum: ['delivery', 'pickup'],
      default: 'delivery',
    },
    deliveryOption: {
      type: String,
      enum: ['standard', 'chef_self', 'gate_collection', 'designated_collection'],
      default: 'standard',
    },
    isHomeChefOrder: {
      type: Boolean,
      default: false,
    },
    collectionPoint: {
      label: { type: String, trim: true },
      address: { type: String, trim: true },
      instructions: { type: String, trim: true },
      coordinates: { type: [Number], default: undefined },
    },
    collectionPin: { type: String, trim: true },
    collectionPinVerified: { type: Boolean, default: false },
    collectionPinVerifiedAt: { type: Date },
    taxRate: { type: Number, default: 0 },
    taxLabel: { type: String, default: 'VAT' },
    taxAmount: { type: Number, default: 0 },
    deliveryAddress: {
      street: { type: String, default: '' },
      building: { type: String, default: '' },
      landmark: { type: String, default: '' },
      address: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      zipCode: { type: String, default: '' },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [0, 0],
      },
    },
    paymentMethod: {
      type: String,
      enum: Object.values(PaymentMethod),
      default: PaymentMethod.CARD,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'completed', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentResult: {
      id: { type: String },
      status: { type: String },
      update_time: { type: String },
      email_address: { type: String },
    },
    status: {
      type: String,
      enum: Object.values(OrderStatus),
      default: OrderStatus.PENDING,
    },
    estimatedPrepTime: {
      type: Number,
      default: 20,
    },
    estimatedDeliveryTime: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
    deliveryMode: {
      type: String,
      default: 'Standard',
    },
    deliveryProvider: {
      type: String,
      enum: ['goeat', 'stuart'],
      default: 'goeat',
    },
    stuartJobId: {
      type: String,
      index: true,
    },
    stuartDeliveryId: {
      type: String,
      index: true,
    },
    stuartTrackingUrl: {
      type: String,
    },
    stuartStatus: {
      type: String,
    },
    stuartPrice: {
      amount: { type: Number },
      amountWithTax: { type: Number },
      currency: { type: String },
    },
    stuartDispatchedAt: {
      type: Date,
    },
    stuartError: {
      type: String,
    },
    stuartDispatchLockedAt: {
      type: Date,
    },
    riderDispatchLockedAt: {
      type: Date,
    },
    deliveryTime: {
      type: String,
      default: 'ASAP',
    },
    deliveryNotes: {
      type: String,
      trim: true,
    },
    deliveryInstructions: {
      type: String,
      trim: true,
    },
    deliveryPin: {
      type: String,
      trim: true,
    },
    deliveryPinVerified: {
      type: Boolean,
      default: false,
    },
    deliveryPinVerifiedAt: {
      type: Date,
    },
    failedPinAttempts: {
      type: Number,
      default: 0,
    },
    isInTraffic: {
      type: Boolean,
      default: false,
    },
    trafficDelayMinutes: {
      type: Number,
      default: 0,
    },
    trafficReportedAt: {
      type: Date,
    },
    cancellationInitiator: {
      type: String,
      enum: ['customer', 'outlet', 'courier', 'goeat'],
    },
    cancelReason: {
      type: String,
      trim: true,
    },
    refundAmount: {
      type: Number,
      default: 0,
    },
    issuesReported: [
      {
        reason: {
          type: String,
          enum: ['missing_item', 'wrong_item', 'damaged_item', 'food_quality', 'other'],
          required: true,
        },
        affectedItems: [
          {
            foodItem: { type: Schema.Types.ObjectId, ref: 'FoodItem' },
            name: { type: String, required: true },
            quantity: { type: Number, required: true, default: 1 },
            price: { type: Number, required: true },
          },
        ],
        photoEvidence: [{ type: String }],
        details: { type: String },
        refundAmount: { type: Number, required: true, default: 0 },
        refundStatus: {
          type: String,
          enum: ['pending', 'approved', 'rejected', 'processed'],
          default: 'pending',
        },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    declinedRiders: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  {
    timestamps: true,
  }
);

const Order = mongoose.model<IOrder>('Order', orderSchema);

export default Order;
