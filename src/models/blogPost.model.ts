import mongoose, { Schema, Document } from 'mongoose';

export type BlogCategory = 'Updates' | 'Insights' | 'Articles' | 'Tips' | 'Ideas';
export type BlogStatus = 'published' | 'draft';

export const BLOG_CATEGORIES: BlogCategory[] = [
  'Updates',
  'Insights',
  'Articles',
  'Tips',
  'Ideas',
];

export interface IBlogPost extends Document {
  title: string;
  slug: string;
  category: BlogCategory;
  excerpt: string;
  content: string;
  coverImage?: string;
  authorName: string;
  status: BlogStatus;
  publishedAt?: Date;
  views: number;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const blogPostSchema = new Schema<IBlogPost>(
  {
    title: {
      type: String,
      required: [true, 'Blog title is required'],
      trim: true,
      maxlength: [200, 'Blog title cannot exceed 200 characters'],
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    category: {
      type: String,
      enum: BLOG_CATEGORIES,
      default: 'Articles',
      index: true,
    },
    excerpt: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Excerpt cannot exceed 500 characters'],
    },
    content: {
      type: String,
      required: [true, 'Blog content is required'],
    },
    coverImage: {
      type: String,
      trim: true,
      default: '',
    },
    authorName: {
      type: String,
      trim: true,
      default: 'GoEatOne Team',
    },
    status: {
      type: String,
      enum: ['published', 'draft'],
      default: 'published',
      index: true,
    },
    publishedAt: {
      type: Date,
      default: Date.now,
    },
    views: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

blogPostSchema.index({ status: 1, publishedAt: -1 });
blogPostSchema.index({ title: 'text', excerpt: 'text', content: 'text' });

const BlogPost = mongoose.model<IBlogPost>('BlogPost', blogPostSchema);

export default BlogPost;
