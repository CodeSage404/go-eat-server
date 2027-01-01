import { Request, Response } from 'express';
import mongoose from 'mongoose';
import BlogPost, { BLOG_CATEGORIES, BlogCategory } from '../models/blogPost.model';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

function buildExcerptFromContent(content: string): string {
  const plain = content
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/[`>_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= 180) return plain;
  return `${plain.slice(0, 177).trim()}...`;
}

async function generateUniqueSlug(baseTitle: string, excludeId?: string): Promise<string> {
  const base = slugify(baseTitle) || `post-${Date.now()}`;
  let candidate = base;
  let counter = 2;

  while (true) {
    const query: any = { slug: candidate };
    if (excludeId && mongoose.Types.ObjectId.isValid(excludeId)) {
      query._id = { $ne: new mongoose.Types.ObjectId(excludeId) };
    }
    const existing = await BlogPost.findOne(query).select('_id').lean();
    if (!existing) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

class BlogController {
  /**
   * Public: list published blog posts with optional search and category filter
   */
  public getPublishedBlogs = catchAsync(async (req: Request, res: Response) => {
    const { search, category, page = '1', limit = '24' } = req.query as Record<string, string>;

    const query: Record<string, any> = { status: 'published' };

    if (category && category !== 'All') {
      const normalizedCat = BLOG_CATEGORIES.find(
        (c) => c.toLowerCase() === category.trim().toLowerCase()
      );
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
      BlogPost.find(query)
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      BlogPost.countDocuments(query),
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
  public getPublishedBlogBySlug = catchAsync(async (req: Request, res: Response) => {
    const slugOrId = String(req.params.slugOrId || '').trim();
    if (!slugOrId) {
      throw new AppError('Blog identifier is required', 400);
    }

    const orConditions: any[] = [{ slug: slugOrId.toLowerCase() }];
    if (mongoose.Types.ObjectId.isValid(slugOrId)) {
      orConditions.push({ _id: new mongoose.Types.ObjectId(slugOrId) });
    }

    const post = await BlogPost.findOneAndUpdate(
      { status: 'published', $or: orConditions },
      { $inc: { views: 1 } },
      { new: true }
    ).lean();

    if (!post) {
      throw new AppError('Blog post not found', 404);
    }

    const related = await BlogPost.find({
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
  public getAdminBlogs = catchAsync(async (req: Request, res: Response) => {
    const { search, category, status } = req.query as Record<string, string>;
    const query: Record<string, any> = {};

    if (status && (status === 'published' || status === 'draft')) {
      query.status = status;
    }

    if (category && category !== 'All') {
      const normalizedCat = BLOG_CATEGORIES.find(
        (c) => c.toLowerCase() === category.trim().toLowerCase()
      );
      if (normalizedCat) query.category = normalizedCat;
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
      BlogPost.find(query).sort({ createdAt: -1 }).lean(),
      BlogPost.countDocuments({}),
      BlogPost.countDocuments({ status: 'published' }),
      BlogPost.countDocuments({ status: 'draft' }),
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
  public createBlog = catchAsync(async (req: Request, res: Response) => {
    const { title, category, excerpt, content, coverImage, authorName, status, slug } = req.body;

    if (!title || !String(title).trim()) {
      throw new AppError('Please provide a blog title', 400);
    }
    if (!content || !String(content).trim()) {
      throw new AppError('Please provide blog content', 400);
    }

    const cleanTitle = String(title).trim();
    const cleanContent = String(content).trim();
    const cleanExcerpt =
      excerpt && String(excerpt).trim()
        ? String(excerpt).trim()
        : buildExcerptFromContent(cleanContent);

    const normalizedCategory: BlogCategory =
      BLOG_CATEGORIES.find(
        (c) => c.toLowerCase() === String(category || '').trim().toLowerCase()
      ) || 'Articles';

    const resolvedStatus = status === 'draft' ? 'draft' : 'published';
    const uniqueSlug = await generateUniqueSlug(
      slug && String(slug).trim() ? String(slug).trim() : cleanTitle
    );

    const post = await BlogPost.create({
      title: cleanTitle,
      slug: uniqueSlug,
      category: normalizedCategory,
      excerpt: cleanExcerpt,
      content: cleanContent,
      coverImage: typeof coverImage === 'string' ? coverImage.trim() : '',
      authorName:
        authorName && String(authorName).trim()
          ? String(authorName).trim()
          : (req as any).user?.name || 'GoEatOne Team',
      status: resolvedStatus,
      publishedAt: resolvedStatus === 'published' ? new Date() : undefined,
      createdBy: (req as any).user?._id,
    });

    res.status(201).json({
      status: 'success',
      data: { post },
    });
  });

  /**
   * Admin: update an existing blog post
   */
  public updateBlog = catchAsync(async (req: Request, res: Response) => {
    const { id } = req.params;
    const post = await BlogPost.findById(id);
    if (!post) {
      throw new AppError('Blog post not found', 404);
    }

    const { title, category, excerpt, content, coverImage, authorName, status, slug } = req.body;

    if (title !== undefined && String(title).trim()) {
      post.title = String(title).trim();
    }

    if (slug !== undefined && String(slug).trim()) {
      post.slug = await generateUniqueSlug(String(slug).trim(), String(post._id));
    }

    if (category !== undefined) {
      const normalizedCat = BLOG_CATEGORIES.find(
        (c) => c.toLowerCase() === String(category).trim().toLowerCase()
      );
      if (normalizedCat) post.category = normalizedCat;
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
  public deleteBlog = catchAsync(async (req: Request, res: Response) => {
    const { id } = req.params;
    const post = await BlogPost.findByIdAndDelete(id);
    if (!post) {
      throw new AppError('Blog post not found', 404);
    }

    res.status(200).json({
      status: 'success',
      message: 'Blog post deleted successfully',
    });
  });
}

export default new BlogController();
