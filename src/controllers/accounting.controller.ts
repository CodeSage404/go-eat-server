import { Request, Response } from 'express';
import Order, { OrderStatus } from '../models/order.model';
import Setting from '../models/setting.model';
import { catchAsync } from '../utils/catchAsync';
import AppError from '../utils/appError';

const EXCLUDED_STATUSES = [
  OrderStatus.CANCELLED,
  OrderStatus.CANCELLED_BY_CUSTOMER,
  OrderStatus.CANCELLED_BY_OUTLET,
  OrderStatus.CANCELLED_BY_GOEAT,
  OrderStatus.REJECTED,
];

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function csvEscape(value: any): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

class AccountingController {
  private resolveCurrencyFilter(req: Request): string | null {
    const raw = String(
      (req.query.country as string) ||
      (req.query.countryCode as string) ||
      (req.headers['x-country'] as string) ||
      (req.headers['x-country-code'] as string) ||
      ''
    ).trim().toUpperCase();
    if (!raw || raw === 'ALL') return null;
    if (raw === 'UK' || raw === 'GB' || raw === 'UNITED KINGDOM') return 'GBP';
    if (raw === 'ITALY' || raw === 'IT') return 'EUR';
    if (raw === 'NIGERIA' || raw === 'NG') return 'NGN';
    return null;
  }

  private async buildReport(req: Request) {
    const now = new Date();
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = req.query.to ? new Date(String(req.query.to)) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    if (isNaN(from.getTime()) || isNaN(to.getTime())) throw new AppError('Invalid date range', 400);
    to.setHours(23, 59, 59, 999);

    const currency = this.resolveCurrencyFilter(req);
    const filter: any = {
      createdAt: { $gte: from, $lte: to },
      status: { $nin: EXCLUDED_STATUSES },
      $or: [{ paymentStatus: 'completed' }, { status: { $in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED, OrderStatus.SETTLEMENT_AVAILABLE] } }],
    };
    if (currency) filter.currency = currency;

    const [orders, setting] = await Promise.all([
      Order.find(filter)
        .populate('restaurant', 'name address city country countryCode isHomeChef outletType')
        .populate('customer', 'name')
        .sort({ createdAt: 1 })
        .lean(),
      Setting.findOne(),
    ]);

    const taxRates = setting?.taxRates || [];
    const currencyToCountry: Record<string, string> = { NGN: 'NG', GBP: 'GB', EUR: 'IT' };

    const ledger = orders.map((o: any) => {
      const gross = Number(o.grossAmount) || (o.items || []).reduce((s: number, it: any) => s + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0);
      const commissionRate = o.commissionRate !== undefined && o.commissionRate !== null ? Number(o.commissionRate) : 0;
      const commission = o.commissionAmount !== undefined && o.commissionAmount !== null ? Number(o.commissionAmount) : round2(gross * commissionRate);
      const deliveryFee = Number(o.deliveryFee) || 0;
      const serviceFee = Number(o.serviceFee) || 0;
      const smallOrderFee = Number(o.smallOrderFee) || 0;
      const tip = Number(o.tipAmount) || 0;
      const discount = Number(o.discountAmount) || 0;
      const firstBite = Number(o.firstBiteDiscount) || 0;
      const refund = Number(o.refundAmount) || 0;
      const currencyCode = String(o.currency || 'NGN').toUpperCase();
      const cc = currencyToCountry[currencyCode] || (o.restaurant as any)?.countryCode || 'NG';
      const taxEntry = taxRates.find((t: any) => t.isActive !== false && String(t.countryCode).toUpperCase() === cc);
      const taxRate = Number(o.taxRate) || Number(taxEntry?.rate) || 0;
      const taxLabel = o.taxLabel || taxEntry?.label || 'VAT';
      const taxAmount = Number(o.taxAmount) || round2(gross * taxRate);
      const outletNet = Number(o.outletNetSettlement) || round2(gross - commission);
      const restaurant = o.restaurant || {};
      return {
        orderId: o._id?.toString(),
        date: o.createdAt,
        source: restaurant.name || 'Unknown outlet',
        outletId: restaurant._id?.toString(),
        outletType: restaurant.outletType || 'Restaurant',
        isHomeChef: Boolean(restaurant.isHomeChef || o.isHomeChefOrder),
        city: restaurant.address?.city || o.deliveryAddress?.city || '',
        countryCode: cc,
        currency: currencyCode,
        status: o.status,
        paymentStatus: o.paymentStatus,
        deliveryOption: o.deliveryOption || 'standard',
        gross: round2(gross),
        discount: round2(discount),
        firstBiteDiscount: round2(firstBite),
        commission: round2(commission),
        commissionRate,
        taxLabel,
        taxRate,
        taxAmount: round2(taxAmount),
        deliveryFee: round2(deliveryFee),
        serviceFee: round2(serviceFee),
        smallOrderFee: round2(smallOrderFee),
        tip: round2(tip),
        refund: round2(refund),
        outletNet: round2(outletNet),
        total: round2(o.totalAmount),
      };
    });

    const sum = (key: string) => round2(ledger.reduce((s: number, row: any) => s + (Number(row[key]) || 0), 0));

    const byOutletMap = new Map<string, any>();
    const byDateMap = new Map<string, any>();
    for (const row of ledger) {
      const ok = row.outletId || row.source;
      if (!byOutletMap.has(ok)) {
        byOutletMap.set(ok, {
          outletId: row.outletId,
          source: row.source,
          outletType: row.outletType,
          isHomeChef: row.isHomeChef,
          location: [row.city, row.countryCode].filter(Boolean).join(', '),
          currency: row.currency,
          orders: 0,
          gross: 0,
          taxAmount: 0,
          commission: 0,
          deliveryFee: 0,
          serviceFee: 0,
          smallOrderFee: 0,
          outletNet: 0,
          total: 0,
        });
      }
      const oe = byOutletMap.get(ok);
      oe.orders += 1;
      oe.gross += row.gross;
      oe.taxAmount += row.taxAmount;
      oe.commission += row.commission;
      oe.deliveryFee += row.deliveryFee;
      oe.serviceFee += row.serviceFee;
      oe.smallOrderFee += row.smallOrderFee;
      oe.outletNet += row.outletNet;
      oe.total += row.total;

      const day = new Date(row.date).toISOString().slice(0, 10);
      if (!byDateMap.has(day)) {
        byDateMap.set(day, { date: day, orders: 0, gross: 0, taxAmount: 0, commission: 0, deliveryFee: 0, serviceFee: 0, smallOrderFee: 0, outletNet: 0 });
      }
      const de = byDateMap.get(day);
      de.orders += 1;
      de.gross += row.gross;
      de.taxAmount += row.taxAmount;
      de.commission += row.commission;
      de.deliveryFee += row.deliveryFee;
      de.serviceFee += row.serviceFee;
      de.smallOrderFee += row.smallOrderFee;
      de.outletNet += row.outletNet;
    }

    const roundMapValues = (map: Map<string, any>) =>
      Array.from(map.values()).map((entry) => {
        const out: any = { ...entry };
        for (const k of Object.keys(out)) {
          if (typeof out[k] === 'number' && k !== 'orders') out[k] = round2(out[k]);
        }
        return out;
      });

    const byOutlet = roundMapValues(byOutletMap).sort((a: any, b: any) => b.gross - a.gross);
    const byDate = roundMapValues(byDateMap).sort((a: any, b: any) => a.date.localeCompare(b.date));

    const grossTotal = sum('gross');
    const taxTotal = sum('taxAmount');
    const commissionTotal = sum('commission');
    const deliveryTotal = sum('deliveryFee');
    const serviceTotal = sum('serviceFee');
    const smallOrderTotal = sum('smallOrderFee');
    const refundTotal = sum('refund');
    const totalCharged = sum('total');
    const outletNetTotal = sum('outletNet');
    const platformNet = round2(commissionTotal + deliveryTotal + serviceTotal + smallOrderTotal - refundTotal);

    const taxGroups = new Map<string, any>();
    for (const row of ledger) {
      const key = `${row.countryCode}-${row.taxLabel}-${row.taxRate}`;
      if (!taxGroups.has(key)) {
        taxGroups.set(key, {
          countryCode: row.countryCode,
          label: row.taxLabel,
          rate: row.taxRate,
          ratePercent: round2(row.taxRate * 100),
          taxableSales: 0,
          taxAmount: 0,
          currency: row.currency,
          orders: 0,
        });
      }
      const g = taxGroups.get(key);
      g.taxableSales += row.gross;
      g.taxAmount += row.taxAmount;
      g.orders += 1;
    }

    return {
      range: { from: from.toISOString(), to: to.toISOString() },
      currencyFilter: currency || 'ALL',
      taxRates: taxRates.map((t: any) => ({ ...t, ratePercent: round2((Number(t.rate) || 0) * 100) })),
      summary: {
        orders: ledger.length,
        grossSales: grossTotal,
        taxCollected: taxTotal,
        commission: commissionTotal,
        deliveryFees: deliveryTotal,
        serviceFees: serviceTotal,
        smallOrderFees: smallOrderTotal,
        tips: sum('tip'),
        discounts: round2(sum('discount') + sum('firstBiteDiscount')),
        refunds: refundTotal,
        totalCharged,
        outletNetPayable: outletNetTotal,
        platformNetRevenue: platformNet,
      },
      sections: {
        sales: { total: grossTotal, entries: ledger },
        tax: { total: taxTotal, entries: Array.from(taxGroups.values()).map((g) => ({ ...g, taxableSales: round2(g.taxableSales), taxAmount: round2(g.taxAmount) })) },
        commission: { total: commissionTotal, entries: ledger.map((r) => ({ orderId: r.orderId, date: r.date, source: r.source, currency: r.currency, gross: r.gross, ratePercent: round2(r.commissionRate * 100), commission: r.commission })) },
        fees: {
          total: round2(deliveryTotal + serviceTotal + smallOrderTotal),
          delivery: deliveryTotal,
          service: serviceTotal,
          smallOrder: smallOrderTotal,
          entries: ledger.map((r) => ({ orderId: r.orderId, date: r.date, source: r.source, currency: r.currency, deliveryFee: r.deliveryFee, serviceFee: r.serviceFee, smallOrderFee: r.smallOrderFee })),
        },
        refunds: { total: refundTotal, entries: ledger.filter((r) => r.refund > 0) },
        payouts: { total: outletNetTotal, entries: ledger.map((r) => ({ orderId: r.orderId, date: r.date, source: r.source, currency: r.currency, gross: r.gross, commission: r.commission, outletNet: r.outletNet })) },
      },
      byOutlet,
      byDate,
      ledger,
    };
  }

  public getSummary = catchAsync(async (req: Request, res: Response) => {
    const report = await this.buildReport(req);
    res.status(200).json({ status: 'success', data: report });
  });

  public exportSummary = catchAsync(async (req: Request, res: Response) => {
    const report = await this.buildReport(req);
    const headers = [
      'Order ID', 'Date', 'Source', 'Outlet Type', 'Home Chef', 'City', 'Country', 'Currency',
      'Status', 'Payment Status', 'Gross Sales', 'Tax Label', 'Tax Rate %', 'Tax Amount',
      'Commission', 'Delivery Fee', 'Service Fee', 'Small Order Fee', 'Discount', 'Refund', 'Outlet Net', 'Total Charged',
    ];
    const rows = report.ledger.map((r: any) => [
      r.orderId, r.date ? new Date(r.date).toISOString() : '', r.source, r.outletType, r.isHomeChef ? 'Yes' : 'No',
      r.city, r.countryCode, r.currency, r.status, r.paymentStatus, r.gross, r.taxLabel,
      round2(r.taxRate * 100), r.taxAmount, r.commission, r.deliveryFee, r.serviceFee, r.smallOrderFee,
      r.discount, r.refund, r.outletNet, r.total,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="goeatone-accounting-summary-${Date.now()}.csv"`);
    res.status(200).send('\uFEFF' + csv);
  });
}

export default new AccountingController();
