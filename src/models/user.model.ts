import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

export enum UserRole {
  CUSTOMER = 'customer',
  VENDOR = 'vendor',
  RIDER = 'rider',
  ADMIN = 'admin',
  STAFF = 'staff',
}

export enum UserStatus {
  ACTIVE = 'active',
  PENDING = 'pending',
  SUSPENDED = 'suspended',
}

export interface IUser extends Document {
  name: string;
  email: string;
  password?: string;
  role: UserRole;
  status: UserStatus;
  isDeleted?: boolean;
  deletedAt?: Date;
  phoneNumber?: string;
  customRole?: string;
  restaurantId?: mongoose.Types.ObjectId;
  profileImage?: string;
  fcmToken?: string;
  notificationsEnabled: boolean;
  notificationPreferences?: {
    email: boolean;
    push: boolean;
    inApp: boolean;
  };
  googleId?: string;
  appleId?: string;
  isVerified: boolean;
  isOnline: boolean;
  dateOfBirth?: Date;
  lastBirthdayEmailYear?: number;
  hasUsedFirstBiteFreeOrder?: boolean;
  riderVerificationStatus?: 'pending' | 'unsubmitted' | 'under_review' | 'action_required' | 'approved' | 'rejected' | 'suspended';
  hasSkippedRiderOnboarding?: boolean;
  vehicleType?: string;
  vehicleNumber?: string;
  vehicleSpecs?: {
    topSpeed?: number;
    deliveryRange?: number;
    cargoCapacity?: number;
    fuelCost?: number;
    batteryCapacity?: number;
  };
  location?: {
    type: 'Point';
    coordinates: [number, number];
  };
  savedAddresses: Array<{
    label: string;
    address: string;
    location: {
      type: 'Point';
      coordinates: [number, number];
    };
    isDefault: boolean;
  }>;
  favorites: mongoose.Types.ObjectId[];
  referralCode: string;
  referredBy?: mongoose.Types.ObjectId;
  referralMarketer?: mongoose.Types.ObjectId;
  referralCodeUsed?: string;
  referralCount: number;
  referralEarnings: number;
  country: string;
  countryCode?: string;
  isNigeria: boolean;
  isItaly: boolean;
  isUk: boolean;
  adminRegion?: string;
  hasChangedPassword?: boolean;
  passwordChangedAt?: Date;
  lastLoginAt?: Date;
  lastActiveAt?: Date;
  lastLoginDevice?: {
    deviceId?: string;
    deviceName?: string;
    platform?: string;
    userAgent?: string;
    ipAddress?: string;
    loggedInAt: Date;
  };
  knownDevices?: Array<{
    deviceId?: string;
    deviceName?: string;
    platform?: string;
    userAgent?: string;
    ipAddress?: string;
    firstSeenAt: Date;
    lastSeenAt: Date;
  }>;
  lastInactivityAlertAt?: Date;
  lastPromotionalNotificationAt?: Date;
  lastPromotionalThemeIndex?: number;
  responsiblePurchasing?: {
    spendingLimit?: {
      enabled: boolean;
      amount?: number;
      period: 'week' | 'month';
      currencyCode?: string;
    };
    orderLimit?: {
      enabled: boolean;
      maxOrders?: number;
      period: 'week' | 'month';
    };
    takeABreak?: {
      enabled: boolean;
      activeUntil?: Date;
      durationDays?: number;
    };
    selfExclusion?: {
      enabled: boolean;
      activeUntil?: Date;
    };
    buddy?: {
      name: string;
      contact: string;
      relationship?: string;
      status: 'pending' | 'active' | 'declined';
      is18PlusConfirmed: boolean;
      invitedAt?: Date;
      acceptedAt?: Date;
      inviteToken?: string;
    };
  };
  hasWithdrawalPin?: boolean;
  withdrawalPin?: string;
  withdrawalPinFailedAttempts?: number;
  withdrawalPinLockedUntil?: Date | null;
  failedLoginAttempts?: number;
  lockUntil?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(password: string): Promise<boolean>;
  compareWithdrawalPin?(pin: string): Promise<boolean>;
  hasChangedPasswordAfter?(jwtTimestamp: number): boolean;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      trim: true,
    },
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [
        function (this: any) {
          return !this.googleId && !this.appleId;
        },
        'Please provide a password',
      ],
      minlength: 8,
      select: false, // Don't return password by default
    },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.CUSTOMER,
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.ACTIVE,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
    },
    phoneNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    customRole: {
      type: String,
      lowercase: true,
      trim: true,
    },
    restaurantId: {
      type: Schema.Types.ObjectId,
      ref: 'Restaurant',
    },
    profileImage: {
      type: String,
      default: 'default-profile.png',
    },
    fcmToken: {
      type: String,
      trim: true,
    },
    notificationsEnabled: {
      type: Boolean,
      default: true,
    },
    notificationPreferences: {
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },
    appleId: {
      type: String,
      unique: true,
      sparse: true,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    hasUsedFirstBiteFreeOrder: {
      type: Boolean,
      default: false,
    },
    riderVerificationStatus: {
      type: String,
      enum: ['pending', 'unsubmitted', 'under_review', 'action_required', 'approved', 'rejected', 'suspended'],
      default: 'pending',
    },
    hasSkippedRiderOnboarding: {
      type: Boolean,
      default: false,
    },
    vehicleType: {
      type: String,
      trim: true,
    },
    vehicleNumber: {
      type: String,
      trim: true,
    },
    vehicleSpecs: {
      topSpeed: { type: Number },
      deliveryRange: { type: Number },
      cargoCapacity: { type: Number },
      fuelCost: { type: Number },
      batteryCapacity: { type: Number },
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
      },
    },
    savedAddresses: [
      {
        label: { type: String, required: true }, // e.g., 'Home', 'Work'
        address: { type: String, required: true },
        location: {
          type: {
            type: String,
            enum: ['Point'],
            default: 'Point',
          },
          coordinates: [Number],
        },
        isDefault: { type: Boolean, default: false },
      },
    ],
    favorites: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Restaurant',
      },
    ],
    referralCode: {
      type: String,
      unique: true,
      sparse: true,
    },
    referredBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    referralMarketer: {
      type: Schema.Types.ObjectId,
      ref: 'FieldMarketer',
      default: null,
    },
    referralCodeUsed: {
      type: String,
      uppercase: true,
      trim: true,
    },
    referralCount: {
      type: Number,
      default: 0,
    },
    referralEarnings: {
      type: Number,
      default: 0,
    },
    country: {
      type: String,
      enum: ['Nigeria', 'Italy', 'UK', 'United Kingdom', 'Other'],
      default: 'Nigeria',
    },
    countryCode: {
      type: String,
      trim: true,
      uppercase: true,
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
    adminRegion: {
      type: String,
      enum: ['ALL', 'Nigeria', 'Italy', 'UK'],
      default: 'ALL',
    },
    hasChangedPassword: {
      type: Boolean,
      default: false,
    },
    passwordChangedAt: {
      type: Date,
    },
    lastLoginAt: {
      type: Date,
    },
    lastActiveAt: {
      type: Date,
    },
    lastLoginDevice: {
      deviceId: { type: String, trim: true },
      deviceName: { type: String, trim: true },
      platform: { type: String, trim: true },
      userAgent: { type: String, trim: true },
      ipAddress: { type: String, trim: true },
      loggedInAt: { type: Date },
    },
    knownDevices: [
      {
        deviceId: { type: String, trim: true },
        deviceName: { type: String, trim: true },
        platform: { type: String, trim: true },
        userAgent: { type: String, trim: true },
        ipAddress: { type: String, trim: true },
        firstSeenAt: { type: Date, default: Date.now },
        lastSeenAt: { type: Date, default: Date.now },
      },
    ],
    lastInactivityAlertAt: {
      type: Date,
    },
    dateOfBirth: {
      type: Date,
    },
    lastBirthdayEmailYear: {
      type: Number,
    },
    lastPromotionalNotificationAt: {
      type: Date,
    },
    lastPromotionalThemeIndex: {
      type: Number,
      default: 0,
    },
    responsiblePurchasing: {
      spendingLimit: {
        enabled: { type: Boolean, default: false },
        amount: { type: Number },
        period: { type: String, enum: ['week', 'month'], default: 'week' },
        currencyCode: { type: String, default: 'GBP' },
      },
      orderLimit: {
        enabled: { type: Boolean, default: false },
        maxOrders: { type: Number },
        period: { type: String, enum: ['week', 'month'], default: 'week' },
      },
      takeABreak: {
        enabled: { type: Boolean, default: false },
        activeUntil: { type: Date },
        durationDays: { type: Number, default: 0 },
      },
      selfExclusion: {
        enabled: { type: Boolean, default: false },
        activeUntil: { type: Date },
      },
      buddy: {
        name: { type: String, trim: true },
        contact: { type: String, trim: true },
        relationship: { type: String, trim: true },
        status: { type: String, enum: ['pending', 'active', 'declined'], default: 'pending' },
        is18PlusConfirmed: { type: Boolean, default: false },
        invitedAt: { type: Date, default: Date.now },
        acceptedAt: { type: Date },
        inviteToken: { type: String, index: true },
      },
    },
    hasWithdrawalPin: {
      type: Boolean,
      default: false,
    },
    withdrawalPin: {
      type: String,
      select: false, // Don't return withdrawal pin hash by default
    },
    withdrawalPinFailedAttempts: {
      type: Number,
      default: 0,
    },
    withdrawalPinLockedUntil: {
      type: Date,
      default: null,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving + generate referralCode + sync regional booleans
userSchema.pre('save', async function () {
  const codeUpper = String(this.countryCode || '').trim().toUpperCase();
  const countryLower = String(this.country || '').trim().toLowerCase();

  if (codeUpper === 'IT' || countryLower === 'italy' || countryLower === 'italia') {
    this.country = 'Italy';
    this.countryCode = 'IT';
    this.isItaly = true;
    this.isUk = false;
    this.isNigeria = false;
  } else if (
    codeUpper === 'GB' ||
    codeUpper === 'UK' ||
    countryLower === 'uk' ||
    countryLower === 'united kingdom'
  ) {
    this.country = 'United Kingdom';
    this.countryCode = 'GB';
    this.isUk = true;
    this.isItaly = false;
    this.isNigeria = false;
  } else if (codeUpper === 'NG' || countryLower === 'nigeria') {
    this.country = 'Nigeria';
    this.countryCode = 'NG';
    this.isNigeria = true;
    this.isItaly = false;
    this.isUk = false;
  }
  if (!this.referralCode) {
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    this.referralCode = `GE-${randomHex}`;
  }
  // Hash withdrawal pin if modified
  if (this.isModified('withdrawalPin') && this.withdrawalPin) {
    this.withdrawalPin = await bcrypt.hash(this.withdrawalPin, 12);
    this.hasWithdrawalPin = true;
  }

  if (!this.isModified('password') || !this.password) return;

  // 12 rounds bcrypt hash for hardened security
  this.password = await bcrypt.hash(this.password, 12);

  if (!this.isNew) {
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }
});

// Instance method to compare password
userSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  return await bcrypt.compare(candidatePassword, this.password!);
};

// Instance method to compare withdrawal PIN
userSchema.methods.compareWithdrawalPin = async function (candidatePin: string): Promise<boolean> {
  if (!this.withdrawalPin) return false;
  return await bcrypt.compare(candidatePin, this.withdrawalPin);
};

// Check if user changed password after JWT was issued
userSchema.methods.hasChangedPasswordAfter = function (jwtTimestamp: number): boolean {
  if (this.passwordChangedAt) {
    const changedTimestamp = parseInt((this.passwordChangedAt.getTime() / 1000).toString(), 10);
    return jwtTimestamp < changedTimestamp;
  }
  return false;
};

// Indexes for fast lookup, regional filtering, & geospatial queries
userSchema.index({ location: '2dsphere' });
userSchema.index({ country: 1 });
userSchema.index({ isNigeria: 1 });
userSchema.index({ isItaly: 1 });
userSchema.index({ isUk: 1 });
userSchema.index({ lastActiveAt: 1 });
userSchema.index({ lastInactivityAlertAt: 1 });
userSchema.index({ lastPromotionalNotificationAt: 1 });

const User = mongoose.model<IUser>('User', userSchema);

export default User;
