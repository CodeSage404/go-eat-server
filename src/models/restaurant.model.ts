import mongoose, { Schema, Document } from 'mongoose';

export enum RestaurantStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  PENDING = 'pending',
  SUSPENDED = 'suspended',
}

export interface IRestaurant extends Document {
  owner: mongoose.Types.ObjectId;
  name: string;
  description: string;
  address: {
    street: string;
    city: string;
    state: string;
    zipCode: string;
    country?: string;
    countryCode?: string;
  };
  country: string;
  countryCode: string;
  isNigeria: boolean;
  isItaly: boolean;
  isUk: boolean;
  location: {
    type: 'Point';
    coordinates: [number, number]; 
  };
  cuisine: string[];
  rating: number;
  numReviews: number;
  ratingBreakdown?: {
    1: number;
    2: number;
    3: number;
    4: number;
    5: number;
  };
  openingHours: {
    Monday: { isOpen: boolean; open: string; close: string; };
    Tuesday: { isOpen: boolean; open: string; close: string; };
    Wednesday: { isOpen: boolean; open: string; close: string; };
    Thursday: { isOpen: boolean; open: string; close: string; };
    Friday: { isOpen: boolean; open: string; close: string; };
    Saturday: { isOpen: boolean; open: string; close: string; };
    Sunday: { isOpen: boolean; open: string; close: string; };
  };
  images: {
    logo: string;
    cover: string;
  };
  deliveryFee: number;
  minOrderAmount: number;
  estimatedDeliveryTime: number; // in minutes
  isSelfPickup: boolean;
  allowsGroupOrder: boolean;
  hasFreeDelivery: boolean;
  freeDeliveryMinOrder?: number;
  freeDeliverySubsidyCoverage?: 'full' | 'fixed';
  freeDeliveryFixedSubsidy?: number;
  allowStampCards: boolean;
  allowFreeGift: boolean;
  hasPromo: boolean;
  acceptsPromos: boolean;
  promoText?: string;
  isTopSpot: boolean;
  isSponsored: boolean;
  popularityScore: number;
  isVerified?: boolean;
  status: RestaurantStatus;
  outletType: 'Restaurant' | 'Smokey-Wheels' | 'Smokey Wheel' | 'Signature Chef' | 'Grocery' | 'Convenience' | 'Specialty Store' | 'Health & Wellness' | 'Pet Shop' | 'Flower Shop' | 'Lifestyle';
  specialtySubcategory?: 'Health & Wellness' | 'Pet Shop' | 'Flower Shop' | string;
  sellingModel?: 'FOOD_MENU' | 'RETAIL_PRODUCT';
  categoryCode?: string;
  isSignatureChef?: boolean;
  isHomeChef?: boolean;
  homeChefProfile?: {
    application?: mongoose.Types.ObjectId;
    ownerName?: string;
    cuisineType?: string;
    cookingLocation?: 'home' | 'commercial';
    verifiedAt?: Date;
    deliveryOptions?: {
      selfDelivery?: {
        enabled: boolean;
        insuranceExpiryDate?: Date;
        drivingLicenceNumber?: string;
        insuranceCertUrl?: string;
        autoSuspended: boolean;
        minOrderAmount: number;
        radiusKm: number;
        maxOrdersPerHour: number;
      };
      gateCollection?: { enabled: boolean };
      designatedCollection?: {
        enabled: boolean;
        pointLabel?: string;
        address?: string;
        instructions?: string;
        coordinates?: [number, number];
        maxWalkMinutes: number;
      };
    };
    availability?: {
      isAvailable: boolean;
      note?: string;
    };
  };
  chefProfile?: {
    bio?: string;
    experienceYears?: number;
    specialties?: string[];
  };
  buildYourOwnMealEnabled?: boolean;
  availableBases?: Array<{
    name: string;
    price: number;
    available: boolean;
    image?: string;
  }>;
  ingredients?: Array<{
    name: string;
    category: string;
    price: number;
    available: boolean;
    image?: string;
  }>;
  tradingName?: string;
  businessCategory?: string;
  lga?: string;
  deliveryRadius?: number; // in kilometers
  businessPhone?: string;
  phone?: string;
  phoneNumber?: string;
  phoneContact?: string;
  businessEmail?: string;
  businessWebsite?: string;
  paystackSubaccountCode?: string;
  monnifySubaccountCode?: string;
  bankDetails?: {
    bankName: string;
    bankCode?: string;
    accountNumber: string;
    accountName: string;
    bvn?: string;
    isVerified: boolean;
  };
  ninVerification?: {
    nin: string;
    verifiedName?: string;
    dob?: string;
    identityStatus?: 'pending' | 'verified' | 'failed';
    selfieUrl?: string;
  };
  cacRegistration?: {
    isRegisteredBusiness: boolean;
    cacNumber?: string;
    cacCertificateUrl?: string;
  };
  verificationDocuments?: {
    ninUrl?: string;
    ninExpiryDate?: Date;
    foodHygieneUrl?: string;
    foodHygieneExpiryDate?: Date;
    cacUrl?: string;
    cacExpiryDate?: Date;
    healthSafetyUrl?: string;
    healthSafetyExpiryDate?: Date;
    idNumber?: string;
    submittedAt?: Date;
  };
  complianceStatus?: 'pending' | 'under_review' | 'approved' | 'rejected' | 'expired';
  isDocumentExpired?: boolean;
  documentExpiryFlagReason?: string;
  expiredDocumentsList?: string[];
  baseCurrency: string;
  isSubscribed?: boolean;
  subscriptionPlan?: 'payg' | 'plus' | 'unlimited';
  subscriptionStatus?: 'active' | 'past_due' | 'cancelled' | 'trialing' | 'grace_period';
  cycleFoodSales?: number;
  cycleStartDate?: Date;
  cycleEndDate?: Date;
  isFoundingPartner?: boolean;
  foundingPartnerOfferExpiresAt?: Date;
  foundingPartnerStartedAt?: Date;
  foundingPartnerExpiryNoticeSentAt?: Date;
  foundingPartnerHistory?: Array<{
    action: 'activated' | 'extended' | 'ended' | 'expired';
    at: Date;
    by?: mongoose.Types.ObjectId;
    byName?: string;
    days?: number;
    months?: number;
    previousExpiry?: Date;
    newExpiry?: Date;
    note?: string;
  }>;
  autoAcceptOrders: boolean;
  orderAlerts: boolean;
  specialDays?: {
    name: string;
    date: string;
    description?: string;
    isClosed: boolean;
    open?: string;
    close?: string;
  }[];
  hygieneRating?: number;
  hygieneRatedAt?: Date;
  hygieneNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const restaurantSchema = new Schema<IRestaurant>(
  {
    owner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Restaurant must have an owner'],
    },
    name: {
      type: String,
      required: [true, 'Restaurant name is required'],
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Restaurant description is required'],
    },
    address: {
      street: { type: String, required: true },
      city: { type: String, required: true },
      state: { type: String, required: true },
      zipCode: { type: String, required: true },
      country: { type: String },
      countryCode: { type: String },
      // UK / Italy detailed address fields
      postcode: { type: String, default: '' },
      flatUnit: { type: String, default: '' },
      buildingName: { type: String, default: '' },
      houseNumber: { type: String, default: '' },
      area: { type: String, default: '' },
      county: { type: String, default: '' },
      region: { type: String, default: '' },
      landmark: { type: String, default: '' },
      collectionInstructions: { type: String, default: '' },
    },
    country: {
      type: String,
      default: 'Nigeria',
      index: true,
    },
    countryCode: {
      type: String,
      default: 'NG',
      index: true,
    },
    isNigeria: {
      type: Boolean,
      default: true,
    },
    isItaly: {
      type: Boolean,
      default: false,
    },
    isUk: {
      type: Boolean,
      default: false,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
      },
    },
    cuisine: {
      type: [String],
      default: [],
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    numReviews: {
      type: Number,
      default: 0,
    },
    ratingBreakdown: {
      1: { type: Number, default: 0 },
      2: { type: Number, default: 0 },
      3: { type: Number, default: 0 },
      4: { type: Number, default: 0 },
      5: { type: Number, default: 0 },
    },
    openingHours: {
      Monday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Tuesday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Wednesday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Thursday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Friday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Saturday: { isOpen: { type: Boolean, default: true }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
      Sunday: { isOpen: { type: Boolean, default: false }, open: { type: String, default: '08:00 AM' }, close: { type: String, default: '06:00 PM' } },
    },
    images: {
      logo: { type: String, default: 'default-logo.png' },
      cover: { type: String, default: 'default-cover.png' },
    },
    deliveryFee: {
      type: Number,
      default: 0,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
    },
    estimatedDeliveryTime: {
      type: Number,
      default: 30,
    },
    isSelfPickup: {
      type: Boolean,
      default: true,
    },
    allowsGroupOrder: {
      type: Boolean,
      default: false,
    },
    hasFreeDelivery: {
      type: Boolean,
      default: false,
    },
    freeDeliveryMinOrder: {
      type: Number,
      default: 0,
    },
    freeDeliverySubsidyCoverage: {
      type: String,
      enum: ['full', 'fixed'],
      default: 'full',
    },
    freeDeliveryFixedSubsidy: {
      type: Number,
      default: 0,
    },
    allowStampCards: {
      type: Boolean,
      default: false,
    },
    allowFreeGift: {
      type: Boolean,
      default: false,
    },
    hasPromo: {
      type: Boolean,
      default: false,
    },
    acceptsPromos: {
      type: Boolean,
      default: false,
    },
    promoText: {
      type: String,
      default: '',
    },
    isTopSpot: {
      type: Boolean,
      default: false,
    },
    isSponsored: {
      type: Boolean,
      default: false,
    },
    popularityScore: {
      type: Number,
      default: 0,
    },
    isVerified: {
      type: Boolean,
      default: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(RestaurantStatus),
      default: RestaurantStatus.PENDING,
    },
    outletType: {
      type: String,
      enum: [
        'Restaurant',
        'Smokey-Wheels',
        'Smokey Wheel',
        'Signature Chef',
        'Grocery',
        'Convenience',
        'Specialty Store',
        'Health & Wellness',
        'Pet Shop',
        'Flower Shop',
        'Lifestyle',
      ],
      default: 'Restaurant',
      index: true,
    },
    specialtySubcategory: {
      type: String,
      trim: true,
      index: true,
    },
    sellingModel: {
      type: String,
      enum: ['FOOD_MENU', 'RETAIL_PRODUCT'],
      default: 'FOOD_MENU',
      index: true,
    },
    categoryCode: {
      type: String,
      trim: true,
      uppercase: true,
      index: true,
    },
    isSignatureChef: {
      type: Boolean,
      default: false,
      index: true,
    },
    isHomeChef: {
      type: Boolean,
      default: false,
      index: true,
    },
    homeChefProfile: {
      application: { type: Schema.Types.ObjectId, ref: 'HomeChefApplication' },
      ownerName: { type: String, trim: true },
      cuisineType: { type: String, trim: true },
      cookingLocation: { type: String, enum: ['home', 'commercial'], default: 'home' },
      verifiedAt: { type: Date },
      deliveryOptions: {
        selfDelivery: {
          enabled: { type: Boolean, default: false },
          insuranceExpiryDate: { type: Date },
          drivingLicenceNumber: { type: String, trim: true },
          insuranceCertUrl: { type: String, trim: true },
          autoSuspended: { type: Boolean, default: false },
          minOrderAmount: { type: Number, default: 0 },
          radiusKm: { type: Number, default: 5 },
          maxOrdersPerHour: { type: Number, default: 0 },
        },
        gateCollection: {
          enabled: { type: Boolean, default: false },
        },
        designatedCollection: {
          enabled: { type: Boolean, default: false },
          pointLabel: { type: String, trim: true },
          address: { type: String, trim: true },
          instructions: { type: String, trim: true },
          coordinates: { type: [Number], default: undefined },
          maxWalkMinutes: { type: Number, default: 5 },
        },
      },
      availability: {
        isAvailable: { type: Boolean, default: true },
        note: { type: String, trim: true },
      },
    },
    chefProfile: {
      bio: { type: String, trim: true },
      experienceYears: { type: Number, default: 0 },
      specialties: [{ type: String, trim: true }],
    },
    buildYourOwnMealEnabled: {
      type: Boolean,
      default: false,
    },
    availableBases: [
      {
        name: { type: String, required: true },
        price: { type: Number, default: 0 },
        available: { type: Boolean, default: true },
        image: { type: String },
      },
    ],
    ingredients: [
      {
        name: { type: String, required: true },
        category: { type: String, required: true }, // e.g. Meat, Seafood, Vegetables, Dairy, Spices
        price: { type: Number, default: 0 },
        available: { type: Boolean, default: true },
        image: { type: String },
      },
    ],
    tradingName: {
      type: String,
      trim: true,
    },
    businessCategory: {
      type: String,
      trim: true,
    },
    lga: {
      type: String,
      trim: true,
    },
    deliveryRadius: {
      type: Number,
      default: 5,
    },
    businessPhone: {
      type: String,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    phoneNumber: {
      type: String,
      trim: true,
    },
    phoneContact: {
      type: String,
      trim: true,
    },
    businessEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    businessWebsite: {
      type: String,
      trim: true,
    },
    paystackSubaccountCode: {
      type: String,
      trim: true,
    },
    monnifySubaccountCode: {
      type: String,
      trim: true,
    },
    bankDetails: {
      bankName: { type: String },
      bankCode: { type: String },
      accountNumber: { type: String },
      accountName: { type: String },
      bvn: { type: String },
      isVerified: { type: Boolean, default: false },
    },
    ninVerification: {
      nin: { type: String },
      verifiedName: { type: String },
      dob: { type: String },
      identityStatus: {
        type: String,
        enum: ['pending', 'verified', 'failed'],
        default: 'pending',
      },
      selfieUrl: { type: String },
    },
    cacRegistration: {
      isRegisteredBusiness: { type: Boolean, default: false },
      cacNumber: { type: String },
      cacCertificateUrl: { type: String },
    },
    verificationDocuments: {
      ninUrl: { type: String, default: '' },
      ninExpiryDate: { type: Date },
      foodHygieneUrl: { type: String, default: '' },
      foodHygieneExpiryDate: { type: Date },
      cacUrl: { type: String, default: '' },
      cacExpiryDate: { type: Date },
      healthSafetyUrl: { type: String, default: '' },
      healthSafetyExpiryDate: { type: Date },
      idNumber: { type: String, default: '' },
      submittedAt: { type: Date },
    },
    complianceStatus: {
      type: String,
      enum: ['pending', 'under_review', 'approved', 'rejected', 'expired'],
      default: 'pending',
    },
    isDocumentExpired: {
      type: Boolean,
      default: false,
    },
    documentExpiryFlagReason: {
      type: String,
      default: '',
    },
    expiredDocumentsList: {
      type: [String],
      default: [],
    },
    baseCurrency: {
      type: String,
      default: 'NGN',
    },
    isSubscribed: {
      type: Boolean,
      default: false,
    },
    subscriptionPlan: {
      type: String,
      enum: ['payg', 'plus', 'unlimited'],
      default: 'payg',
    },
    subscriptionStatus: {
      type: String,
      enum: ['active', 'past_due', 'cancelled', 'trialing', 'grace_period'],
      default: 'active',
    },
    cycleFoodSales: {
      type: Number,
      default: 0,
    },
    cycleStartDate: {
      type: Date,
      default: Date.now,
    },
    cycleEndDate: {
      type: Date,
    },
    isFoundingPartner: {
      type: Boolean,
      default: false,
    },
    foundingPartnerOfferExpiresAt: {
      type: Date,
    },
    foundingPartnerStartedAt: {
      type: Date,
    },
    foundingPartnerExpiryNoticeSentAt: {
      type: Date,
    },
    foundingPartnerHistory: [
      {
        action: {
          type: String,
          enum: ['activated', 'extended', 'ended', 'expired'],
          required: true,
        },
        at: { type: Date, default: Date.now },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        byName: { type: String },
        days: { type: Number },
        months: { type: Number },
        previousExpiry: { type: Date },
        newExpiry: { type: Date },
        note: { type: String },
      },
    ],
    autoAcceptOrders: {
      type: Boolean,
      default: false,
    },
    orderAlerts: {
      type: Boolean,
      default: true,
    },
    specialDays: [
      {
        name: { type: String, required: true },
        date: { type: String, required: true },
        description: { type: String },
        isClosed: { type: Boolean, default: false },
        open: { type: String },
        close: { type: String },
      }
    ],
    hygieneRating: {
      type: Number,
      min: 0,
      max: 5,
      default: 5,
    },
    hygieneRatedAt: {
      type: Date,
      default: Date.now,
    },
    hygieneNotes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Auto-derive country & countryCode if not set or ambiguous, and sync phone fields
restaurantSchema.pre('save', function (this: any) {
  const rest = this;

  // Keep phone fields completely in sync across legacy and modern attributes
  const phoneSync = rest.businessPhone || rest.phone || rest.phoneNumber || rest.phoneContact;
  if (phoneSync) {
    rest.businessPhone = phoneSync;
    rest.phone = phoneSync;
    rest.phoneNumber = phoneSync;
    rest.phoneContact = phoneSync;
  }

  const rawAddr = `${rest.address?.street || ''} ${rest.address?.city || ''} ${rest.address?.state || ''} ${rest.address?.country || ''}`.toLowerCase();
  const coords = rest.location?.coordinates;
  const lng = coords && Array.isArray(coords) ? coords[0] : 0;
  const lat = coords && Array.isArray(coords) ? coords[1] : 0;

  if (!rest.country || (rest.country === 'Nigeria' && rest.countryCode === 'NG')) {
    if (
      rawAddr.includes('united kingdom') ||
      rawAddr.includes('london') ||
      rawAddr.includes('england') ||
      rawAddr.includes('uk') ||
      rawAddr.includes('scotland') ||
      rawAddr.includes('wales') ||
      (lat >= 49.5 && lat <= 61.0 && lng >= -8.5 && lng <= 2.0)
    ) {
      rest.country = 'United Kingdom';
      rest.countryCode = 'GB';
      rest.isUk = true;
      rest.isNigeria = false;
      rest.isItaly = false;
    } else if (
      rawAddr.includes('italy') ||
      rawAddr.includes('italia') ||
      rawAddr.includes('rome') ||
      rawAddr.includes('roma') ||
      rawAddr.includes('milan') ||
      (lat >= 36.0 && lat <= 47.5 && lng >= 6.5 && lng <= 18.5)
    ) {
      rest.country = 'Italy';
      rest.countryCode = 'IT';
      rest.isItaly = true;
      rest.isNigeria = false;
      rest.isUk = false;
    } else {
      rest.country = 'Nigeria';
      rest.countryCode = 'NG';
      rest.isNigeria = true;
      rest.isItaly = false;
      rest.isUk = false;
    }
  }

  if (rest.address) {
    rest.address.country = rest.country;
    rest.address.countryCode = rest.countryCode;
  }

  if (!rest.baseCurrency || rest.baseCurrency === 'NGN') {
    if (rest.countryCode === 'GB' || rest.countryCode === 'UK' || rest.isUk) rest.baseCurrency = 'GBP';
    else if (rest.countryCode === 'IT' || rest.isItaly) rest.baseCurrency = 'EUR';
    else if (rest.countryCode === 'NG') rest.baseCurrency = 'NGN';
  }

  // Home Chef privacy: automatically suspend self-delivery when insurance expires
  if (rest.isHomeChef && rest.homeChefProfile?.deliveryOptions?.selfDelivery) {
    const sd = rest.homeChefProfile.deliveryOptions.selfDelivery;
    if (sd.insuranceExpiryDate && new Date(sd.insuranceExpiryDate).getTime() < Date.now()) {
      sd.enabled = false;
      sd.autoSuspended = true;
    }
  }

  // Sync isSubscribed based on subscriptionPlan
  rest.isSubscribed = Boolean(
    rest.subscriptionPlan &&
    rest.subscriptionPlan !== 'payg' &&
    rest.subscriptionStatus === 'active'
  );
});

// Indexes for geospatial and country queries
restaurantSchema.index({ location: '2dsphere' });
restaurantSchema.index({ country: 1, status: 1 });
restaurantSchema.index({ countryCode: 1, status: 1 });

const Restaurant = mongoose.model<IRestaurant>('Restaurant', restaurantSchema);

export default Restaurant;
