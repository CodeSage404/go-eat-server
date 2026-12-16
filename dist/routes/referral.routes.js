"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const referral_controller_1 = __importDefault(require("../controllers/referral.controller"));
const auth_middleware_1 = require("../middleware/auth.middleware");
const router = (0, express_1.Router)();
// Public: validate a referral code entered on the registration form
router.get('/validate/:code', referral_controller_1.default.validateCode);
router.get('/validate', referral_controller_1.default.validateCode);
// Field marketer portal (authenticated field marketer account)
router.get('/portal', auth_middleware_1.protect, referral_controller_1.default.getPortal);
exports.default = router;
