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
const riderOnboarding_model_1 = __importDefault(require("../models/riderOnboarding.model"));
const email_service_1 = __importDefault(require("./email.service"));
const notification_service_1 = __importDefault(require("./notification.service"));
const userNotification_model_1 = require("../models/userNotification.model");
const logger_1 = __importDefault(require("../utils/logger"));
class BirthdayService {
    constructor() {
        this.cronTimer = null;
    }
    /**
     * Parses a flexible date string (YYYY-MM-DD, DD/MM/YYYY, ISO, etc.) into month (1-12) and day (1-31).
     */
    parseDobMonthDay(raw) {
        if (!raw)
            return null;
        if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
            return { month: raw.getUTCMonth() + 1, day: raw.getUTCDate() };
        }
        const str = String(raw).trim();
        if (!str || str.toLowerCase() === 'not provided')
            return null;
        // DD/MM/YYYY or DD-MM-YYYY
        const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        if (dmy) {
            const day = Number(dmy[1]);
            const month = Number(dmy[2]);
            if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
                return { month, day };
            }
        }
        const parsed = new Date(str);
        if (!Number.isNaN(parsed.getTime())) {
            return { month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate() };
        }
        return null;
    }
    /**
     * Scans active verified users celebrating their birthday today and sends
     * a warm birthday email + push/in-app wish (capped strictly to once per year).
     */
    async checkBirthdaysAndCelebrate() {
        const now = new Date();
        const todayMonth = now.getUTCMonth() + 1;
        const todayDay = now.getUTCDate();
        const currentYear = now.getUTCFullYear();
        logger_1.default.info(`🎂 Running daily birthday check for ${currentYear}-${String(todayMonth).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}...`);
        let celebratedCount = 0;
        // 1. Find users with User.dateOfBirth matching today's month & day who haven't been wished this year
        const usersWithDob = await user_model_1.default.find({
            dateOfBirth: { $exists: true, $ne: null },
            isVerified: true,
            isDeleted: { $ne: true },
            status: { $ne: user_model_1.UserStatus.SUSPENDED },
            $or: [
                { lastBirthdayEmailYear: { $exists: false } },
                { lastBirthdayEmailYear: null },
                { lastBirthdayEmailYear: { $lt: currentYear } },
            ],
            $expr: {
                $and: [
                    { $eq: [{ $month: '$dateOfBirth' }, todayMonth] },
                    { $eq: [{ $dayOfMonth: '$dateOfBirth' }, todayDay] },
                ],
            },
        }).limit(500);
        const celebratedUserIds = new Set();
        for (const user of usersWithDob) {
            await this.celebrateUser(user, currentYear);
            celebratedUserIds.add(String(user._id));
            celebratedCount++;
        }
        // 2. Also check riders who supplied dob in RiderOnboarding (and sync it to User.dateOfBirth)
        try {
            const riderRecords = await riderOnboarding_model_1.default.find({
                dob: { $exists: true, $nin: ['', 'Not provided'] },
            })
                .select('user dob')
                .lean();
            for (const rec of riderRecords) {
                if (!rec.user)
                    continue;
                const uid = String(rec.user);
                if (celebratedUserIds.has(uid))
                    continue;
                const md = this.parseDobMonthDay(rec.dob);
                if (!md || md.month !== todayMonth || md.day !== todayDay)
                    continue;
                const user = await user_model_1.default.findById(uid);
                if (!user ||
                    !user.isVerified ||
                    user.isDeleted ||
                    user.status === user_model_1.UserStatus.SUSPENDED ||
                    (user.lastBirthdayEmailYear && user.lastBirthdayEmailYear >= currentYear)) {
                    continue;
                }
                await this.celebrateUser(user, currentYear);
                celebratedUserIds.add(uid);
                celebratedCount++;
            }
        }
        catch (err) {
            logger_1.default.warn(`⚠️ Rider birthday scan warning: ${err?.message || err}`);
        }
        logger_1.default.info(`🎉 Birthday check complete: ${celebratedCount} user(s) wished a happy birthday.`);
        return {
            scannedCount: usersWithDob.length,
            celebratedCount,
        };
    }
    async celebrateUser(user, currentYear) {
        try {
            const displayName = user.name?.trim().split(' ')[0] || 'Friend';
            const isItalian = Boolean(user.isItaly || String(user.country || '').toLowerCase().includes('ital'));
            if (user.email) {
                await email_service_1.default.sendBirthdayWishes(user.email, {
                    name: displayName,
                    isItalian,
                    actionUrl: 'https://goeatone.com',
                });
            }
            const notifTitle = isItalian ? `Buon Compleanno, ${displayName}! 🎂` : `Happy Birthday, ${displayName}! 🎂`;
            const notifBody = isItalian
                ? 'Tanti auguri da tutto il team GoEatOne! Festeggia oggi con i tuoi piatti preferiti.'
                : 'Wishing you a joyful birthday from everyone at GoEatOne! Treat yourself to something delicious today.';
            await notification_service_1.default.sendNotification(String(user._id), notifTitle, notifBody, { type: 'BIRTHDAY_WISH', action: 'EXPLORE_OUTLETS' }, userNotification_model_1.NotificationType.PROMOTION);
            user.lastBirthdayEmailYear = currentYear;
            await user.save({ validateBeforeSave: false });
        }
        catch (err) {
            logger_1.default.error(`❌ Failed sending birthday wish to user ${user._id}:`, err?.message || err);
        }
    }
    /**
     * Starts the daily recurring birthday wishes job (checks every 6 hours to catch timezone rollovers,
     * while lastBirthdayEmailYear strictly guarantees each user is only wished once per year).
     */
    startBirthdayCron(intervalMs = 6 * 60 * 60 * 1000) {
        if (this.cronTimer) {
            clearInterval(this.cronTimer);
        }
        logger_1.default.info(`🎂 Birthday wishes scheduler active (checking every ${Math.round(intervalMs / (60 * 60 * 1000))} hours).`);
        setTimeout(() => {
            this.checkBirthdaysAndCelebrate().catch((err) => logger_1.default.error('Error during initial birthday check:', err?.message || err));
        }, 45000);
        this.cronTimer = setInterval(() => {
            this.checkBirthdaysAndCelebrate().catch((err) => logger_1.default.error('Error during recurring birthday check:', err?.message || err));
        }, intervalMs);
    }
    stopBirthdayCron() {
        if (this.cronTimer) {
            clearInterval(this.cronTimer);
            this.cronTimer = null;
        }
    }
}
exports.default = new BirthdayService();
