import { Router } from 'express';
import blogController from '../controllers/blog.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { UserRole } from '../models/user.model';

const router = Router();

// Admin CMS routes (must be registered before /:slugOrId)
router.get('/admin/all', protect, restrictTo(UserRole.ADMIN), blogController.getAdminBlogs);
router.post('/admin', protect, restrictTo(UserRole.ADMIN), blogController.createBlog);
router.patch('/admin/:id', protect, restrictTo(UserRole.ADMIN), blogController.updateBlog);
router.delete('/admin/:id', protect, restrictTo(UserRole.ADMIN), blogController.deleteBlog);

// Public blog routes
router.get('/', blogController.getPublishedBlogs);
router.get('/:slugOrId', blogController.getPublishedBlogBySlug);

export default router;
