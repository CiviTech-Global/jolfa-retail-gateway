import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestApp } from "../../../test/helpers/build-app.js";
import {
  createTestAdmin,
  createTestProduct,
  createTestUser,
  getAuthToken,
  validShippingAddress,
} from "../../../test/helpers/factories.js";
import { prisma } from "../../shared/prisma.js";

/**
 * Cancelling through the status endpoint used to write the word CANCELLED and
 * nothing else: no stock returned, no refund recorded, TorobPay never told.
 */

const STOCK = 5;
const QUANTITY = 2;

interface Fixture {
  app: FastifyInstance;
  orderId: string;
  productId: string;
  adminToken: string;
}

async function placeOrder(): Promise<Fixture> {
  const app = await createTestApp();
  const { user } = await createTestUser();
  const { user: admin } = await createTestAdmin();
  const product = await createTestProduct({ price: 100_000, stockQuantity: STOCK });
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/orders",
    headers: { authorization: `Bearer ${getAuthToken(app, user)}` },
    payload: {
      items: [{ productId: product.id, quantity: QUANTITY }],
      shippingAddress: validShippingAddress(),
      shippingMethod: "POST",
    },
  });
  expect(res.statusCode).toBe(201);
  return {
    app,
    orderId: res.json().data.order.id,
    productId: product.id,
    adminToken: getAuthToken(app, admin),
  };
}

async function markPaid(orderId: string): Promise<void> {
  const order = await prisma.order.update({
    where: { id: orderId },
    data: { status: "PROCESSING", paymentStatus: "COMPLETED" },
  });
  await prisma.payment.create({
    data: {
      orderId,
      gateway: "ZIBAL",
      amount: order.finalAmount,
      status: "COMPLETED",
      paidAt: new Date(),
    },
  });
}

function setStatus(f: Fixture, status: string, note?: string) {
  return f.app.inject({
    method: "PATCH",
    url: `/api/v1/admin/orders/${f.orderId}/status`,
    headers: { authorization: `Bearer ${f.adminToken}` },
    payload: { status, note },
  });
}

async function stockOf(productId: string): Promise<number> {
  return (await prisma.product.findUniqueOrThrow({ where: { id: productId } })).stockQuantity;
}

const readOrder = (id: string) =>
  prisma.order.findUniqueOrThrow({ where: { id }, include: { payment: true, statusHistory: true } });

describe("cancelling an order by setting its status", () => {
  it("returns the stock of an unpaid order", async () => {
    const f = await placeOrder();
    expect(await stockOf(f.productId)).toBe(STOCK - QUANTITY);

    const res = await setStatus(f, "CANCELLED", "ناموجود");

    expect(res.statusCode).toBe(200);
    expect(res.json().data.order.status).toBe("CANCELLED");
    expect(await stockOf(f.productId)).toBe(STOCK);
    const order = await readOrder(f.orderId);
    expect(order.paymentStatus).toBe("FAILED");
    expect(order.notes).toContain("ناموجود");
    expect(order.statusHistory.filter((entry) => entry.newStatus === "CANCELLED")).toHaveLength(1);
  });

  it("records the refund of a paid order", async () => {
    const f = await placeOrder();
    await markPaid(f.orderId);

    expect((await setStatus(f, "CANCELLED")).statusCode).toBe(200);

    const order = await readOrder(f.orderId);
    expect(order.paymentStatus).toBe("REFUNDED");
    expect(order.payment?.status).toBe("REFUNDED");
    const refund = await prisma.transaction.findFirstOrThrow({
      where: { orderId: f.orderId, type: "REFUND" },
    });
    expect(refund.amount).toBe(order.finalAmount);
  });

  it("returns the stock once, however often it is asked", async () => {
    const f = await placeOrder();
    await setStatus(f, "CANCELLED");
    await setStatus(f, "CANCELLED", "یادداشت");

    expect(await stockOf(f.productId)).toBe(STOCK);
  });

  it("refuses for a delivered order", async () => {
    const f = await placeOrder();
    await prisma.order.update({ where: { id: f.orderId }, data: { status: "DELIVERED" } });

    expect((await setStatus(f, "CANCELLED")).statusCode).toBe(400);

    expect((await readOrder(f.orderId)).status).toBe("DELIVERED");
    expect(await stockOf(f.productId)).toBe(STOCK - QUANTITY);
  });
});

describe("reopening a cancelled order", () => {
  it("is refused once the stock and money have gone back", async () => {
    const f = await placeOrder();
    await setStatus(f, "CANCELLED");

    expect((await setStatus(f, "PROCESSING")).statusCode).toBe(400);
    expect((await readOrder(f.orderId)).status).toBe("CANCELLED");
  });

  it("is allowed for one the old path only half cancelled, so it can be cancelled properly", async () => {
    const f = await placeOrder();
    await markPaid(f.orderId);
    // What the old status-only path left behind.
    await prisma.order.update({ where: { id: f.orderId }, data: { status: "CANCELLED" } });

    expect((await setStatus(f, "PROCESSING")).statusCode).toBe(200);
    expect((await setStatus(f, "CANCELLED")).statusCode).toBe(200);

    expect((await readOrder(f.orderId)).paymentStatus).toBe("REFUNDED");
    expect(await stockOf(f.productId)).toBe(STOCK);
  });
});

describe("other status changes", () => {
  it("still go through, and leave the stock alone", async () => {
    const f = await placeOrder();

    for (const status of ["PROCESSING", "SHIPPED", "DELIVERED"]) {
      expect((await setStatus(f, status)).statusCode).toBe(200);
    }
    expect((await readOrder(f.orderId)).status).toBe("DELIVERED");
    expect(await stockOf(f.productId)).toBe(STOCK - QUANTITY);
  });
});
