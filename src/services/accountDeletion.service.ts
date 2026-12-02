import User, { UserRole } from '../models/user.model';
import Restaurant from '../models/restaurant.model';
import RiderOnboarding from '../models/riderOnboarding.model';
import AccountDeletionRequest, { DeletionRequestStatus } from '../models/accountDeletionRequest.model';
import logger from '../utils/logger';

/**
 * AccountDeletionService
 *
 * Processes account deletion requests that have reached their scheduled wipe time.
 * Deletion is a soft delete: the user is removed from the active platform (cannot log
 * in and is hidden from normal user lists) while a full record is retained so that
 * administrators can still retrieve the account details if needed.
 */
class AccountDeletionService {
  private cronTimer: NodeJS.Timeout | null = null;

  /**
   * Finds all pending deletion requests whose scheduled wipe time has elapsed and
   * processes them (soft-delete the user + clean up associated vendor/rider records).
   */
  public async processDueDeletions(): Promise<{ processed: number }> {
    const now = new Date();

    const dueRequests = await AccountDeletionRequest.find({
      status: DeletionRequestStatus.PENDING,
      scheduledWipeAt: { $lte: now },
    });

    let processed = 0;

    for (const request of dueRequests) {
      try {
        const user = await User.findById(request.user);

        if (user) {
          // Clean up associated business/onboarding records so they no longer surface
          if (user.role === UserRole.VENDOR) {
            await Restaurant.deleteMany({ owner: user._id });
          }
          if (user.role === UserRole.RIDER) {
            await RiderOnboarding.deleteMany({ user: user._id });
          }

          // Soft delete: retain the full record for admin retrieval, but remove from active users
          user.isDeleted = true;
          user.deletedAt = now;
          user.isOnline = false;
          user.fcmToken = undefined;
          await user.save({ validateBeforeSave: false });
        }

        request.status = DeletionRequestStatus.COMPLETED;
        request.wipedAt = now;
        await request.save();

        processed += 1;
        logger.info(`Processed scheduled account deletion for user ${request.user} (${request.userEmail}).`);
      } catch (err: any) {
        logger.error(`Failed to process account deletion request ${request._id}: ${err?.message || err}`);
      }
    }

    return { processed };
  }

  /**
   * Starts the recurring background timer that processes due account deletions.
   */
  public startDeletionCron(intervalMs: number = 60 * 60 * 1000): void {
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
    }

    logger.info(`⏰ Account deletion background schedule active (checks every ${Math.round(intervalMs / (60 * 60 * 1000))} hour(s)).`);

    // Initial check after boot settles
    setTimeout(() => {
      this.processDueDeletions().catch(err =>
        logger.error('Error during initial account deletion scan:', err?.message || err)
      );
    }, 45000);

    this.cronTimer = setInterval(() => {
      this.processDueDeletions().catch(err =>
        logger.error('Error during recurring account deletion scan:', err?.message || err)
      );
    }, intervalMs);
  }

  public stopDeletionCron(): void {
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
      this.cronTimer = null;
    }
  }
}

export default new AccountDeletionService();
