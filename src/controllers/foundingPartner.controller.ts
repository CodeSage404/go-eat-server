import { Request, Response, NextFunction } from 'express';
import Restaurant from '../models/restaurant.model';
import foundingPartnerService from '../services/foundingPartner.service';

class FoundingPartnerController {
  /** Admin: programme status, history and current listing allowance for one seller. */
  public getStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const restaurantId = String(req.params.id);
      const restaurant = await Restaurant.findById(restaurantId).populate('owner', 'name email phoneNumber');
      if (!restaurant) return next(new (require('../utils/appError').default)('Restaurant not found', 404));

      const allowance = await foundingPartnerService.enforceListingAllowance(restaurant._id.toString());

      res.status(200).json({
        status: 'success',
        data: {
          restaurantId: restaurant._id,
          planTier: restaurant.subscriptionPlan || 'payg',
          status: foundingPartnerService.getStatus(restaurant),
          history: restaurant.foundingPartnerHistory || [],
          allowance,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  public activate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = (req as any).user;
      const result = await foundingPartnerService.activate(String(req.params.id), admin, {
        months: req.body?.months ? Number(req.body.months) : undefined,
        note: req.body?.note,
      });
      res.status(200).json({
        status: 'success',
        message: 'Founding Partners Programme activated.',
        data: { status: result.status, restaurant: result.restaurant },
      });
    } catch (err) {
      next(err);
    }
  };

  public extend = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = (req as any).user;
      const result = await foundingPartnerService.extend(String(req.params.id), admin, {
        days: req.body?.days ? Number(req.body.days) : undefined,
        months: req.body?.months ? Number(req.body.months) : undefined,
        note: req.body?.note,
      });
      res.status(200).json({
        status: 'success',
        message: 'Founding Partners Programme extended.',
        data: { status: result.status },
      });
    } catch (err) {
      next(err);
    }
  };

  public end = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = (req as any).user;
      const result = await foundingPartnerService.end(String(req.params.id), admin, { note: req.body?.note });
      res.status(200).json({
        status: 'success',
        message: 'Founding Partners Programme ended.',
        data: { status: result.status, allowance: result.allowance },
      });
    } catch (err) {
      next(err);
    }
  };

  /** Partner: own plan, allowance and counters. */
  public getMyAllowance = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const restaurant = await Restaurant.findOne({ owner: user._id });
      if (!restaurant) {
        return res.status(200).json({
          status: 'success',
          data: { allowance: null, status: null, planTier: null },
        });
      }

      const allowance = await foundingPartnerService.enforceListingAllowance(restaurant._id.toString());
      res.status(200).json({
        status: 'success',
        data: {
          restaurantId: restaurant._id,
          planTier: allowance.planTier,
          status: foundingPartnerService.getStatus(restaurant),
          allowance,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  /** Partner: show or hide a single product (subject to the listing allowance). */
  public setProductVisibility = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const restaurant = await Restaurant.findOne({ owner: user._id });
      if (!restaurant) return next(new (require('../utils/appError').default)('Partner outlet not found', 404));

      const isListed = Boolean(req.body?.isListed);
      const allowance = await foundingPartnerService.setProductVisibility(
        restaurant._id.toString(),
        String(req.params.productId),
        isListed
      );

      res.status(200).json({ status: 'success', data: { allowance } });
    } catch (err) {
      next(err);
    }
  };

  /** Partner: bulk show or hide. */
  public bulkSetVisibility = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const restaurant = await Restaurant.findOne({ owner: user._id });
      if (!restaurant) return next(new (require('../utils/appError').default)('Partner outlet not found', 404));

      const productIds: string[] = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
      const isListed = Boolean(req.body?.isListed);
      const allowance = await foundingPartnerService.setProductsVisibility(
        restaurant._id.toString(),
        productIds,
        isListed
      );

      res.status(200).json({ status: 'success', data: { allowance } });
    } catch (err) {
      next(err);
    }
  };
}

export default new FoundingPartnerController();
