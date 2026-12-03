import mongoose, { Schema, Document } from 'mongoose';

/**
 * Remembers permanent outlet categories that an admin explicitly deleted, so
 * the boot-time seeder does not bring them back on the next restart.
 */
export interface ICategoryTombstone extends Document {
  systemCode: string;
  name?: string;
  deletedAt: Date;
}

const categoryTombstoneSchema = new Schema<ICategoryTombstone>(
  {
    systemCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
    },
    deletedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

const CategoryTombstone = mongoose.model<ICategoryTombstone>(
  'CategoryTombstone',
  categoryTombstoneSchema
);

export default CategoryTombstone;
