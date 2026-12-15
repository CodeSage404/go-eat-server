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
const categorySchema = new mongoose_1.Schema({
    name: {
        type: String,
        required: [true, 'Category name is required'],
        trim: true,
    },
    slug: {
        type: String,
        trim: true,
        lowercase: true,
    },
    image: {
        type: String,
        trim: true,
    },
    icon: {
        type: String,
        trim: true,
    },
    restaurant: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'Restaurant',
        required: false,
    },
    description: {
        type: String,
        trim: true,
    },
    order: {
        type: Number,
        default: 0,
    },
    sortOrder: {
        type: Number,
        default: 0,
    },
    systemCode: {
        type: String,
        trim: true,
        uppercase: true,
        index: true,
    },
    categoryKind: {
        type: String,
        enum: ['OUTLET', 'MENU'],
        default: 'MENU',
        index: true,
    },
    sellingModel: {
        type: String,
        enum: ['FOOD_MENU', 'RETAIL_PRODUCT'],
        default: 'FOOD_MENU',
        index: true,
    },
    parentId: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'Category',
        default: null,
        index: true,
    },
    isSystemPermanent: {
        type: Boolean,
        default: false,
        index: true,
    },
    isGlobal: {
        type: Boolean,
        default: true,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    country: {
        type: String,
        index: true,
    },
    countryCode: {
        type: String,
        index: true,
    },
}, {
    timestamps: true,
});
// Index for fast search
categorySchema.index({ name: 1, isGlobal: 1 });
categorySchema.index({ systemCode: 1 }, { unique: false, sparse: true });
categorySchema.index({ parentId: 1 });
const Category = mongoose_1.default.model('Category', categorySchema);
exports.default = Category;
