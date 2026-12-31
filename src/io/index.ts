import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import logger from '../utils/logger';
import { SOCKET_EVENTS } from '../types/constants';
import User, { UserRole } from '../models/user.model';

let io: Server;

export const setIO = (ioInstance: Server) => {
  io = ioInstance;
};

export const getIO = () => io;

export const handleSocketEvents = (ioInstance: Server) => {
  setIO(ioInstance);

  // Authenticate Socket.IO connections via JWT
  ioInstance.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.split(' ')[1]
          : undefined;
      const rawToken =
        (socket.handshake.auth as any)?.token ||
        bearerToken ||
        (socket.handshake.query?.token as string | undefined);

      if (!rawToken) {
        return next(new Error('Authentication required for real-time connection'));
      }

      const jwtSecret = process.env.JWT_SECRET;
      if (!jwtSecret) {
        return next(new Error('Server authentication configuration error'));
      }

      const decoded: any = jwt.verify(String(rawToken), jwtSecret);
      const user = await User.findById(decoded.id).select('_id role status isDeleted');
      if (!user || user.status === 'suspended' || user.isDeleted) {
        return next(new Error('Invalid or inactive user session'));
      }

      socket.data.userId = user._id.toString();
      socket.data.role = user.role;
      next();
    } catch {
      next(new Error('Invalid or expired authentication token'));
    }
  });

  ioInstance.on(SOCKET_EVENTS.CONNECT, (socket) => {
    const authenticatedUserId: string = socket.data.userId;
    const role: string = socket.data.role;
    logger.info(`🔌 New authenticated socket connection: ${socket.id} (user: ${authenticatedUserId})`);

    // Automatically join the authenticated user's private room
    if (authenticatedUserId) {
      socket.join(authenticatedUserId);
    }

    // Restrict explicit room joins to the user's own room (or admin-global for admin/staff)
    socket.on(SOCKET_EVENTS.JOIN, (requestedRoom: string) => {
      if (!requestedRoom || typeof requestedRoom !== 'string') return;
      const cleanRoom = requestedRoom.trim();
      const isAdminOrStaff = role === UserRole.ADMIN || role === UserRole.STAFF;

      if (cleanRoom === authenticatedUserId || (cleanRoom === 'admin-global' && isAdminOrStaff)) {
        socket.join(cleanRoom);
        logger.info(`👤 User ${authenticatedUserId} joined room ${cleanRoom}`);
      } else {
        logger.warn(`🚫 Blocked unauthorized socket join attempt by ${authenticatedUserId} for room ${cleanRoom}`);
      }
    });

    socket.on(SOCKET_EVENTS.DISCONNECT, () => {
      logger.info(`🔌 Socket disconnected: ${socket.id}`);
    });
  });
};

export const emitToUser = (userId: string, event: string, data: any) => {
  if (io) {
    io.to(userId).emit(event, data);
  }
};
