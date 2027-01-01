import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import User, { IUser, UserRole, UserStatus } from '../models/user.model';
import ActiveDeviceSession from '../models/activeDeviceSession.model';
import AppError from '../utils/appError';
import logger from '../utils/logger';
import { OAuth2Client } from 'google-auth-library';
import { appleService } from './apple.service';
import emailService from './email.service';
import activityService, { DeviceInfo } from './activity.service';
import referralService from './referral.service';
import { parseFriendlyDeviceName, resolveLocationFromIp } from '../utils/deviceMeta.util';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

class AuthService {
  private readonly DEVICE_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

  /**
   * Security rule: One Device, One Active Account.
   * Prevents signing into a different account on the same device until the active account logs out.
   */
  public async enforceSingleAccountPerDevice(
    user: IUser,
    deviceInfo?: DeviceInfo
  ): Promise<void> {
    const rawDeviceId = deviceInfo?.deviceId?.trim();
    if (!rawDeviceId) return;

    const now = new Date();
    const existingSession = await ActiveDeviceSession.findOne({
      deviceId: rawDeviceId,
      expiresAt: { $gt: now },
    });

    if (existingSession && String(existingSession.user) !== String(user._id)) {
      throw new AppError(
        'Another account is currently signed in on this device. For your security, please log out of that account first before signing in with a different account.',
        403
      );
    }

    await ActiveDeviceSession.findOneAndUpdate(
      { deviceId: rawDeviceId },
      {
        $set: {
          user: user._id,
          userEmail: user.email,
          userRole: user.role,
          platform: deviceInfo?.platform || 'unknown',
          lastActiveAt: now,
          expiresAt: new Date(now.getTime() + this.DEVICE_SESSION_TTL_MS),
        },
      },
      { upsert: true, new: true }
    );
  }

  /**
   * Releases the device lock when a user explicitly logs out.
   */
  public async releaseDeviceSession(userId: string, deviceId?: string): Promise<void> {
    const cleanDeviceId = deviceId?.trim();
    if (cleanDeviceId) {
      await ActiveDeviceSession.deleteOne({
        deviceId: cleanDeviceId,
        user: userId,
      });
    } else {
      await ActiveDeviceSession.deleteMany({ user: userId });
    }
  }

  public signToken(id: string): string {
    const options: SignOptions = {
      expiresIn: (process.env.JWT_EXPIRES_IN as any) || '365d',
    };

    return jwt.sign({ id }, process.env.JWT_SECRET!, options);
  }

  /**
   * Sanitizes input and validates uniqueness against existing VERIFIED users in MongoDB.
   * Does NOT save the user to MongoDB yet.
   */
  public async validateUniqueness(userData: Partial<IUser>): Promise<Partial<IUser>> {
    const cleanData = { ...userData };

    if (cleanData.email === '' || cleanData.email === null || cleanData.email === undefined) {
      delete cleanData.email;
    } else {
      cleanData.email = cleanData.email.toLowerCase().trim();
    }

    if (cleanData.phoneNumber === '' || cleanData.phoneNumber === null || cleanData.phoneNumber === undefined) {
      delete cleanData.phoneNumber;
    } else {
      cleanData.phoneNumber = cleanData.phoneNumber.trim();
    }

    if (cleanData.phoneNumber) {
      const existingUser = await User.findOne({ phoneNumber: cleanData.phoneNumber });
      if (existingUser) {
        if (existingUser.isVerified) {
          throw new AppError('Phone number already in use', 400);
        } else {
          // Remove old unverified record to allow fresh re-signup
          await User.deleteOne({ _id: existingUser._id });
        }
      }
    }

    if (cleanData.email) {
      const existingUser = await User.findOne({ email: cleanData.email });
      if (existingUser) {
        if (existingUser.isVerified) {
          throw new AppError('Email already in use', 400);
        } else {
          // Remove old unverified record to allow fresh re-signup
          await User.deleteOne({ _id: existingUser._id });
        }
      }
    }

    return cleanData;
  }

  /**
   * Creates or activates a verified user in MongoDB AFTER OTP verification succeeds.
   */
  public async createVerifiedUser(userData: Partial<IUser>): Promise<{ user: IUser; token: string }> {
    const cleanData = await this.validateUniqueness(userData);
    cleanData.isVerified = true;

    const user = await User.create(cleanData);

    if (user.referredBy || (user as any).referralMarketer) {
      try {
        await referralService.createReferralRecord(user);
      } catch (err) {
        logger.error(`Failed to record referral:`, err);
      }
    }

    const token = this.signToken(user._id as unknown as string);
    user.password = undefined;

    logger.info(`👤 New verified user created in DB: ${user.phoneNumber || user.email} as ${user.role}`);
    return { user, token };
  }

  public async register(userData: Partial<IUser>): Promise<{ user: IUser; token: string }> {
    return this.createVerifiedUser(userData);
  }

  public async login(
    identifier: string,
    password: string,
    expectedRole?: UserRole | string,
    deviceInfo?: DeviceInfo
  ): Promise<{ user: IUser; token: string }> {
    if (!identifier || !password) {
      throw new AppError('Please provide email/phone and password', 400);
    }

    const cleanIdentifier = identifier.toLowerCase().trim();

    const user = await User.findOne({
      $or: [
        { email: cleanIdentifier },
        { phoneNumber: identifier }
      ]
    }).select('+password');

    if (!user) {
      throw new AppError('Incorrect email/phone or password', 401);
    }

    // 🛡️ Account Lockout Check
    if (user.lockUntil && user.lockUntil > new Date()) {
      const remainingMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000));
      throw new AppError(
        `Account is temporarily locked due to multiple failed login attempts. Please try again in ${remainingMinutes} minute(s).`,
        429
      );
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= 5) {
        user.lockUntil = new Date(Date.now() + 15 * 60 * 1000); // 15-minute freeze
        user.failedLoginAttempts = 0;
        await user.save({ validateBeforeSave: false });
        throw new AppError(
          'Account has been temporarily locked due to multiple failed login attempts. Please try again in 15 minutes.',
          429
        );
      }
      await user.save({ validateBeforeSave: false });
      throw new AppError('Incorrect email/phone or password', 401);
    }

    // Reset failed attempts upon successful password verification
    if (user.failedLoginAttempts || user.lockUntil) {
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
    }

    // 🔒 Role Enforcement: Prevent cross-role account access (e.g. Vendor logging into Customer app)
    if (expectedRole) {
      const normalizedExpected = expectedRole.toLowerCase();
      const userRole = user.role.toLowerCase();

      let isAllowed = false;
      if (normalizedExpected === UserRole.CUSTOMER) {
        isAllowed = (userRole === UserRole.CUSTOMER);
      } else if (normalizedExpected === UserRole.VENDOR) {
        isAllowed = (userRole === UserRole.VENDOR || userRole === UserRole.STAFF || userRole === UserRole.ADMIN);
      } else if (normalizedExpected === UserRole.RIDER) {
        isAllowed = (userRole === UserRole.RIDER);
      } else if (normalizedExpected === UserRole.ADMIN) {
        isAllowed = (userRole === UserRole.ADMIN);
      } else {
        isAllowed = (userRole === normalizedExpected);
      }

      if (!isAllowed) {
        const portalName = userRole === UserRole.VENDOR
          ? 'GoEatOne Partner / Vendor'
          : userRole === UserRole.RIDER
          ? 'GoEatOne Delivery'
          : userRole === UserRole.ADMIN
          ? 'GoEatOne Admin'
          : 'GoEatOne Customer';

        throw new AppError(
          `Access denied. This account is registered as a ${userRole}. Please log in using the ${portalName} application.`,
          403
        );
      }
    }

    // 🛡️ One Device, One Account Security Check
    await this.enforceSingleAccountPerDevice(user, deviceInfo);

    // 🛡️ Device Login Tracking & Security Alert (skip on initial signup / first login / same device)
    const now = new Date();
    const cleanDevice = deviceInfo || {};
    const parsedDevice = parseFriendlyDeviceName(cleanDevice);
    const shouldSendNewDeviceAlert = Boolean(
      user.lastLoginAt && user.email && activityService.isNewDevice(user, cleanDevice)
    );

    if (shouldSendNewDeviceAlert && user.email) {
      const userEmail = user.email;
      const userName = user.name || 'User';
      const friendlyName = parsedDevice.friendlyDeviceName;
      const ipDisplay = (cleanDevice.ipAddress || '').replace(/^::ffff:/i, '') || 'Undisclosed';

      // Resolve approximate GeoIP location asynchronously so login stays fast
      resolveLocationFromIp(cleanDevice.ipAddress)
        .then((resolvedLocation) =>
          emailService.sendNewDeviceLoginAlert(userEmail, {
            name: userName,
            email: userEmail,
            deviceName: friendlyName,
            ipAddress: ipDisplay,
            location: resolvedLocation,
            timestamp: now.toUTCString(),
          })
        )
        .catch((err: any) =>
          logger.error(`Failed to dispatch new device login email to ${userEmail}:`, err?.message || err)
        );
    }

    // Record login metadata and real-time activity
    user.lastLoginAt = now;
    user.lastActiveAt = now;
    user.lastLoginDevice = {
      deviceId: cleanDevice.deviceId,
      deviceName: parsedDevice.friendlyDeviceName,
      platform: cleanDevice.platform,
      userAgent: cleanDevice.userAgent,
      ipAddress: cleanDevice.ipAddress,
      loggedInAt: now,
    };

    const known = user.knownDevices || [];
    const existingIndex = known.findIndex((d) => {
      if (cleanDevice.deviceId && d.deviceId) return d.deviceId === cleanDevice.deviceId;
      if (cleanDevice.userAgent && d.userAgent) return d.userAgent === cleanDevice.userAgent;
      const dMeta = parseFriendlyDeviceName({
        deviceName: d.deviceName,
        platform: d.platform,
        userAgent: d.userAgent,
      });
      return dMeta.deviceFingerprint === parsedDevice.deviceFingerprint;
    });

    if (existingIndex >= 0) {
      known[existingIndex].lastSeenAt = now;
      known[existingIndex].deviceName = parsedDevice.friendlyDeviceName;
      if (cleanDevice.deviceId) known[existingIndex].deviceId = cleanDevice.deviceId;
      if (cleanDevice.userAgent) known[existingIndex].userAgent = cleanDevice.userAgent;
      if (cleanDevice.ipAddress) known[existingIndex].ipAddress = cleanDevice.ipAddress;
    } else {
      known.push({
        deviceId: cleanDevice.deviceId,
        deviceName: parsedDevice.friendlyDeviceName,
        platform: cleanDevice.platform,
        userAgent: cleanDevice.userAgent,
        ipAddress: cleanDevice.ipAddress,
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
    user.knownDevices = known;
    await user.save({ validateBeforeSave: false });

    const token = this.signToken(user._id as unknown as string);
    user.password = undefined;

    logger.info(`👤 User logged in: ${user.phoneNumber || user.email} [${user.role}] from ${parsedDevice.friendlyDeviceName}`);
    return { user, token };
  }

  public async socialLogin(
    type: 'google' | 'apple',
    token: string,
    role: UserRole = UserRole.CUSTOMER,
    providedName?: string,
    deviceInfo?: DeviceInfo
  ): Promise<{ user: IUser; token: string }> {
    const allowedSocialRoles: UserRole[] = [UserRole.CUSTOMER, UserRole.VENDOR, UserRole.RIDER];
    const safeRole: UserRole = allowedSocialRoles.includes(role) ? role : UserRole.CUSTOMER;
    if (role && !allowedSocialRoles.includes(role)) {
      throw new AppError('Social login is not permitted for privileged administrative roles', 403);
    }

    let email: string;
    let socialId: string;
    let name: string;
    let picture: string | undefined = undefined;

    if (type === 'google') {
      let payload: any = null;
      const validAudiences = [
        process.env.GOOGLE_CLIENT_ID,
        process.env.GOOGLE_IOS_CLIENT_ID,
        '195791016618-46mo0kle1vi8pt34d8adc8n3s6n1poql.apps.googleusercontent.com',
        '195791016618-jf7m1lp87m040tgcvl4da92qtn71ehgq.apps.googleusercontent.com',
        '11578371068-gsti8o4ben9b531qllg4peqrjg9adtfa.apps.googleusercontent.com',
      ].filter(Boolean) as string[];

      try {
        const ticket = await googleClient.verifyIdToken({
          idToken: token,
          audience: validAudiences,
        });
        payload = ticket.getPayload();
      } catch (tokenErr) {
        logger.warn('Google verifyIdToken SDK check failed, trying tokeninfo endpoint with audience verification:', (tokenErr as any)?.message);
        try {
          const tokenInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
          if (tokenInfoRes.ok) {
            const info: any = await tokenInfoRes.json();
            const aud = info?.aud || info?.azp;
            if (aud && validAudiences.includes(aud)) {
              payload = info;
            } else {
              logger.warn(`Rejected Google tokeninfo with untrusted audience: ${aud}`);
            }
          } else {
            // Verify OAuth access_token audience before accepting userinfo
            const accessInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
            if (accessInfoRes.ok) {
              const accessInfo: any = await accessInfoRes.json();
              const aud = accessInfo?.aud || accessInfo?.azp;
              if (aud && validAudiences.includes(aud)) {
                const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${token}` },
                });
                if (userInfoRes.ok) {
                  payload = await userInfoRes.json();
                }
              } else {
                logger.warn(`Rejected Google access_token with untrusted audience: ${aud}`);
              }
            }
          }
        } catch (fetchErr) {
          logger.error('Google token verification fetch error:', fetchErr);
        }
      }

      if (payload && (payload.email || payload.sub)) {
        email = (payload.email || '').toLowerCase().trim();
        socialId = payload.sub || payload.id;
        name = payload.name || providedName || (email ? email.split('@')[0] : 'Google User');
        picture = payload.picture || payload.avatar_url || payload.photoUrl;
      } else {
        throw new AppError('Invalid or expired Google authentication token', 400);
      }
    } else {
      const applePayload = await appleService.verifyIdToken(token);
      email = (applePayload.email || '').toLowerCase().trim();
      socialId = applePayload.sub;
      name = providedName?.trim() || (email ? email.split('@')[0] : 'Apple User');
    }

    // Try finding by socialId (googleId or appleId) first, or by email
    const searchConditions: any[] = [];
    if (type === 'google' && socialId) searchConditions.push({ googleId: socialId });
    if (type === 'apple' && socialId) searchConditions.push({ appleId: socialId });
    if (email) searchConditions.push({ email });

    let user = searchConditions.length > 0 ? await User.findOne({ $or: searchConditions }) : null;

    if (user) {
      // 🔒 Role Enforcement on Social Login
      if (safeRole && user.role !== safeRole) {
        const portalName = user.role === UserRole.VENDOR
          ? 'GoEatOne Partner'
          : user.role === UserRole.RIDER
          ? 'GoEatOne Courier'
          : user.role === UserRole.ADMIN
          ? 'GoEatOne Admin'
          : 'GoEatOne Customer';

        throw new AppError(
          `Access denied. This account is registered as a ${user.role}. Please log in using the ${portalName} application.`,
          403
        );
      }

      if (type === 'google' && !user.googleId) user.googleId = socialId;
      if (type === 'apple' && !user.appleId) user.appleId = socialId;
      if (picture && (!user.profileImage || user.profileImage === 'default-profile.png')) {
        user.profileImage = picture;
      }

      const now = new Date();
      const cleanDevice = deviceInfo || {};
      const parsedDevice = parseFriendlyDeviceName(cleanDevice);
      if (user.lastLoginAt && user.email && activityService.isNewDevice(user, cleanDevice)) {
        const userEmail = user.email;
        const userName = user.name || 'User';
        const ipDisplay = (cleanDevice.ipAddress || '').replace(/^::ffff:/i, '') || 'Undisclosed';
        resolveLocationFromIp(cleanDevice.ipAddress)
          .then((resolvedLocation) =>
            emailService.sendNewDeviceLoginAlert(userEmail, {
              name: userName,
              email: userEmail,
              deviceName: parsedDevice.friendlyDeviceName,
              ipAddress: ipDisplay,
              location: resolvedLocation,
              timestamp: now.toUTCString(),
            })
          )
          .catch(() => undefined);
      }

      user.lastLoginAt = now;
      user.lastActiveAt = now;
      if (cleanDevice.deviceId || cleanDevice.userAgent) {
        user.lastLoginDevice = {
          deviceId: cleanDevice.deviceId,
          deviceName: parsedDevice.friendlyDeviceName,
          platform: cleanDevice.platform,
          userAgent: cleanDevice.userAgent,
          ipAddress: cleanDevice.ipAddress,
          loggedInAt: now,
        };
        const known = user.knownDevices || [];
        const idx = known.findIndex(
          (d) =>
            (cleanDevice.deviceId && d.deviceId === cleanDevice.deviceId) ||
            (cleanDevice.userAgent && d.userAgent === cleanDevice.userAgent)
        );
        if (idx >= 0) {
          known[idx].lastSeenAt = now;
          known[idx].deviceName = parsedDevice.friendlyDeviceName;
        } else {
          known.push({
            deviceId: cleanDevice.deviceId,
            deviceName: parsedDevice.friendlyDeviceName,
            platform: cleanDevice.platform,
            userAgent: cleanDevice.userAgent,
            ipAddress: cleanDevice.ipAddress,
            firstSeenAt: now,
            lastSeenAt: now,
          });
        }
        user.knownDevices = known;
      }
      await user.save();
    } else {
      if (!email && type === 'apple') {
        email = `${socialId}@privaterelay.appleid.com`;
      }

      // Generate a secure random password for social accounts
      const randomPassword = crypto.randomBytes(24).toString('hex') + 'A1!';
      const now = new Date();
      const cleanDevice = deviceInfo || {};
      const parsedDevice = parseFriendlyDeviceName(cleanDevice);
      const initialDevice =
        cleanDevice.deviceId || cleanDevice.userAgent
          ? {
              deviceId: cleanDevice.deviceId,
              deviceName: parsedDevice.friendlyDeviceName,
              platform: cleanDevice.platform,
              userAgent: cleanDevice.userAgent,
              ipAddress: cleanDevice.ipAddress,
              loggedInAt: now,
            }
          : undefined;

      user = await User.create({
        email,
        name,
        role: safeRole,
        status: safeRole === UserRole.CUSTOMER ? UserStatus.ACTIVE : UserStatus.PENDING,
        password: randomPassword,
        googleId: type === 'google' ? socialId : undefined,
        appleId: type === 'apple' ? socialId : undefined,
        profileImage: picture || 'default-profile.png',
        isVerified: true,
        lastLoginAt: now,
        lastActiveAt: now,
        ...(initialDevice
          ? {
              lastLoginDevice: initialDevice,
              knownDevices: [
                {
                  deviceId: cleanDevice.deviceId,
                  deviceName: parsedDevice.friendlyDeviceName,
                  platform: cleanDevice.platform,
                  userAgent: cleanDevice.userAgent,
                  ipAddress: cleanDevice.ipAddress,
                  firstSeenAt: now,
                  lastSeenAt: now,
                },
              ],
            }
          : {}),
      });
    }

    // 🛡️ One Device, One Account Security Check
    await this.enforceSingleAccountPerDevice(user, deviceInfo);

    const jwtToken = this.signToken(user._id as unknown as string);
    return { user, token: jwtToken };
  }

}

export default new AuthService();
