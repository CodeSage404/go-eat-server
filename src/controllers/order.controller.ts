import { Request, Response } from 'express';
import { z } from 'zod';
import orderService from '../services/order.service';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';
import { OrderStatus, PaymentMethod } from '../models/order.model';
import User from '../models/user.model';
import Restaurant from '../models/restaurant.model';
import Setting from '../models/setting.model';
import emailService from '../services/email.service';
import { resolveRegionalFees } from '../utils/regionalFees';

const orderSchema = z.object({
  restaurant: z.string(),
  items: z.array(z.object({
    foodItem: z.string(),
    name: z.string().optional().default('Food Item'),
    price: z.number().optional().default(0),
    quantity: z.number().min(1).optional().default(1),
    image: z.string().optional(),
    selectedAddons: z.any().optional(),
  })),
  totalAmount: z.number().optional().default(0),
  deliveryFee: z.number().optional().default(0),
  deliveryAddress: z.object({
    street: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zipCode: z.string().optional(),
    coordinates: z.tuple([z.number(), z.number()]).optional(),
    address: z.string().optional(),
    building: z.string().optional(),
    landmark: z.string().optional(),
  }),
  paymentMethod: z.nativeEnum(PaymentMethod).optional().default(PaymentMethod.CARD),
  deliveryMode: z.string().optional(),
  deliveryTime: z.string().optional(),
  deliveryNotes: z.string().optional(),
});

function maskContactPhone(phone?: string): string | undefined {
  if (!phone) return phone;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `•••• ${digits.slice(-3)}`;
}

class OrderController {
  public placeOrder = catchAsync(async (req: any, res: Response) => {
    const body = req.body || {};
    const rawAddress = body.deliveryAddress || {};
    const normalizedAddress = {
      street: rawAddress.street || rawAddress.address || 'Address',
      city: rawAddress.city || '',
      state: rawAddress.state || '',
      zipCode: rawAddress.zipCode || '',
      coordinates: rawAddress.coordinates,
      address: rawAddress.address || rawAddress.street || '',
      building: rawAddress.building || '',
      landmark: rawAddress.landmark || '',
    };

    const normalizedItems = (body.items || []).map((item: any) => ({
      foodItem: item.foodItem || item._id,
      name: item.name || 'Food Item',
      price: Number(item.price) || 0,
      quantity: Number(item.quantity) || 1,
      image: item.image || item.foodItem?.image || '',
      selectedAddons: item.selectedAddons || [],
    }));

    const normalizedBody = {
      ...body,
      items: normalizedItems,
      totalAmount: Number(body.totalAmount) || 0,
      deliveryFee: Number(body.deliveryFee) || 0,
      deliveryAddress: normalizedAddress,
      paymentMethod: body.paymentMethod || PaymentMethod.CARD,
    };

    const validatedData = orderSchema.safeParse(normalizedBody);
    if (!validatedData.success) {
      throw new AppError(validatedData.error.issues.map(i => i.message).join(', '), 400);
    }

    if (!req.user.name) {
      req.user.name = 'Customer';
    }
    if (!req.user.email) {
      req.user.email = `${req.user.phoneNumber || 'customer'}@goeat.com`;
    }

    const order = await orderService.placeOrder({
      ...normalizedBody,
      customer: req.user._id,
    });

    await order.populate('items.foodItem');

    // Send emails immediately only for CASH orders.
    // For CARD orders, emails are sent after successful payment verification.
    if (order.paymentMethod === PaymentMethod.CASH) {
      if (req.user.email && !req.user.email.includes('customer@goeat.com')) {
        emailService.sendTemplateEmail(
          req.user.email,
          'ORDER_CONFIRMED',
          `Order Confirmed: #${order._id.toString().slice(-6).toUpperCase()}`,
          { 
            orderId: order._id, 
            customerName: req.user.name, 
            total: order.totalAmount,
            items: order.items 
          }
        ).catch((err: any) => console.error('Failed to send order email:', err));
      }

      const restaurant = await Restaurant.findById(order.restaurant).populate<{ owner: { email: string; name: string } }>('owner');
      const vendorEmail = restaurant?.businessEmail || restaurant?.owner?.email;

      if (vendorEmail) {
        emailService.sendTemplateEmail(
          vendorEmail,
          'VENDOR_ORDER_RECEIVED',
          `New Order Received: #${order._id.toString().slice(-6).toUpperCase()}`,
          {
            orderId: order._id,
            outletName: restaurant?.name || 'Partner',
            customerName: req.user.name || 'Customer',
            total: order.totalAmount,
            items: order.items,
          },
          'partners'
        ).catch((err: any) => console.error('Failed to send vendor order email:', err));
      }
    }

    res.status(201).json({
      status: 'success',
      data: { order },
    });
  });

  public updateStatus = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const { status, cancelReason, estimatedPrepTime } = req.body;

    if (!Object.values(OrderStatus).includes(status)) {
      throw new AppError('Invalid order status', 400);
    }

    if (
      req.user.role === 'vendor' &&
      (status === OrderStatus.ACCEPTED || status === OrderStatus.PREPARING)
    ) {
      let vendorRestaurant = await Restaurant.findOne({ owner: req.user._id }).select(
        'isVerified complianceStatus'
      );
      if (!vendorRestaurant && req.user.restaurantId) {
        vendorRestaurant = await Restaurant.findById(req.user.restaurantId).select(
          'isVerified complianceStatus'
        );
      }
      if (
        vendorRestaurant &&
        vendorRestaurant.isVerified !== true &&
        vendorRestaurant.complianceStatus !== 'approved'
      ) {
        throw new AppError(
          'You cannot accept orders until your verification documents have been submitted and approved.',
          403
        );
      }
    }

    const order = await orderService.updateOrderStatus(
      id as string,
      status as OrderStatus,
      req.user._id,
      req.user.role,
      cancelReason,
      estimatedPrepTime ? Number(estimatedPrepTime) : undefined
    );

    res.status(200).json({
      status: 'success',
      data: { order },
    });
  });

  public acceptDelivery = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params; // Order ID
    const riderId = req.user._id;

    if (req.user.role === 'rider' && req.user.riderVerificationStatus !== 'approved') {
      throw new AppError(
        'You cannot accept deliveries until your verification documents have been approved by Admin.',
        403
      );
    }

    const order = await orderService.assignRider(id as string, riderId);

    res.status(200).json({
      status: 'success',
      data: { order },
    });
  });

  public getAvailableJobs = catchAsync(async (req: any, res: Response) => {
    const lat = req.query.lat ? parseFloat(req.query.lat as string) : undefined;
    const lng = req.query.lng ? parseFloat(req.query.lng as string) : undefined;
    const riderId = req.user?._id?.toString();

    const orders = await orderService.getAvailableDeliveryJobs(lat, lng, riderId, req.user);
    const privacyFirst = await orderService.isPrivacyFirstDeliveryEnabled();
    const safeOrders = privacyFirst
      ? orders.map((order: any) => orderService.maskOrderForRiderOffer(order))
      : orders;
    res.status(200).json({
      status: 'success',
      results: safeOrders.length,
      data: { orders: safeOrders },
    });
  });

  public declineDelivery = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const riderId = req.user._id;

    await orderService.declineDeliveryJob(id as string, riderId);

    res.status(200).json({
      status: 'success',
      message: 'Job declined successfully',
    });
  });

  public getMyOrders = catchAsync(async (req: any, res: Response) => {
    let orders: any[] = [];
    if (req.user.role === 'customer') {
      orders = await orderService.getCustomerOrders(req.user._id);
      orders = orders.map((ord: any) => {
        const obj = typeof ord?.toObject === 'function' ? ord.toObject() : { ...ord };
        if (obj.rider && typeof obj.rider === 'object') {
          obj.rider.phoneNumber = maskContactPhone(obj.rider.phoneNumber);
          obj.rider.phone = maskContactPhone(obj.rider.phone);
          delete obj.rider.email;
        }
        return obj;
      });
    } else if (req.user.role === 'vendor') {
      const restaurant = await Restaurant.findOne({ owner: req.user._id });
      if (!restaurant) {
        throw new AppError('No restaurant found for this vendor', 404);
      }
      orders = await orderService.getRestaurantOrders(restaurant._id.toString());
      orders = orders.map((ord: any) => {
        const obj = ord.toObject ? ord.toObject() : { ...ord };
        delete obj.deliveryPin;
        if (obj.orderType !== 'pickup') {
          delete obj.deliveryAddress;
        }
        if (obj.customer && typeof obj.customer === 'object') {
          delete obj.customer.phoneNumber;
          delete obj.customer.phone;
          delete obj.customer.email;
        }
        return obj;
      });
    } else if (req.user.role === 'rider') {
      orders = await orderService.getRiderOrders(req.user._id);
      orders = orders.map((ord: any) => {
        const obj = typeof ord?.toObject === 'function' ? ord.toObject() : { ...ord };
        orderService.maskHomeChefKitchenForRider(obj);
        delete obj.collectionPin;
        if (obj.customer && typeof obj.customer === 'object') {
          obj.customer.phoneNumber = maskContactPhone(obj.customer.phoneNumber);
          obj.customer.phone = maskContactPhone(obj.customer.phone);
          delete obj.customer.email;
        }
        if (obj.restaurant && typeof obj.restaurant === 'object') {
          obj.restaurant.businessPhone = maskContactPhone(obj.restaurant.businessPhone);
          obj.restaurant.phone = maskContactPhone(obj.restaurant.phone);
          obj.restaurant.phoneNumber = maskContactPhone(obj.restaurant.phoneNumber);
        }
        return obj;
      });
    }

    res.status(200).json({
      status: 'success',
      results: orders?.length,
      data: { orders },
    });
  });

  public getOrderById = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const order = await orderService.getOrderById(id);
    
    if (!order) {
      throw new AppError('Order not found', 404);
    }

    // Strict IDOR protection: verify caller is admin/staff or a direct party on this order
    const reqUserId = req.user._id.toString();
    const isPrivileged = req.user.role === 'admin' || req.user.role === 'staff';
    const orderCustomerId = (order.customer as any)?._id?.toString() || order.customer?.toString();
    const orderRiderId = (order.rider as any)?._id?.toString() || order.rider?.toString();
    const orderRestaurantOwnerId = (order.restaurant as any)?.owner?._id?.toString() || (order.restaurant as any)?.owner?.toString();
    const orderRestaurantId = (order.restaurant as any)?._id?.toString() || order.restaurant?.toString();
    const matchesVendor =
      req.user.role === 'vendor' &&
      (orderRestaurantOwnerId === reqUserId ||
        (req.user.restaurantId && req.user.restaurantId.toString() === orderRestaurantId));

    if (
      !isPrivileged &&
      orderCustomerId !== reqUserId &&
      orderRiderId !== reqUserId &&
      !matchesVendor
    ) {
      throw new AppError('You do not have permission to access this order', 403);
    }

    const orderObj = (order as any).toObject ? (order as any).toObject() : { ...order };
    if (req.user.role === 'vendor') {
      delete orderObj.deliveryPin;
      if (orderObj.orderType !== 'pickup') {
        delete orderObj.deliveryAddress;
      }
      if (orderObj.customer && typeof orderObj.customer === 'object') {
        delete orderObj.customer.phoneNumber;
        delete orderObj.customer.phone;
        delete orderObj.customer.email;
      }
    }
    if (req.user.role === 'rider') {
      orderService.maskHomeChefKitchenForRider(orderObj);
      delete orderObj.deliveryPin;
      delete orderObj.collectionPin;
      if (orderObj.customer && typeof orderObj.customer === 'object') {
        orderObj.customer.phoneNumber = maskContactPhone(orderObj.customer.phoneNumber);
        orderObj.customer.phone = maskContactPhone(orderObj.customer.phone);
        delete orderObj.customer.email;
      }
      if (orderObj.restaurant && typeof orderObj.restaurant === 'object') {
        orderObj.restaurant.businessPhone = maskContactPhone(orderObj.restaurant.businessPhone);
        orderObj.restaurant.phone = maskContactPhone(orderObj.restaurant.phone);
        orderObj.restaurant.phoneNumber = maskContactPhone(orderObj.restaurant.phoneNumber);
      }
    }
    if (req.user.role === 'customer' && orderObj.rider && typeof orderObj.rider === 'object') {
      orderObj.rider.phoneNumber = maskContactPhone(orderObj.rider.phoneNumber);
      orderObj.rider.phone = maskContactPhone(orderObj.rider.phone);
      delete orderObj.rider.email;
    }

    res.status(200).json({
      status: 'success',
      data: { order: orderObj },
    });
  });

  /**
   * Quick reorder from history
   */
  public reorder = catchAsync(async (req: any, res: Response) => {
    const { orderId, id } = req.params;
    const targetId = orderId || id;
    const newOrder = await orderService.reorder(targetId as string, req.user._id);

    res.status(201).json({
      status: 'success',
      data: { order: newOrder },
    });
  });

  /**
   * Verify delivery PIN from customer and mark order as delivered
   */
  public verifyDeliveryPin = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const pinSchema = z.object({
      pin: z.string().min(4, 'Delivery PIN must be at least 4 digits').max(6, 'Delivery PIN is maximum 6 digits'),
    });

    const validated = pinSchema.safeParse(req.body);
    if (!validated.success) {
      throw new AppError(validated.error.issues.map((i) => i.message).join(', '), 400);
    }

    const order = await orderService.verifyDeliveryPin(
      id,
      validated.data.pin,
      req.user._id.toString(),
      req.user.role
    );

    res.status(200).json({
      status: 'success',
      message: 'Delivery verified successfully',
      data: { order },
    });
  });

  /**
   * Verify Home Chef collection PIN (courier enters the PIN shown by the chef at pickup)
   */
  public verifyCollectionPin = catchAsync(async (req: any, res: Response) => {
    const { id } = req.params;
    const pin = String(req.body?.pin || '').trim();
    if (pin.length < 4 || pin.length > 6) {
      throw new AppError('Collection PIN must be 4 to 6 digits', 400);
    }
    const order = await orderService.verifyCollectionPin(id, pin, req.user._id.toString(), req.user.role);
    res.status(200).json({ status: 'success', message: 'Collection PIN verified successfully', data: { order } });
  });

  /**
   * Calculate dynamic checkout fees (delivery fee, service fee, small order fee)
   */
  public quoteFees = catchAsync(async (req: any, res: Response) => {
    const { outlets, deliveryCoordinates, deliveryAddressText, isPickup, deliveryMode } = req.body;
    if (!outlets || !Array.isArray(outlets) || outlets.length === 0) {
      throw new AppError('Outlets array is required for fee quotation', 400);
    }

    const customerId = req.user?._id?.toString() || (req.body.customerId ? String(req.body.customerId) : undefined);

    const quote = await orderService.quoteCheckoutFees({
      outlets,
      deliveryCoordinates,
      deliveryAddressText,
      isPickup: Boolean(isPickup),
      customerId,
      deliveryMode,
    });

    res.status(200).json({
      status: 'success',
      data: quote,
    });
  });

  /**
   * Place multi-outlet checkout order(s) (Batched Pickup vs Split Delivery)
   */
  public placeMultiOutletOrder = catchAsync(async (req: any, res: Response) => {
    const body = req.body || {};
    const { subOrders, deliveryAddress, paymentMethod, deliveryMode, deliveryTime, deliveryNotes, tipAmount, orderType, promoCode, deliveryOption } = body;

    if (!subOrders || !Array.isArray(subOrders) || subOrders.length === 0) {
      throw new AppError('subOrders array is required for multi-outlet checkout', 400);
    }

    const result = await orderService.processMultiOutletCheckout({
      customerId: req.user._id,
      subOrders,
      deliveryAddress,
      paymentMethod: paymentMethod || PaymentMethod.CARD,
      deliveryMode,
      deliveryTime,
      deliveryNotes,
      tipAmount: Number(tipAmount) || 0,
      orderType,
      promoCode,
      deliveryOption,
    } as any);

    res.status(201).json({
      status: 'success',
      data: result,
    });
  });

  /**
   * Get public platform fee configuration scoped strictly by country/market (NG, UK, IT)
   */
  public getPublicFees = catchAsync(async (req: Request, res: Response) => {
    const setting = await Setting.findOne();
    const marketInput = String(req.query.countryCode || req.query.country || req.query.market || 'NG');
    const regional = resolveRegionalFees(setting, marketInput);
    res.status(200).json({
      status: 'success',
      data: {
        market: regional.market,
        currency: regional.currency,
        deliveryBaseFee: regional.deliveryBaseFee,
        deliveryFeePerKm: regional.deliveryFeePerKm,
        deliveryFeeCalculationMode: regional.deliveryFeeCalculationMode,
        fixedDeliveryFee: regional.fixedDeliveryFee,
        serviceFee: regional.serviceFee,
        smallOrderFee: regional.smallOrderFee,
        smallOrderFeeThreshold: regional.smallOrderFeeThreshold,
        minOrderAmount: regional.minOrderAmount,
        batchPickupThresholdKm: setting?.batchPickupThresholdKm ?? 3.0,
        multiOutletExtraStopFee: regional.multiOutletExtraStopFee,
        maxDeliveryDistance: setting?.maxDeliveryDistance ?? 15,
        firstBiteEnabled: (setting?.firstBiteEnabled === true) || (String(process.env.FIRST_BITE_FREE_ORDER_ENABLED || '').trim().toLowerCase().replace(/['"]/g, '') === 'true'),
        firstBiteCampaignTitle: setting?.firstBiteCampaignTitle || 'Your First Bite is on Us',
        firstBiteDescription: setting?.firstBiteDescription || 'Enjoy your first meal on us as a welcome gift from Go-Eat!',
        firstBiteIsTotallyFree: setting?.firstBiteIsTotallyFree !== false,
        firstBiteMaxFreeAmount: regional.firstBiteMaxFreeAmount,
        enableFreeDeliveryTiers: setting?.enableFreeDeliveryTiers ?? false,
        freeDeliveryTiers: regional.freeDeliveryTiers,
        enableExpressDelivery: setting?.enableExpressDelivery ?? true,
        expressDeliverySurcharge: regional.expressDeliverySurcharge,
      },
    });
  });

  /**
   * Get cancellation transparency preview for an active order
   */
  public getCancellationPreview = catchAsync(async (req: any, res: Response) => {
    const { id, orderId } = req.params;
    const targetId = orderId || id;
    const preview = await orderService.getCancellationPreview(targetId, req.user._id);

    res.status(200).json({
      status: 'success',
      data: preview,
    });
  });

  /**
   * Report an issue on a delivered order (missing, wrong, damaged, quality) within 24h
   */
  public reportOrderIssue = catchAsync(async (req: any, res: Response) => {
    const { id, orderId } = req.params;
    const targetId = orderId || id;
    const { reason, itemIds, notes, customReason, photoUrls } = req.body;

    const result = await orderService.reportOrderIssue(targetId, req.user._id, {
      reason,
      itemIds,
      notes,
      customReason,
      photoUrls,
    });

    res.status(200).json({
      status: 'success',
      data: result,
    });
  });

  /**
   * Update traffic delay status on an active order (Rider action)
   */
  public updateTrafficStatus = catchAsync(async (req: any, res: Response) => {
    const { id, orderId } = req.params;
    const targetId = orderId || id;
    const { isInTraffic, additionalMinutes } = req.body;

    const result = await orderService.updateTrafficStatus(
      targetId,
      req.user._id,
      !!isInTraffic,
      typeof additionalMinutes === 'number' ? additionalMinutes : 10
    );

    res.status(200).json({
      status: 'success',
      data: result,
    });
  });

  /**
   * Reset First Bite free order promotion for authenticated customer (allows easy re-testing)
   */
  public resetFirstBite = catchAsync(async (req: any, res: Response) => {
    const userId = req.user._id;
    await User.findByIdAndUpdate(userId, { hasUsedFirstBiteFreeOrder: false });
    res.status(200).json({
      status: 'success',
      message: 'First Bite promotion has been reset for your account. You can now test it again!',
    });
  });
}

export default new OrderController();
