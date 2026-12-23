import { beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestApp } from "../../../test/helpers/build-app.js";
import {
  createTestCategory,
  createTestProduct,
  createTestSubcategory,
} from "../../../test/helpers/factories.js";
import { prisma } from "../../shared/prisma.js";

/** The filter bar on /products. Each test is a way it used to give a wrong list. */
describe("GET /products filters", () => {
  let app: FastifyInstance;
  let categoryId: string;

  beforeEach(async () => {
    app = await createTestApp();
    categoryId = (await createTestSubcategory()).id;
  });

  async function titles(params: Record<string, string>): Promise<string[]> {
    const query = new URLSearchParams({ limit: "100", ...params });
    const res = await app.inject({ method: "GET", url: `/api/v1/products?${query}` });
    expect(res.statusCode).toBe(200);
    const { products, meta } = res.json().data as {
      products: { title: string }[];
      meta: { total: number };
    };
    expect(meta.total).toBe(products.length);
    return products.map((p) => p.title).sort();
  }

  describe("search", () => {
    const cases: [name: string, stored: string, typed: string][] = [
      ["words that are not next to each other", "اسپری ضد تعریق مردانه", "اسپری مردانه"],
      ["words in another order", "شامپو بدن کودک", "کودک شامپو"],
      ["Persian digits typed as Latin ones", "کرم حجم ۲۰۰ میلی لیتر", "200"],
      ["Latin digits typed as Persian ones", "کرم حجم 200 میلی لیتر", "۲۰۰"],
      ["a half-space typed as a space", "نرم\u200cکننده لباس", "نرم کننده"],
      ["a space typed as a half-space", "نرم کننده لباس", "نرم\u200cکننده"],
      ["an Arabic keyboard", "کیف آرایشی", "كيف آرايشي"],
      ["a title stored with Arabic letters", "كرم پودر", "کرم پودر"],
      ["alef with madda", "آبرسان پوست", "آبرسان"],
      ["alef typed without its madda", "آبرسان پوست", "ابرسان"],
      ["another letter case", "شکلات Kinder", "kinder"],
    ];

    it.each(cases)("matches %s", async (_name, stored, typed) => {
      await createTestProduct({ categoryId, title: stored });
      await createTestProduct({ categoryId, title: "دستمال مرطوب" });

      expect(await titles({ q: typed })).toEqual([stored]);
    });

    it("needs every word", async () => {
      await createTestProduct({ categoryId, title: "اسپری زنانه" });

      expect(await titles({ q: "اسپری مردانه" })).toEqual([]);
    });

    it("matches the long description by phrase only", async () => {
      const product = await createTestProduct({ categoryId, title: "کرم" });
      await prisma.product.update({
        where: { id: product.id },
        data: { description: "مناسب پوست خشک و حساس" },
      });

      expect(await titles({ q: "پوست خشک" })).toEqual(["کرم"]);
      expect(await titles({ q: "حساس مناسب" })).toEqual([]);
    });

    it("treats % and _ as text, and a blank search as none", async () => {
      await createTestProduct({ categoryId, title: "صابون" });

      expect(await titles({ q: "%" })).toEqual([]);
      expect(await titles({ q: "_" })).toEqual([]);
      expect(await titles({ q: "   " })).toEqual(["صابون"]);
    });

    it("never finds a hidden product", async () => {
      await createTestProduct({ categoryId, title: "صابون مخفی", isActive: false });

      expect(await titles({ q: "صابون" })).toEqual([]);
    });
  });

  it("combines several categories of either level", async () => {
    const group = await createTestCategory();
    const inGroup = await createTestSubcategory({ parentId: group.id });
    const single = await createTestSubcategory();
    await createTestProduct({ categoryId: inGroup.id, title: "الف" });
    await createTestProduct({ categoryId: single.id, title: "ب" });
    await createTestProduct({ categoryId, title: "ج" });

    expect(await titles({ categorySlug: `${group.slug},${single.slug}` })).toEqual(["الف", "ب"]);
    expect(await titles({ categorySlug: single.slug })).toEqual(["ب"]);
  });

  it("offers only what can be bought with inStock", async () => {
    await createTestProduct({ categoryId, title: "موجود", stockQuantity: 1 });
    await createTestProduct({ categoryId, title: "ناموجود", stockQuantity: 0 });

    expect(await titles({ inStock: "true" })).toEqual(["موجود"]);
    expect(await titles({ inStock: "false" })).toEqual(["موجود", "ناموجود"]);
  });

  it("includes both ends of the price range", async () => {
    for (const price of [99_999, 100_000, 200_000, 200_001]) {
      await createTestProduct({ categoryId, title: String(price), price });
    }

    expect(await titles({ minPrice: "100000", maxPrice: "200000" })).toEqual(["100000", "200000"]);
  });

  it("applies every filter at once", async () => {
    const base = { categoryId, price: 80_000, compareAtPrice: 100_000, stockQuantity: 3 };
    await createTestProduct({ ...base, title: "شامپو درست" });
    await createTestProduct({ ...base, title: "شامپو ناموجود", stockQuantity: 0 });
    await createTestProduct({ ...base, title: "شامپو گران", price: 90_000 });
    await createTestProduct({ ...base, title: "شامپو بدون تخفیف", compareAtPrice: null });
    await createTestProduct({ ...base, title: "صابون" });
    await createTestProduct({ ...base, title: "شامپو دسته دیگر", categoryId: undefined });
    const { slug } = await prisma.category.findUniqueOrThrow({ where: { id: categoryId } });

    expect(
      await titles({
        q: "شامپو",
        categorySlug: slug,
        maxPrice: "85000",
        inStock: "true",
        onSale: "true",
      }),
    ).toEqual(["شامپو درست"]);
  });

  it("shows each product once across pages when prices are equal", async () => {
    for (let i = 0; i < 12; i += 1) await createTestProduct({ categoryId, price: 100_000 });

    const seen: string[] = [];
    for (const page of [1, 2, 3, 4]) {
      const res = await app.inject({
        method: "GET",
        url: `/api/v1/products?sort=price:asc&limit=3&page=${page}`,
      });
      seen.push(...(res.json().data.products as { id: string }[]).map((p) => p.id));
    }

    expect(seen).toHaveLength(12);
    expect(seen).toEqual([...seen].sort());
  });

  it("rejects a price the database cannot hold instead of failing", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/products?minPrice=99999999999" });

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });
});
