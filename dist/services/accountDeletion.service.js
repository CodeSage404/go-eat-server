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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const user_model_1 = __importStar(require("../models/user.model"));
const restaurant_model_1 = __importDefault(require("../models/restaurant.model"));
const riderOnboarding_model_1 = __importDefault(require("../models/riderOnboarding.model"));
const accountDeletionRequest_model_1 = __importStar(require("../models/accountDeletionRequest.model"));
const logger_1 = __importDefault(require("../utils/logger"));
/**
 * AccountDeletionService
 *
 * Processes account deletion requests that have reached their scheduled wipe time.
 * Deletion is a soft delete: the user is removed from the active platform (cannot log
 * in and is hidden from normal user lists) while a full record is retained so that
 * administrators can still retrieve the account details if needed.
 */
class AccountDeletionService {
    constructor() {
        this.cronTimer = null;
    }
    /**
     * Finds all pending deletion requests whose scheduled wipe time has elapsed and
     * processes them (soft-delete the user + clean up associated vendor/rider records).
     */
    async processDueDeletions() {
        const now = new Date();
        const dueRequests = await accountDeletionRequest_model_1.default.find({
            status: accountDeletionRequest_model_1.DeletionRequestStatus.PENDING,
            scheduledWipeAt: { $lte: now },
        });
        let processed = 0;
        for (const request of dueRequests) {
            try {
                const user = await user_model_1.default.findById(request.user);
                if (user) {
                    // Clean up associated business/onboarding records so they no longer surface
                    if (user.role === user_model_1.UserRole.VENDOR) {
                        await restaurant_model_1.default.deleteMany({ owner: user._id });
                    }
                    if (user.role === user_model_1.UserRole.RIDER) {
                        await riderOnboarding_model_1.default.deleteMany({ user: user._id });
                    }
                    // Soft delete: retain the full record for admin retrieval, but remove from active users
                    user.isDeleted = true;
                    user.deletedAt = now;
                    user.isOnline = false;
                    user.fcmToken = undefined;
                    await user.save({ validateBeforeSave: false });
                }
                request.status = accountDeletionRequest_model_1.DeletionRequestStatus.COMPLETED;
                request.wipedAt = now;
                await request.save();
                processed += 1;
                logger_1.default.info(`Processed scheduled account deletion for user ${request.user} (${request.userEmail}).`);
            }
            catch (err) {
                logger_1.default.error(`Failed to process account deletion request ${request._id}: ${err?.message || err}`);
            }
        }
        return { processed };
    }
    /**
     * Starts the recurring background timer that processes due account deletions.
     */
    startDeletionCron(intervalMs = 60 * 60 * 1000) {
        if (this.cronTimer) {
            clearInterval(this.cronTimer);
        }
        logger_1.default.info(`⏰ Account deletion background schedule active (checks every ${Math.round(intervalMs / (60 * 60 * 1000))} hour(s)).`);
        // Initial check after boot settles
        setTimeout(() => {
            this.processDueDeletions().catch(err => logger_1.default.error('Error during initial account deletion scan:', err?.message || err));
        }, 45000);
        this.cronTimer = setInterval(() => {
            this.processDueDeletions().catch(err => logger_1.default.error('Error during recurring account deletion scan:', err?.message || err));
        }, intervalMs);
    }
    stopDeletionCron() {
        if (this.cronTimer) {
            clearInterval(this.cronTimer);
            this.cronTimer = null;
        }
    }
}
exports.default = new AccountDeletionService();
