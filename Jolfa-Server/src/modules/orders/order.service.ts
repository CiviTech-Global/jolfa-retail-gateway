import { Prisma } from "@prisma/client";
import { containsAnyVariant } from "../../shared/search-text.js";
import { notifyOrderEvent, notifyOrderPlaced } from "../../shared/sms/order-notifications.js";
import { queueNotification } from "../../shared/sms/notification-queue.js";
import { prisma } from "../../shared/prisma.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../shared/app-error.js";
import { STOCK_NON_NEGATIVE_CONSTRAINT } from "./order.constants.js";
import { logAudit, buildChangeMetadata } from "../../shared/audit/audit.service.js";
import { shippingAddressSchema } from "./order.types.js";
import { resolveShippingCost } from "./shipping.service.js";
import { getTaxConfig, orderTaxFor } from "./tax.service.js";
import { getOrderFeesConfig, orderFeesFor, totalOrderFees } from "./fees.service.js";
import { reverseTorobPayForCancellation } from "../payments/torobpay.service.js";
import { applyDiscountCode } from "../discounts/discount.service.js";
import type {
  OrderCreateBody,
  OrderListQuery,
  OrderStatusUpdateBody,
} from "./order.types.js";

/** Customers see the tax by name and amount; the rate is for admins only. */
function withoutTaxRate<T extends { taxBasisPoints: number }>(order: T): Omit<T, "taxBasisPoints"> {
  const { taxBasisPoints: _taxBasisPoints, ...rest } = order;
  return rest;
}

/**
 * Resolves the shipping details for a new order, from either a saved book
 * entry or a one-off address typed at checkout. Returns plain fields rather
 * than an id: the order always gets its own immutable snapshot row, so later
 * edits to the book never rewrite the address of a past order.
 */
async function resolveShippingDetails(userId: string, data: OrderCreateBody) {
  if (data.shippingAddress) {
    return data.shippingAddress;
  }

  const saved = await prisma.address.findFirst({
    where: { id: data.shippingAddressId, userId, isSaved: true },
  });

  if (!saved) {
    throw new BadRequestError("آدرس انتخاب‌شده یافت نشد");
  }

  // Re-checked against the same schema a typed address goes through. A stored
  // row can predate a tightened rule or have been written straight through the
  // API, and an order must not reach the payment gateway on a half-filled
  // address just because it came from the book.
  const revalidated = shippingAddressSchema.safeParse({
    title: saved.title ?? undefined,
    recipientName: saved.recipientName,
    phone: saved.phone,
    province: saved.province,
    city: saved.city,
    district: saved.district ?? undefined,
    postalCode: saved.postalCode ?? undefined,
    addressLine: saved.addressLine,
  });

  if (!revalidated.success) {
    const reason = revalidated.error.issues[0]?.message ?? "اطلاعات آدرس کامل نیست";
    throw new BadRequestError(`آدرس انتخاب‌شده کامل نیست: ${reason}`);
  }

  return revalidated.data;
}

/**
 * True when Postgres rejected a write because stock would have gone negative.
 * Prisma surfaces the constraint name inside the driver message rather than as
 * structured metadata, so matching on the name is the available signal.
 */
function isStockConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes(STOCK_NON_NEGATIVE_CONSTRAINT)
  );
}

export async function createOrder(userId: string, data: OrderCreateBody) {
  const productIds = data.items.map((item) => item.productId);

  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, isActive: true },
    select: { id: true, title: true, price: true, stockQuantity: true, sku: true },
  });

  if (products.length !== data.items.length) {
    throw new BadRequestError("برخی از محصولات نامعتبر یا غیرفعال هستند");
  }

  const productMap = new Map(products.map((p) => [p.id, p]));
  let totalAmount = 0;

  for (const item of data.items) {
    const product = productMap.get(item.productId);
    if (!product) {
      throw new BadRequestError("محصول نامعتبر");
    }
    if (product.stockQuantity < item.quantity) {
      throw new ConflictError(`موجودی ${product.title} کافی نیست`);
    }
    totalAmount += product.price * item.quantity;
  }

  // Resolved on the server from the shop's own settings, never taken from the
  // request: the cost is what the customer is charged.
  const shippingCost = await resolveShippingCost(data.shippingMethod);
  // Read before the transaction, not inside it: see orderTaxFor.
  const taxConfig = await getTaxConfig();
  // Packaging and پس‌کرایه, likewise from settings and never from the request.
  const fees = orderFeesFor(await getOrderFeesConfig());

  const orderNumber = generateOrderNumber();
  const shippingDetails = await resolveShippingDetails(userId, data);

  const order = await prisma.$transaction(async (tx) => {
    // Priced inside the transaction: applying the code locks its row until the
    // order is written, so its usage limits hold under concurrent checkouts.
    const discount = data.discountCode
      ? await applyDiscountCode(tx, { code: data.discountCode, userId, subtotal: totalAmount })
      : { discountAmount: 0, discountCode: null, discountCodeId: null };

    // On the items alone, after the discount: delivery is never taxed, and VAT
    // is due on what the customer actually pays for the goods. Resolved on the
    // server for the same reason as the delivery cost.
    const tax = orderTaxFor(taxConfig, totalAmount - discount.discountAmount);
    const finalAmount =
      totalAmount - discount.discountAmount + shippingCost + totalOrderFees(fees) + tax.taxAmount;

    const address = await tx.address.create({
      data: {
        userId,
        ...shippingDetails,
        isDefault: false,
        // The order's own copy, never listed in the address book.
        isSaved: false,
      },
    });

    // "Save this address for next time" — a separate book entry, so editing it
    // later leaves this order's snapshot untouched.
    if (data.shippingAddress && data.saveAddress) {
      const bookCount = await tx.address.count({ where: { userId, isSaved: true } });
      await tx.address.create({
        data: {
          userId,
          ...data.shippingAddress,
          isSaved: true,
          isDefault: bookCount === 0,
        },
      });
    }

    const created = await tx.order.create({
      data: {
        userId,
        orderNumber,
        totalAmount,
        shippingCost,
        ...discount,
        ...tax,
        ...fees,
        finalAmount,
        shippingAddressId: address.id,
        notes: data.customerNote,
        items: {
          create: data.items.map((item) => {
            const product = productMap.get(item.productId)!;
            return {
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: product.price,
              totalPrice: product.price * item.quantity,
              productTitle: product.title,
              productSku: product.sku,
            };
          }),
        },
      },
      include: {
        items: true,
        shippingAddress: true,
      },
    });

    // The check above ran against a read taken before this transaction opened,
    // so it cannot see a concurrent buyer. `UPDATE ... stock - n` takes a row
    // lock, which serialises racing orders; the value it returns is therefore
    // the authoritative post-decrement stock. Going negative means someone else
    // took the last unit first, and throwing rolls the whole order back.
    for (const item of data.items) {
      const product = productMap.get(item.productId)!;
      const soldOut = new ConflictError(`موجودی ${product.title} در طول تراکنش به پایان رسید`);

      let updated: { stockQuantity: number };
      try {
        updated = await tx.product.update({
          where: { id: item.productId },
          data: { stockQuantity: { decrement: item.quantity } },
          select: { stockQuantity: true },
        });
      } catch (error) {
        // The CHECK constraint got there first. That is still "someone else took
        // the last unit", so the buyer sees the same 409 rather than a 500.
        if (isStockConstraintViolation(error)) throw soldOut;
        throw error;
      }

      if (updated.stockQuantity < 0) throw soldOut;
    }

    return created;
  });

  // After the transaction and without awaiting it: an SMS round trip inside the
  // transaction would hold the stock decrement open for the length of a provider
  // call, and awaiting it here would add up to 15 seconds to checkout.
  void queueNotification(notifyOrderPlaced(order.id));

  return { order: withoutTaxRate(order) };
}

export async function listUserOrders(userId: string, query: OrderListQuery) {
  const { page, limit, status } = query;
  const skip = (page - 1) * limit;

  const where = { userId, ...(status ? { status } : {}) };

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      include: {
        items: { include: { product: { select: { slug: true, images: { where: { isPrimary: true }, take: 1 } } } } },
        payment: { select: { status: true, gateway: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return {
    orders: orders.map(withoutTaxRate),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getOrderById(orderId: string, userId: string, userRole: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { product: { select: { slug: true } } } },
      shippingAddress: true,
      payment: true,
      user: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
    },
  });

  if (!order) {
    throw new NotFoundError("Order");
  }

  if (order.userId !== userId && userRole !== "ADMIN") {
    throw new ForbiddenError("شما دسترسی به این سفارش ندارید");
  }

  return { order: userRole === "ADMIN" ? order : withoutTaxRate(order) };
}

export async function listAdminOrders(query: OrderListQuery) {
  const { page, limit, status, paymentStatus, q, from, to, sort } = query;
  const skip = (page - 1) * limit;

  const where: Prisma.OrderWhereInput = {};
  if (status) where.status = status;
  if (paymentStatus) where.paymentStatus = paymentStatus;

  if (q) {
    // The admin is usually holding one of three things: the order number, a
    // tracking code, or a customer on the phone giving their name or mobile.
    where.OR = [
      ...containsAnyVariant("orderNumber", q),
      ...containsAnyVariant("trackingNumber", q),
      {
        user: {
          OR: [
            ...containsAnyVariant("firstName", q),
            ...containsAnyVariant("lastName", q),
            ...containsAnyVariant("phone", q),
          ],
        },
      },
      {
        shippingAddress: {
          OR: [...containsAnyVariant("recipientName", q), ...containsAnyVariant("phone", q)],
        },
      },
    ];
  }

  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = new Date(from);
    if (to) {
      // A date-only "to" means the whole of that day. Without this, filtering
      // to today returns nothing, because midnight is before every order in it.
      const end = new Date(to);
      if (!to.includes("T")) end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  const orderBy: Prisma.OrderOrderByWithRelationInput =
    sort === "createdAt:asc"
      ? { createdAt: "asc" }
      : sort === "total:desc"
        ? { finalAmount: "desc" }
        : sort === "total:asc"
          ? { finalAmount: "asc" }
          : { createdAt: "desc" };

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy,
      skip,
      take: limit,
      include: {
        items: { select: { id: true, productTitle: true, quantity: true, unitPrice: true } },
        user: { select: { firstName: true, lastName: true, phone: true } },
        payment: { select: { status: true, gateway: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return {
    orders,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

const ORDER_STATUS_INCLUDE = {
  items: { select: { productTitle: true, quantity: true } },
  user: { select: { phone: true } },
} as const;

export async function updateOrderStatus(
  orderId: string,
  data: OrderStatusUpdateBody,
  actorId?: string,
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) {
    throw new NotFoundError("Order");
  }

  const previousStatus = order.status;

  // Cancelling is more than a status: it returns the stock, records the refund
  // and stops the customer's instalments at TorobPay. Writing the word alone
  // did none of that, and left an order the cancel button then refused.
  if (data.status === "CANCELLED" && previousStatus !== "CANCELLED") {
    await cancelOrder(orderId, data.note, actorId);
    return {
      order: await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_STATUS_INCLUDE }),
    };
  }

  // The stock is back on the shelf and the money returned, so there is nothing
  // left to send. An order cancelled by the old status-only path still has its
  // payment PENDING or COMPLETED: that one may be reopened, which is how an
  // admin gets to cancel it properly.
  if (
    previousStatus === "CANCELLED" &&
    data.status !== "CANCELLED" &&
    (order.paymentStatus === "REFUNDED" || order.paymentStatus === "FAILED")
  ) {
    throw new BadRequestError("سفارش لغو شده را نمی‌توان دوباره فعال کرد");
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      status: data.status,
      notes: data.note ? `${order.notes ?? ""}\n[${new Date().toISOString()}] ${data.note}`.trim() : order.notes,
    },
    include: ORDER_STATUS_INCLUDE,
  });

  await prisma.orderStatusHistory.create({
    data: {
      orderId,
      previousStatus,
      newStatus: data.status,
      changedById: actorId,
      note: data.note,
    },
  });

  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "STATUS_CHANGE",
      entityType: "Order",
      entityId: orderId,
      metadata: {
        previousStatus,
        newStatus: data.status,
        note: data.note,
      },
    });
  }

  // Only on an actual transition: re-saving the same status (which the admin
  // does while adding a note) must not text the customer again.
  if (previousStatus !== data.status) {
    void queueNotification(notifyOrderEvent(orderId, data.status));
  }

  return { order: updated };
}

export async function getAdminOrderDetail(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { product: { select: { slug: true, images: { where: { isPrimary: true }, take: 1 } } } } },
      shippingAddress: true,
      payment: true,
      transactions: { orderBy: { createdAt: "desc" } },
      statusHistory: {
        orderBy: { createdAt: "desc" },
        include: { changedBy: { select: { firstName: true, lastName: true, phone: true } } },
      },
      user: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
    },
  });

  if (!order) {
    throw new NotFoundError("Order");
  }

  return { order };
}

export async function updateOrderTracking(orderId: string, trackingNumber: string, actorId?: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) {
    throw new NotFoundError("Order");
  }

  const before = { trackingNumber: order.trackingNumber };
  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { trackingNumber },
  });

  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "UPDATE",
      entityType: "Order",
      entityId: orderId,
      metadata: buildChangeMetadata(before, { trackingNumber }),
    });
  }

  return { order: updated };
}

export async function cancelOrder(orderId: string, reason?: string, actorId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, payment: true },
  });
  if (!order) {
    throw new NotFoundError("Order");
  }

  if (order.status === "CANCELLED") {
    throw new BadRequestError("سفارش قبلاً لغو شده است");
  }

  if (order.status === "DELIVERED") {
    throw new BadRequestError("سفارش تحویل‌شده را نمی‌توان لغو کرد");
  }

  // A paid TorobPay order is told to TorobPay BEFORE it is cancelled here. If
  // TorobPay refuses, this throws and nothing local changes: an order shown as
  // cancelled while the customer keeps paying instalments on it is the worst
  // outcome available, worse than an admin who has to try again.
  const torobPayReversal = order.payment
    ? await reverseTorobPayForCancellation(order.payment)
    : null;

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: orderId },
      data: {
        status: "CANCELLED",
        paymentStatus: order.paymentStatus === "COMPLETED" ? "REFUNDED" : "FAILED",
        notes: reason ? `${order.notes ?? ""}\n[${new Date().toISOString()}] لغو: ${reason}`.trim() : order.notes,
      },
    });

    for (const item of order.items) {
      await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { increment: item.quantity } },
      });
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId,
        previousStatus: order.status,
        newStatus: "CANCELLED",
        changedById: actorId,
        note: reason,
      },
    });

    if (order.payment?.status === "COMPLETED") {
      // The payments list reads this row: left COMPLETED, a refunded payment
      // would still show as a successful one.
      await tx.payment.update({
        where: { id: order.payment.id },
        data: { status: "REFUNDED" },
      });
      await tx.transaction.create({
        data: {
          orderId: order.id,
          paymentId: order.payment.id,
          type: "REFUND",
          amount: order.payment.amount,
          status: "COMPLETED",
          gateway: order.payment.gateway,
          metadata: {
            reason: reason ?? "Order cancelled",
            // How the money goes back: REVERT is an instant card reversal,
            // CANCEL a Paya transfer of the instalments paid so far.
            ...(torobPayReversal
              ? {
                  torobPayRefund: torobPayReversal.method,
                  torobPayTransactionId: torobPayReversal.transactionId,
                }
              : {}),
          },
        },
      });
    }
  });

  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "CANCEL",
      entityType: "Order",
      entityId: orderId,
      metadata: { previousStatus: order.status, reason },
    });
  }

  void queueNotification(notifyOrderEvent(orderId, "CANCELLED"));

  return { success: true };
}

function generateOrderNumber(): string {
  const prefix = "JLF";
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
  return `${prefix}-${timestamp}-${random}`;
}
