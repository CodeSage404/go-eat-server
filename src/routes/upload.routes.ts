import { Router, Request, Response } from 'express';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import multer from 'multer';
import { upload, saveFileLocally, shouldUseCloudinary } from '../utils/upload';
import { protect, optionalAuth } from '../middleware/auth.middleware';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// In-memory multer for Cloudinary (no disk write needed)
const memUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowedExt = /\.(jpe?g|png|webp|gif|pdf|heic|heif)$/i;
    const allowedMimes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
      'application/pdf',
    ];
    const isValidMime = Boolean(file.mimetype && allowedMimes.includes(file.mimetype.toLowerCase()));
    const hasValidExt = Boolean(file.originalname && allowedExt.test(file.originalname));
    if (isValidMime && hasValidExt) return cb(null, true);
    cb(new Error('Only valid image (jpg, jpeg, png, webp, gif, heic) and PDF files are allowed!'));
  },
});

import rateLimit from 'express-rate-limit';

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // limit each IP to 30 uploads per window
  message: {
    status: 'fail',
    message: 'Too many upload requests from this IP, please try again after 15 minutes.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const router = Router();

router.use(uploadLimiter);
// Use optionalAuth so that authenticated couriers/vendors have req.user populated,
// while onboarding signups (before OTP/account creation) can also upload documents directly to Cloudinary.
router.use(optionalAuth);

/**
 * @openapi
 * /api/v1/upload/image:
 *   post:
 *     tags:
 *       - Uploads
 *     summary: Upload an image file to local storage (cPanel fallback)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Image uploaded successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                 data:
 *                   type: object
 *                   properties:
 *                     imageUrl:
 *                       type: string
 */
router.post(
  '/image',
  upload.single('image'),
  catchAsync(async (req: Request, res: Response) => {
    if (!req.file) {
      throw new AppError('No image file provided', 400);
    }

    let imageUrl = req.file.path || '';
    if (!/^https?:\/\//i.test(imageUrl)) {
      const publicBase = (
        process.env.API_PUBLIC_URL ||
        process.env.PUBLIC_API_URL ||
        `${req.protocol}://${req.get('host')}`
      ).replace(/\/$/, '');
      const filename = req.file.filename || path.basename(imageUrl);
      imageUrl = `${publicBase}/uploads/${filename}`;
    }

    res.status(200).json({
      status: 'success',
      data: {
        imageUrl,
      },
    });
  })
);

/**
 * @openapi
 * /api/v1/upload/cloudinary:
 *   post:
 *     tags:
 *       - Uploads
 *     summary: Upload an image file to Cloudinary and receive a hosted URL
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - image
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *                 description: Image file (jpg, jpeg, png, webp, gif, max 10MB)
 *     responses:
 *       200:
 *         description: Image uploaded to Cloudinary successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: object
 *                   properties:
 *                     imageUrl:
 *                       type: string
 *                       example: https://res.cloudinary.com/dqtjja88b/image/upload/v1234567890/sample.jpg
 *       400:
 *         description: No image provided or unsupported file type
 *       500:
 *         description: Cloudinary upload error
 */
router.post(
  '/cloudinary',
  memUpload.single('image'),
  catchAsync(async (req: Request, res: Response) => {
    if (!req.file) {
      throw new AppError('No image file provided', 400);
    }

    // Upload to Cloudinary when it is configured. If it is disabled or fails,
    // save the file to the local /uploads folder (cPanel) so uploads never break.
    if (shouldUseCloudinary()) {
      try {
        const result = await new Promise<any>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { resource_type: 'image' },
            (err, result) => {
              if (err || !result) return reject(err || new Error('Cloudinary upload failed'));
              resolve(result);
            }
          );
          stream.end(req.file!.buffer);
        });

        return res.status(200).json({
          status: 'success',
          data: {
            imageUrl: result.secure_url,
            provider: 'cloudinary',
          },
        });
      } catch (cloudErr: any) {
        // Fall through to cPanel local storage below.
      }
    }

    const local = await saveFileLocally(req.file, req);
    res.status(200).json({
      status: 'success',
      data: {
        imageUrl: local.secure_url,
        filename: local.filename,
        provider: 'cpanel',
      },
    });
  })
);

const handleCPanelUpload = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) {
    throw new AppError('No image file provided', 400);
  }

  const result = await saveFileLocally(req.file, req);

  res.status(200).json({
    status: 'success',
    data: {
      imageUrl: result.secure_url,
      filename: result.filename,
      provider: 'cpanel',
    },
  });
});

/**
 * @openapi
 * /api/v1/upload/cpanel:
 *   post:
 *     tags:
 *       - Uploads
 *     summary: Explicitly upload an image file to cPanel local disk storage (/uploads directory)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - image
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Image uploaded to cPanel local storage successfully
 */
router.post('/cpanel', memUpload.single('image'), handleCPanelUpload);

/**
 * @openapi
 * /api/v1/upload/local:
 *   post:
 *     tags:
 *       - Uploads
 *     summary: Upload an image file to local storage (alias for cPanel)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - image
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Image uploaded to local storage successfully
 */
router.post('/local', memUpload.single('image'), handleCPanelUpload);

export default router;
