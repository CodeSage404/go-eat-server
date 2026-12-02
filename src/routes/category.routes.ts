import { Router } from 'express';
import categoryController from '../controllers/category.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { UserRole } from '../models/user.model';
import { upload } from '../utils/upload';

const router = Router();

/**
 * @openapi
 * /api/v1/categories:
 *   get:
 *     tags:
 *       - Categories
 *     summary: Get all food categories
 *     description: Returns a list of all food & cravings categories filtered by user location / country, or scoped to a specific restaurant outlet.
 *     parameters:
 *       - in: query
 *         name: restaurant
 *         schema:
 *           type: string
 *         description: Restaurant ID to retrieve custom outlet categories or combined options
 *       - in: query
 *         name: onlyMine
 *         schema:
 *           type: string
 *           enum: ['true', 'false']
 *         description: When set to 'true' with restaurant ID, returns ONLY categories created by that outlet
 *       - in: query
 *         name: country
 *         schema:
 *           type: string
 *         description: Country name filter (e.g. United Kingdom, Nigeria, Italy)
 *       - in: query
 *         name: countryCode
 *         schema:
 *           type: string
 *         description: 2-letter ISO country code (e.g. GB, NG, IT)
 *       - in: header
 *         name: x-country
 *         schema:
 *           type: string
 *         description: Client current country header
 *       - in: header
 *         name: x-country-code
 *         schema:
 *           type: string
 *         description: Client current 2-letter country code header
 *     responses:
 *       200:
 *         description: List of categories retrieved successfully.
 */
router.get('/', categoryController.getAllCategories);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   get:
 *     tags:
 *       - Categories
 *     summary: Get category details by ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: country
 *         schema:
 *           type: string
 *         description: Country name filter
 *       - in: query
 *         name: countryCode
 *         schema:
 *           type: string
 *         description: 2-letter ISO country code
 *       - in: header
 *         name: x-country
 *         schema:
 *           type: string
 *         description: Client current country header
 *       - in: header
 *         name: x-country-code
 *         schema:
 *           type: string
 *         description: Client current 2-letter country code header
 *     responses:
 *       200:
 *         description: Category details.
 *       404:
 *         description: Category not found.
 */
router.get('/:id', categoryController.getCategoryById);

// Protected Routes
router.use(protect);

/**
 * @openapi
 * /api/v1/categories:
 *   post:
 *     tags:
 *       - Categories
 *     summary: Create a new category (Admin/Vendor)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [name, image]
 *             properties:
 *               name:
 *                 type: string
 *               image:
 *                 type: string
 *                 format: binary
 *               description:
 *                 type: string
 *     responses:
 *       201:
 *         description: Category created successfully.
 */
router.post('/', restrictTo(UserRole.ADMIN, UserRole.VENDOR), upload.single('image'), categoryController.createCategory);

/**
 * @openapi
 * /api/v1/categories/reorder:
 *   put:
 *     tags:
 *       - Categories
 *     summary: Reorder categories in bulk (Admin only)
 *     description: Updates the order and sortOrder sequence for an array of category IDs.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderedIds
 *             properties:
 *               orderedIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array of category IDs in the desired order
 *     responses:
 *       200:
 *         description: Categories reordered successfully.
 *       400:
 *         description: Invalid ordered IDs array.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Forbidden - Admin only.
 */
router.put('/reorder', restrictTo(UserRole.ADMIN), categoryController.reorderCategories);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   patch:
 *     tags:
 *       - Categories
 *     summary: Update a category (Admin/Vendor)
 *     description: Update an existing category details or image. Allowed for Administrators and Vendors.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               image:
 *                 type: string
 *                 format: binary
 *               description:
 *                 type: string
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Category updated successfully.
 *       403:
 *         description: Forbidden - Vendors can only edit categories created by their outlet.
 *       404:
 *         description: Category not found.
 */
router.patch('/:id', restrictTo(UserRole.ADMIN, UserRole.VENDOR), upload.single('image'), categoryController.updateCategory);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   put:
 *     tags:
 *       - Categories
 *     summary: Update a category (Admin/Vendor)
 *     description: Full update of an existing category. Allowed for Administrators and Vendors.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               image:
 *                 type: string
 *                 format: binary
 *               description:
 *                 type: string
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Category updated successfully.
 *       403:
 *         description: Forbidden - Vendors can only edit categories created by their outlet.
 *       404:
 *         description: Category not found.
 */
router.put('/:id', restrictTo(UserRole.ADMIN, UserRole.VENDOR), upload.single('image'), categoryController.updateCategory);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   delete:
 *     tags:
 *       - Categories
 *     summary: Delete a category (Admin/Vendor)
 *     description: Remove a category by ID. Allowed for Administrators and Vendors.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       204:
 *         description: Category deleted successfully.
 *       403:
 *         description: Forbidden - Vendors can only delete categories created by their outlet.
 *       404:
 *         description: Category not found.
 */
router.delete('/:id', restrictTo(UserRole.ADMIN, UserRole.VENDOR), categoryController.deleteCategory);

/**
 * @openapi
 * /api/v1/categories/purge-presets:
 *   post:
 *     tags:
 *       - Categories
 *     summary: Remove unused preset menu categories (Admin only)
 *     description: Deletes the menu sections/subcategories that used to ship as hardcoded presets. Rows with items, subcategories or an owning partner are kept.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Cleanup report returned.
 */
router.post('/purge-presets', restrictTo(UserRole.ADMIN), categoryController.purgePresetCategories);

export default router;
