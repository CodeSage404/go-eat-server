"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_middleware_1 = require("../middleware/auth.middleware");
const user_model_1 = require("../models/user.model");
const foundingPartner_controller_1 = __importDefault(require("../controllers/foundingPartner.controller"));
const router = (0, express_1.Router)();
router.use(auth_middleware_1.protect);
// A partner's own listing allowance and programme status
router.get('/me', (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.VENDOR, user_model_1.UserRole.ADMIN), foundingPartner_controller_1.default.getMyAllowance);
// Product visibility controls
router.patch('/products/visibility', (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.VENDOR), foundingPartner_controller_1.default.bulkSetVisibility);
router.patch('/products/:productId/visibility', (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.VENDOR), foundingPartner_controller_1.default.setProductVisibility);
exports.default = router;
