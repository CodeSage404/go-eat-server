import User, { UserStatus } from '../models/user.model';
import RiderOnboarding from '../models/riderOnboarding.model';
import emailService from './email.service';
import notificationService from './notification.service';
import { NotificationType } from '../models/userNotification.model';
import logger from '../utils/logger';

class BirthdayService {
  private cronTimer: NodeJS.Timeout | null = null;

  /**
   * Parses a flexible date string (YYYY-MM-DD, DD/MM/YYYY, ISO, etc.) into month (1-12) and day (1-31).
   */
  private parseDobMonthDay(raw?: Date | string | null): { month: number; day: number } | null {
    if (!raw) return null;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      return { month: raw.getUTCMonth() + 1, day: raw.getUTCDate() };
    }
    const str = String(raw).trim();
    if (!str || str.toLowerCase() === 'not provided') return null;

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
  public async checkBirthdaysAndCelebrate(): Promise<{ scannedCount: number; celebratedCount: number }> {
    const now = new Date();
    const todayMonth = now.getUTCMonth() + 1;
    const todayDay = now.getUTCDate();
    const currentYear = now.getUTCFullYear();

    logger.info(`🎂 Running daily birthday check for ${currentYear}-${String(todayMonth).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}...`);

    let celebratedCount = 0;

    // 1. Find users with User.dateOfBirth matching today's month & day who haven't been wished this year
    const usersWithDob = await User.find({
      dateOfBirth: { $exists: true, $ne: null },
      isVerified: true,
      isDeleted: { $ne: true },
      status: { $ne: UserStatus.SUSPENDED },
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

    const celebratedUserIds = new Set<string>();

    for (const user of usersWithDob) {
      await this.celebrateUser(user, currentYear);
      celebratedUserIds.add(String(user._id));
      celebratedCount++;
    }

    // 2. Also check riders who supplied dob in RiderOnboarding (and sync it to User.dateOfBirth)
    try {
      const riderRecords = await RiderOnboarding.find({
        dob: { $exists: true, $nin: ['', 'Not provided'] },
      })
        .select('user dob')
        .lean();

      for (const rec of riderRecords) {
        if (!rec.user) continue;
        const uid = String(rec.user);
        if (celebratedUserIds.has(uid)) continue;

        const md = this.parseDobMonthDay(rec.dob);
        if (!md || md.month !== todayMonth || md.day !== todayDay) continue;

        const user = await User.findById(uid);
        if (
          !user ||
          !user.isVerified ||
          user.isDeleted ||
          user.status === UserStatus.SUSPENDED ||
          (user.lastBirthdayEmailYear && user.lastBirthdayEmailYear >= currentYear)
        ) {
          continue;
        }

        await this.celebrateUser(user, currentYear);
        celebratedUserIds.add(uid);
        celebratedCount++;
      }
    } catch (err: any) {
      logger.warn(`⚠️ Rider birthday scan warning: ${err?.message || err}`);
    }

    logger.info(`🎉 Birthday check complete: ${celebratedCount} user(s) wished a happy birthday.`);
    return {
      scannedCount: usersWithDob.length,
      celebratedCount,
    };
  }

  private async celebrateUser(user: any, currentYear: number): Promise<void> {
    try {
      const displayName = user.name?.trim().split(' ')[0] || 'Friend';
      const isItalian = Boolean(user.isItaly || String(user.country || '').toLowerCase().includes('ital'));

      if (user.email) {
        await emailService.sendBirthdayWishes(user.email, {
          name: displayName,
          isItalian,
          actionUrl: 'https://goeatone.com',
        });
      }

      const notifTitle = isItalian ? `Buon Compleanno, ${displayName}! 🎂` : `Happy Birthday, ${displayName}! 🎂`;
      const notifBody = isItalian
        ? 'Tanti auguri da tutto il team GoEatOne! Festeggia oggi con i tuoi piatti preferiti.'
        : 'Wishing you a joyful birthday from everyone at GoEatOne! Treat yourself to something delicious today.';

      await notificationService.sendNotification(
        String(user._id),
        notifTitle,
        notifBody,
        { type: 'BIRTHDAY_WISH', action: 'EXPLORE_OUTLETS' },
        NotificationType.PROMOTION
      );

      user.lastBirthdayEmailYear = currentYear;
      await user.save({ validateBeforeSave: false });
    } catch (err: any) {
      logger.error(`❌ Failed sending birthday wish to user ${user._id}:`, err?.message || err);
    }
  }

  /**
   * Starts the daily recurring birthday wishes job (checks every 6 hours to catch timezone rollovers,
   * while lastBirthdayEmailYear strictly guarantees each user is only wished once per year).
   */
  public startBirthdayCron(intervalMs: number = 6 * 60 * 60 * 1000): void {
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
    }

    logger.info(`🎂 Birthday wishes scheduler active (checking every ${Math.round(intervalMs / (60 * 60 * 1000))} hours).`);

    setTimeout(() => {
      this.checkBirthdaysAndCelebrate().catch((err) =>
        logger.error('Error during initial birthday check:', err?.message || err)
      );
    }, 45000);

    this.cronTimer = setInterval(() => {
      this.checkBirthdaysAndCelebrate().catch((err) =>
        logger.error('Error during recurring birthday check:', err?.message || err)
      );
    }, intervalMs);
  }

  public stopBirthdayCron(): void {
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
      this.cronTimer = null;
    }
  }
}

export default new BirthdayService();
