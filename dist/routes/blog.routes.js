"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const blog_controller_1 = __importDefault(require("../controllers/blog.controller"));
const auth_middleware_1 = require("../middleware/auth.middleware");
const user_model_1 = require("../models/user.model");
const router = (0, express_1.Router)();
// Admin CMS routes (must be registered before /:slugOrId)
router.get('/admin/all', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), blog_controller_1.default.getAdminBlogs);
router.post('/admin', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), blog_controller_1.default.createBlog);
router.patch('/admin/:id', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), blog_controller_1.default.updateBlog);
router.delete('/admin/:id', auth_middleware_1.protect, (0, auth_middleware_1.restrictTo)(user_model_1.UserRole.ADMIN), blog_controller_1.default.deleteBlog);
// Public blog routes
router.get('/', blog_controller_1.default.getPublishedBlogs);
router.get('/:slugOrId', blog_controller_1.default.getPublishedBlogBySlug);
exports.default = router;
