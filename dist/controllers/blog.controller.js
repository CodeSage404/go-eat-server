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
const mongoose_1 = __importDefault(require("mongoose"));
const blogPost_model_1 = __importStar(require("../models/blogPost.model"));
const catchAsync_1 = require("../utils/catchAsync");
const appError_1 = __importDefault(require("../utils/appError"));
function slugify(input) {
    return input
        .toLowerCase()
        .trim()
        .replace(/['"`]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 90);
}
function buildExcerptFromContent(content) {
    const plain = content
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/[`>_~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (plain.length <= 180)
        return plain;
    return `${plain.slice(0, 177).trim()}...`;
}
async function generateUniqueSlug(baseTitle, excludeId) {
    const base = slugify(baseTitle) || `post-${Date.now()}`;
    let candidate = base;
    let counter = 2;
    while (true) {
        const query = { slug: candidate };
        if (excludeId && mongoose_1.default.Types.ObjectId.isValid(excludeId)) {
            query._id = { $ne: new mongoose_1.default.Types.ObjectId(excludeId) };
        }
        const existing = await blogPost_model_1.default.findOne(query).select('_id').lean();
        if (!existing)
            return candidate;
        candidate = `${base}-${counter}`;
        counter += 1;
    }
}
class BlogController {
    constructor() {
        /**
         * Public: list published blog posts with optional search and category filter
         */
        this.getPublishedBlogs = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { search, category, page = '1', limit = '24' } = req.query;
            const query = { status: 'published' };
            if (category && category !== 'All') {
                const normalizedCat = blogPost_model_1.BLOG_CATEGORIES.find((c) => c.toLowerCase() === category.trim().toLowerCase());
                if (normalizedCat) {
                    query.category = normalizedCat;
                }
            }
            if (search && search.trim()) {
                const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(escaped, 'i');
                query.$or = [
                    { title: regex },
                    { excerpt: regex },
                    { content: regex },
                    { category: regex },
                    { authorName: regex },
                ];
            }
            const pageNum = Math.max(1, parseInt(page, 10) || 1);
            const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 24));
            const skip = (pageNum - 1) * limitNum;
            const [posts, total] = await Promise.all([
                blogPost_model_1.default.find(query)
                    .sort({ publishedAt: -1, createdAt: -1 })
                    .skip(skip)
                    .limit(limitNum)
                    .lean(),
                blogPost_model_1.default.countDocuments(query),
            ]);
            res.status(200).json({
                status: 'success',
                results: posts.length,
                total,
                page: pageNum,
                totalPages: Math.ceil(total / limitNum),
                data: { posts },
            });
        });
        /**
         * Public: get a single published blog post by slug or ID
         */
        this.getPublishedBlogBySlug = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const slugOrId = String(req.params.slugOrId || '').trim();
            if (!slugOrId) {
                throw new appError_1.default('Blog identifier is required', 400);
            }
            const orConditions = [{ slug: slugOrId.toLowerCase() }];
            if (mongoose_1.default.Types.ObjectId.isValid(slugOrId)) {
                orConditions.push({ _id: new mongoose_1.default.Types.ObjectId(slugOrId) });
            }
            const post = await blogPost_model_1.default.findOneAndUpdate({ status: 'published', $or: orConditions }, { $inc: { views: 1 } }, { new: true }).lean();
            if (!post) {
                throw new appError_1.default('Blog post not found', 404);
            }
            const related = await blogPost_model_1.default.find({
                status: 'published',
                _id: { $ne: post._id },
            })
                .sort({ publishedAt: -1, createdAt: -1 })
                .limit(3)
                .select('title slug category excerpt coverImage publishedAt createdAt')
                .lean();
            res.status(200).json({
                status: 'success',
                data: { post, related },
            });
        });
        /**
         * Admin: list all blog posts (drafts and published)
         */
        this.getAdminBlogs = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { search, category, status } = req.query;
            const query = {};
            if (status && (status === 'published' || status === 'draft')) {
                query.status = status;
            }
            if (category && category !== 'All') {
                const normalizedCat = blogPost_model_1.BLOG_CATEGORIES.find((c) => c.toLowerCase() === category.trim().toLowerCase());
                if (normalizedCat)
                    query.category = normalizedCat;
            }
            if (search && search.trim()) {
                const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(escaped, 'i');
                query.$or = [
                    { title: regex },
                    { excerpt: regex },
                    { content: regex },
                    { slug: regex },
                ];
            }
            const [posts, totalAll, publishedCount, draftCount] = await Promise.all([
                blogPost_model_1.default.find(query).sort({ createdAt: -1 }).lean(),
                blogPost_model_1.default.countDocuments({}),
                blogPost_model_1.default.countDocuments({ status: 'published' }),
                blogPost_model_1.default.countDocuments({ status: 'draft' }),
            ]);
            res.status(200).json({
                status: 'success',
                results: posts.length,
                data: {
                    posts,
                    stats: {
                        total: totalAll,
                        published: publishedCount,
                        draft: draftCount,
                    },
                },
            });
        });
        /**
         * Admin: create a new blog post
         */
        this.createBlog = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { title, category, excerpt, content, coverImage, authorName, status, slug } = req.body;
            if (!title || !String(title).trim()) {
                throw new appError_1.default('Please provide a blog title', 400);
            }
            if (!content || !String(content).trim()) {
                throw new appError_1.default('Please provide blog content', 400);
            }
            const cleanTitle = String(title).trim();
            const cleanContent = String(content).trim();
            const cleanExcerpt = excerpt && String(excerpt).trim()
                ? String(excerpt).trim()
                : buildExcerptFromContent(cleanContent);
            const normalizedCategory = blogPost_model_1.BLOG_CATEGORIES.find((c) => c.toLowerCase() === String(category || '').trim().toLowerCase()) || 'Articles';
            const resolvedStatus = status === 'draft' ? 'draft' : 'published';
            const uniqueSlug = await generateUniqueSlug(slug && String(slug).trim() ? String(slug).trim() : cleanTitle);
            const post = await blogPost_model_1.default.create({
                title: cleanTitle,
                slug: uniqueSlug,
                category: normalizedCategory,
                excerpt: cleanExcerpt,
                content: cleanContent,
                coverImage: typeof coverImage === 'string' ? coverImage.trim() : '',
                authorName: authorName && String(authorName).trim()
                    ? String(authorName).trim()
                    : req.user?.name || 'GoEatOne Team',
                status: resolvedStatus,
                publishedAt: resolvedStatus === 'published' ? new Date() : undefined,
                createdBy: req.user?._id,
            });
            res.status(201).json({
                status: 'success',
                data: { post },
            });
        });
        /**
         * Admin: update an existing blog post
         */
        this.updateBlog = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const post = await blogPost_model_1.default.findById(id);
            if (!post) {
                throw new appError_1.default('Blog post not found', 404);
            }
            const { title, category, excerpt, content, coverImage, authorName, status, slug } = req.body;
            if (title !== undefined && String(title).trim()) {
                post.title = String(title).trim();
            }
            if (slug !== undefined && String(slug).trim()) {
                post.slug = await generateUniqueSlug(String(slug).trim(), String(post._id));
            }
            if (category !== undefined) {
                const normalizedCat = blogPost_model_1.BLOG_CATEGORIES.find((c) => c.toLowerCase() === String(category).trim().toLowerCase());
                if (normalizedCat)
                    post.category = normalizedCat;
            }
            if (content !== undefined && String(content).trim()) {
                post.content = String(content).trim();
            }
            if (excerpt !== undefined) {
                const trimmedExcerpt = String(excerpt).trim();
                post.excerpt = trimmedExcerpt || buildExcerptFromContent(post.content);
            }
            if (coverImage !== undefined) {
                post.coverImage = typeof coverImage === 'string' ? coverImage.trim() : '';
            }
            if (authorName !== undefined && String(authorName).trim()) {
                post.authorName = String(authorName).trim();
            }
            if (status === 'published' || status === 'draft') {
                const wasDraft = post.status !== 'published';
                post.status = status;
                if (status === 'published' && (wasDraft || !post.publishedAt)) {
                    post.publishedAt = new Date();
                }
            }
            await post.save();
            res.status(200).json({
                status: 'success',
                data: { post },
            });
        });
        /**
         * Admin: delete a blog post
         */
        this.deleteBlog = (0, catchAsync_1.catchAsync)(async (req, res) => {
            const { id } = req.params;
            const post = await blogPost_model_1.default.findByIdAndDelete(id);
            if (!post) {
                throw new appError_1.default('Blog post not found', 404);
            }
            res.status(200).json({
                status: 'success',
                message: 'Blog post deleted successfully',
            });
        });
    }
}
exports.default = new BlogController();
