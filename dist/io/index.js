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
exports.emitToUser = exports.handleSocketEvents = exports.getIO = exports.setIO = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const logger_1 = __importDefault(require("../utils/logger"));
const constants_1 = require("../types/constants");
const user_model_1 = __importStar(require("../models/user.model"));
let io;
const setIO = (ioInstance) => {
    io = ioInstance;
};
exports.setIO = setIO;
const getIO = () => io;
exports.getIO = getIO;
const handleSocketEvents = (ioInstance) => {
    (0, exports.setIO)(ioInstance);
    // Authenticate Socket.IO connections via JWT
    ioInstance.use(async (socket, next) => {
        try {
            const authHeader = socket.handshake.headers?.authorization;
            const bearerToken = typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
                ? authHeader.split(' ')[1]
                : undefined;
            const rawToken = socket.handshake.auth?.token ||
                bearerToken ||
                socket.handshake.query?.token;
            if (!rawToken) {
                return next(new Error('Authentication required for real-time connection'));
            }
            const jwtSecret = process.env.JWT_SECRET;
            if (!jwtSecret) {
                return next(new Error('Server authentication configuration error'));
            }
            const decoded = jsonwebtoken_1.default.verify(String(rawToken), jwtSecret);
            const user = await user_model_1.default.findById(decoded.id).select('_id role status isDeleted');
            if (!user || user.status === 'suspended' || user.isDeleted) {
                return next(new Error('Invalid or inactive user session'));
            }
            socket.data.userId = user._id.toString();
            socket.data.role = user.role;
            next();
        }
        catch {
            next(new Error('Invalid or expired authentication token'));
        }
    });
    ioInstance.on(constants_1.SOCKET_EVENTS.CONNECT, (socket) => {
        const authenticatedUserId = socket.data.userId;
        const role = socket.data.role;
        logger_1.default.info(`🔌 New authenticated socket connection: ${socket.id} (user: ${authenticatedUserId})`);
        // Automatically join the authenticated user's private room
        if (authenticatedUserId) {
            socket.join(authenticatedUserId);
        }
        // Restrict explicit room joins to the user's own room (or admin-global for admin/staff)
        socket.on(constants_1.SOCKET_EVENTS.JOIN, (requestedRoom) => {
            if (!requestedRoom || typeof requestedRoom !== 'string')
                return;
            const cleanRoom = requestedRoom.trim();
            const isAdminOrStaff = role === user_model_1.UserRole.ADMIN || role === user_model_1.UserRole.STAFF;
            if (cleanRoom === authenticatedUserId || (cleanRoom === 'admin-global' && isAdminOrStaff)) {
                socket.join(cleanRoom);
                logger_1.default.info(`👤 User ${authenticatedUserId} joined room ${cleanRoom}`);
            }
            else {
                logger_1.default.warn(`🚫 Blocked unauthorized socket join attempt by ${authenticatedUserId} for room ${cleanRoom}`);
            }
        });
        socket.on(constants_1.SOCKET_EVENTS.DISCONNECT, () => {
            logger_1.default.info(`🔌 Socket disconnected: ${socket.id}`);
        });
    });
};
exports.handleSocketEvents = handleSocketEvents;
const emitToUser = (userId, event, data) => {
    if (io) {
        io.to(userId).emit(event, data);
    }
};
exports.emitToUser = emitToUser;
