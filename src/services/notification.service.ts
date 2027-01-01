import mongoose from 'mongoose';
import admin from 'firebase-admin';
import logger from '../utils/logger';
import User from '../models/user.model';
import UserNotification, { NotificationType } from '../models/userNotification.model';
import { emitToUser } from '../io';
import { NOTIFICATION_MESSAGES, SOCKET_EVENTS } from '../types/constants';

// Initialize Firebase Admin with robust check for placeholder values
if (process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.FIREBASE_SERVICE_ACCOUNT.startsWith('your_')) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    logger.info('🔥 Firebase Admin initialized');
  } catch (error) {
    logger.warn('❌ Firebase initialization failed: Invalid JSON in FIREBASE_SERVICE_ACCOUNT environment variable.');
  }
} else {
  logger.warn('⚠️ Firebase service account not configured or using placeholder. Push notifications will be disabled.');
}

class NotificationService {
  /**
   * Send notification via Socket.io + Push (FCM) + persist to DB
   */
  async sendNotification(
    userId: string,
    title: string,
    body: string,
    data: any = {},
    type: NotificationType = NotificationType.SYSTEM
  ) {
    // 1. Persist to database for in-app inbox
    try {
      const notification = await UserNotification.create({
        user: userId,
        title,
        body,
        type,
        orderId: (data.orderId && mongoose.Types.ObjectId.isValid(data.orderId)) ? new mongoose.Types.ObjectId(data.orderId) : undefined,
        data,
      });

      // 2. Send via Socket.io (Real-time in-app) — include the full doc so the client can render it
      emitToUser(userId, SOCKET_EVENTS.NOTIFICATION, {
        _id: notification._id,
        title,
        body,
        type: notification.type,
        isRead: false,
        orderId: data.orderId,
        data,
        createdAt: notification.createdAt,
      });
    } catch (err) {
      logger.error('❌ Error persisting notification:', err);
      // Still try socket even if DB fails
      emitToUser(userId, SOCKET_EVENTS.NOTIFICATION, {
        _id: new mongoose.Types.ObjectId().toString(),
        title,
        body,
        type: data.type || 'system',
        isRead: false,
        orderId: data.orderId,
        data,
        createdAt: new Date().toISOString(),
      });
    }

    // 3. Send via Push Notification (Expo or Native FCM)
    try {
      const user = await User.findById(userId);
      const pushAllowed = user && user.fcmToken && user.notificationsEnabled !== false && user.notificationPreferences?.push !== false;
      if (pushAllowed && user && user.fcmToken) {
        const isCallNotif = data?.type === 'incoming_call' || data?.type === 'incoming_zego_call' || data?.isVoip;
        const isMissedCall = data?.type === 'missed_call';
        const isVendor = user.role === 'vendor';
        const isRider = user.role === 'rider';
        const isVendorNewOrder = isVendor && data?.type === 'NEW_ORDER';
        const isRiderNewRequest = isRider && (data?.type === 'RIDER_JOB' || data?.type === 'NEW_ORDER' || data?.type === 'DELIVERY_ALERTS');

        const channelId = (isCallNotif || isMissedCall)
          ? 'incoming_calls'
          : isVendorNewOrder
          ? 'order_alerts_v2'
          : (isVendor && data?.type === 'ORDER_UPDATE')
          ? 'order_alerts'
          : isRiderNewRequest
          ? 'delivery_alerts_v2'
          : 'default';

        // Custom push notification sound for background alerts
        const expoSound = isVendorNewOrder
          ? 'partner_order_notification.wav'
          : isRiderNewRequest
          ? 'rider_order_notification.wav'
          : 'default';
        const androidSound = isVendorNewOrder
          ? 'partner_order_notification'
          : isRiderNewRequest
          ? 'rider_order_notification'
          : 'default';
        const apnsSound = expoSound;

        // Normalize Expo token in case of client typos or variations
        const rawToken = user.fcmToken.trim();
        const normalizedToken = rawToken.replace(/^Exponn+entPushToken/i, 'ExponentPushToken');
        const isExpoToken =
          /PushToken\[.*\]/i.test(normalizedToken) ||
          normalizedToken.startsWith('ExponentPushToken') ||
          normalizedToken.startsWith('ExpoPushToken');

        if (isExpoToken) {
          // Send via Expo Push API with high priority, custom sound, and badge for iOS & Android
          const expoMessage: Record<string, any> = {
            to: normalizedToken,
            sound: expoSound,
            title,
            body,
            data: { ...(data || {}), orderId: data?.orderId },
            priority: 'high',
            channelId,
            badge: 1,
            _displayInForeground: true,
            ...(isCallNotif ? { categoryId: 'INCOMING_CALL' } : (isMissedCall ? { categoryId: 'MISSED_CALL' } : {})),
          };
          const response = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Accept-encoding': 'gzip, deflate',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(expoMessage),
          });
          const expoResult: any = await response.json();
          const ticket = Array.isArray(expoResult?.data) ? expoResult.data[0] : expoResult?.data;
          if (ticket?.status === 'error') {
            logger.warn(`⚠️ Expo push notification delivery error for user ${userId}: ${ticket.message || 'Delivery error'} (${ticket.details?.error || 'Unknown'})`);
          } else {
            logger.info(`📲 Expo push notification successfully dispatched to user ${userId} (${user.email || user.phoneNumber}):`, ticket || expoResult);
          }
        } else if (/^[0-9a-fA-F]{64}$/.test(user.fcmToken)) {
          // Raw 64-character APNs device token detected (sent from a legacy or misconfigured iOS client)
          logger.warn(`⚠️ User ${userId} has a raw 64-char APNs token (${user.fcmToken.substring(0, 8)}...). Firebase Admin cannot deliver directly to raw APNs tokens without FCM mapping. Client must register with ExpoPushToken.`);
        } else if (admin.apps?.length) {
          // Ensure all data values are strictly strings for FCM specifications
          const stringifiedData: Record<string, string> = {
            click_action: isCallNotif ? 'INCOMING_CALL' : (isMissedCall ? 'MISSED_CALL' : 'FLUTTER_NOTIFICATION_CLICK'),
          };
          if (data && typeof data === 'object') {
            for (const [k, v] of Object.entries(data)) {
              if (v !== undefined && v !== null) {
                stringifiedData[k] = typeof v === 'string' ? v : (typeof v === 'object' ? JSON.stringify(v) : String(v));
              }
            }
          }

          // Send via Native Firebase FCM
          const message: any = {
            notification: { title, body },
            data: stringifiedData,
            token: user.fcmToken,
            android: {
              priority: 'high',
              notification: {
                sound: androidSound,
                channelId,
                priority: 'max',
                ...(isCallNotif ? { clickAction: 'INCOMING_CALL' } : {}),
              },
            },
            apns: {
              payload: {
                aps: {
                  sound: apnsSound,
                  badge: 1,
                  'content-available': 1,
                  ...(isCallNotif ? { category: 'INCOMING_CALL' } : {}),
                },
              },
            },
          };

          const fcmResponse = await admin.messaging().send(message);
          logger.info(`📲 Native FCM push notification sent to user: ${userId} (${user.email || user.phoneNumber}). MessageID: ${fcmResponse}`);
        }
      }
    } catch (error: any) {
      logger.error(`❌ Error sending push notification: [${error?.code || 'UNKNOWN'}] ${error?.message || error}`);
    }
  }

  /**
   * Notify vendor/outlet about a new incoming order
   */
  async notifyNewOrder(userId: string, orderId: string) {
    await this.sendNotification(
      userId,
      NOTIFICATION_MESSAGES.ORDER.NEW_VENDOR.TITLE,
      NOTIFICATION_MESSAGES.ORDER.NEW_VENDOR.BODY,
      { orderId, type: 'NEW_ORDER' },
      NotificationType.NEW_ORDER
    );
  }

  /**
   * Notify customer about their order status change
   */
  async notifyOrderStatusUpdate(userId: string, orderId: string, message: string) {
    await this.sendNotification(
      userId,
      NOTIFICATION_MESSAGES.ORDER.STATUS_UPDATE.TITLE,
      message,
      { orderId, type: 'ORDER_UPDATE' },
      NotificationType.ORDER_UPDATE
    );
  }

  /**
   * Notify vendor/outlet about an order status change on their outlet
   */
  async notifyVendorOrderUpdate(vendorUserId: string, orderId: string, status: string, statusMessage: string) {
    await this.sendNotification(
      vendorUserId,
      `Order Update`,
      statusMessage,
      { orderId, status, type: 'ORDER_UPDATE' },
      NotificationType.ORDER_UPDATE
    );
  }

  /**
   * Notify both customer and vendor that an order has been dispatched (rider picked up)
   */
  async notifyOrderDispatched(customerId: string, vendorUserId: string, orderId: string) {
    // Customer gets "Your order is on its way!"
    await this.sendNotification(
      customerId,
      NOTIFICATION_MESSAGES.ORDER.RIDER_ASSIGNED.TITLE,
      'Your order has been picked up and is on its way to you!',
      { orderId, status: 'out_for_delivery', type: 'ORDER_UPDATE' },
      NotificationType.ORDER_UPDATE
    );

    // Vendor gets "Order dispatched"
    await this.sendNotification(
      vendorUserId,
      'Order Dispatched',
      `Order #${orderId.substring(0, 6)} has been picked up by the courier.`,
      { orderId, status: 'out_for_delivery', type: 'ORDER_UPDATE' },
      NotificationType.ORDER_UPDATE
    );
  }

  /**
   * Notify nearby riders about available deliveries
   */
  async notifyRiderAvailableOrder(riderId: string, orderId: string) {
    await this.sendNotification(
      riderId,
      NOTIFICATION_MESSAGES.ORDER.RIDER_AVAILABLE.TITLE,
      NOTIFICATION_MESSAGES.ORDER.RIDER_AVAILABLE.BODY,
      { orderId, type: 'RIDER_JOB' },
      NotificationType.NEW_ORDER
    );
  }

  /**
   * Notify customer with their 4-digit Delivery Hand-off PIN
   */
  async notifyOrderDeliveryPin(customerId: string, orderId: string, pin: string) {
    await this.sendNotification(
      customerId,
      'Your Delivery PIN is Here 🔑',
      `Give this 4-digit PIN (${pin}) to your courier upon arrival to receive your meal.`,
      { orderId, pin, type: 'DELIVERY_PIN' },
      NotificationType.ORDER_UPDATE
    );
  }

  /**
   * Notify user about wallet updates (deposits, payouts, refunds)
   */
  async notifyWalletTransaction(userId: string, title: string, body: string, amount: number, transactionId?: string) {
    await this.sendNotification(
      userId,
      title,
      body,
      { amount, transactionId, type: 'WALLET_UPDATE' },
      NotificationType.WALLET
    );
  }

  /**
   * Broadcast promotional discount or platform campaign
   */
  async notifyPromotion(userId: string, title: string, body: string, promoCode?: string) {
    await this.sendNotification(
      userId,
      title,
      body,
      { promoCode, type: 'PROMO' },
      NotificationType.PROMOTION
    );
  }
}

export default new NotificationService();
