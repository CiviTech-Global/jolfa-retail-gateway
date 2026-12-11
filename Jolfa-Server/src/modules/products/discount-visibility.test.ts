import { beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestApp } from "../../../test/helpers/build-app.js";
import {
  createTestAdmin,
  createTestProduct,
  createTestSubcategory,
  createTestUser,
  getAuthToken,
} from "../../../test/helpers/factories.js";

describe("compareAtPrice visibility", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = await createTestApp();
  });

  it("omits compareAtPrice from public list and detail responses", async () => {
    const categoryId = (await createTestSubcategory()).id;
    const product = await createTestProduct({
      categoryId,
      price: 80_000,
      compareAtPrice: 120_000,
    });
    await createTestProduct({ categoryId, price: 90_000 });

    const list = await app.inject({ method: "GET", url: "/api/v1/products" });
    expect(list.statusCode).toBe(200);
    for (const item of list.json().data.products as Record<string, unknown>[]) {
      expect(item).not.toHaveProperty("compareAtPrice");
    }

    const detail = await app.inject({ method: "GET", url: `/api/v1/products/${product.slug}` });
    expect(detail.statusCode).toBe(200);
    const body = detail.json().data;
    expect(body.product).not.toHaveProperty("compareAtPrice");
    for (const related of body.relatedProducts as Record<string, unknown>[]) {
      expect(related).not.toHaveProperty("compareAtPrice");
    }
  });

  it("returns compareAtPrice to admins on admin list and detail endpoints", async () => {
    const { user: admin } = await createTestAdmin();
    const headers = { authorization: `Bearer ${getAuthToken(app, admin)}` };
    const product = await createTestProduct({ price: 80_000, compareAtPrice: 120_000 });

    const list = await app.inject({ method: "GET", url: "/api/v1/admin/products", headers });
    expect(list.statusCode).toBe(200);
    const listed = (list.json().data.products as Record<string, unknown>[]).find(
      (item) => item.id === product.id,
    );
    expect(listed?.compareAtPrice).toBe(120_000);

    const detail = await app.inject({
      method: "GET",
      url: `/api/v1/admin/products/${product.slug}`,
      headers,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.product.compareAtPrice).toBe(120_000);
  });

  it("allows admins to load hidden products for editing, but not customers", async () => {
    const hidden = await createTestProduct({ isActive: false, compareAtPrice: 120_000 });
    const { user: customer } = await createTestUser();

    const publicRes = await app.inject({
      method: "GET",
      url: `/api/v1/products/${hidden.slug}`,
    });
    expect(publicRes.statusCode).toBe(404);

    const customerRes = await app.inject({
      method: "GET",
      url: `/api/v1/admin/products/${hidden.slug}`,
      headers: { authorization: `Bearer ${getAuthToken(app, customer)}` },
    });
    expect(customerRes.statusCode).toBe(403);

    const { user: admin } = await createTestAdmin();
    const adminRes = await app.inject({
      method: "GET",
      url: `/api/v1/admin/products/${hidden.slug}`,
      headers: { authorization: `Bearer ${getAuthToken(app, admin)}` },
    });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json().data.product.compareAtPrice).toBe(120_000);
  });
});
