import { prisma } from "../../shared/prisma.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/app-error.js";
import { Prisma } from "@prisma/client";
import { logAudit, buildChangeMetadata } from "../../shared/audit/audit.service.js";
import { uniqueSlug } from "../../shared/slugify.js";
import { foldedSql, searchWords } from "../../shared/search-text.js";
import type { ProductCreateBody, ProductUpdateBody } from "./product.types.js";

export interface ProductListFilters {
  page: number;
  limit: number;
  categorySlug?: string;
  isActive?: "true" | "false";
  /**
   * Set only by the admin route. Without it the `isActive` filter is
   * ignored and the listing stays active-only.
   *
   * `GET /products` is unauthenticated — it serves the storefront — so a
   * filter that can switch off the active-only default is a way for anyone
   * to enumerate unpublished products by asking for them. Hidden products
   * are drafts, discontinued lines and mistakes; they are hidden on purpose.
   */
  adminView?: boolean;
  maxStock?: number;
  onSale?: boolean;
  inStock?: boolean;
  q?: string;
  sort:
    | "price:asc"
    | "price:desc"
    | "createdAt:desc"
    | "createdAt:asc"
    | "title:asc"
    | "title:desc"
    | "stock:asc"
    | "stock:desc";
  minPrice?: number;
  maxPrice?: number;
  featured?: boolean;
}

const publicProductSelect = {
  id: true,
  title: true,
  slug: true,
  description: true,
  shortDescription: true,
  price: true,
  compareAtPrice: true,
  stockQuantity: true,
  weightGrams: true,
  sku: true,
  guarantee: true,
  categoryId: true,
  isActive: true,
  isFeatured: true,
  metaTitle: true,
  metaDescription: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  images: {
    orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }],
    select: {
      id: true,
      url: true,
      altText: true,
      sortOrder: true,
      isPrimary: true,
    },
  },
} satisfies Prisma.ProductSelect;

/**
 * A product belongs to a subcategory, never to a top-level category.
 *
 * Top-level categories exist to group subcategories, and the storefront relies
 * on that: a category page lists its subcategories and aggregates their
 * products. A product hung directly off a top-level category would be counted
 * in the aggregate but reachable through no subcategory, so it would appear in
 * listings and vanish from the drill-down — present and unfindable.
 *
 * Enforced here rather than only in the admin UI because the API is the real
 * boundary: the same rule has to hold for a direct API call, a Semaphore job,
 * or an import script.
 */
async function assertCategoryAcceptsProducts(categoryId: string): Promise<void> {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, name: true, parentId: true },
  });

  if (!category) {
    throw new NotFoundError("Category");
  }

  if (category.parentId === null) {
    throw new AppError(
      `«${category.name}» یک دسته‌بندی اصلی است. محصول باید در یکی از زیردسته‌های آن ثبت شود.`,
      400,
      "PRODUCT_REQUIRES_SUBCATEGORY",
    );
  }
}

/** Every group and subcategory of the catalogue fits; an endless list does not. */
const MAX_CATEGORY_SLUGS = 100;

/**
 * Products matching a shopper's search, or `undefined` when nothing was typed.
 *
 * Every word has to appear in the title or short description, in any order:
 * «اسپری مردانه» finds «اسپری ضد تعریق مردانه». The long description only
 * matches the whole phrase, because scattered words there say little about what
 * the product is.
 *
 * Raw SQL because the stored text needs the same folding as the query, which
 * Prisma's `contains` cannot do.
 */
async function findIdsMatching(q: string): Promise<string[] | undefined> {
  const words = searchWords(q);
  if (words.length === 0) return undefined;

  const names = foldedSql(Prisma.sql`title || ' ' || coalesce(short_description, '')`);
  const description = foldedSql(Prisma.sql`coalesce(description, '')`);
  const everyWord = Prisma.join(
    words.map((word) => Prisma.sql`strpos(${names}, ${word}) > 0`),
    " AND ",
  );

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM products
    WHERE (${everyWord}) OR strpos(${description}, ${words.join(" ")}) > 0`;
  return rows.map((row) => row.id);
}

export async function listProducts(filters: ProductListFilters) {
  const { page, limit, categorySlug, q, sort, minPrice, maxPrice, featured } = filters;
  const { isActive, maxStock, onSale, inStock, adminView } = filters;
  const skip = (page - 1) * limit;

  const where: Prisma.ProductWhereInput = {
    isActive: true,
  };

  const categorySlugs = (categorySlug ?? "").split(",").filter(Boolean).slice(0, MAX_CATEGORY_SLUGS);
  if (categorySlugs.length > 0) {
    // Each slug may name either level, and the two mean different things:
    //
    //   subcategory  -> the products filed directly under it
    //   category     -> everything under all of its subcategories
    //
    // Matching the slug alone (which is what this did) returns nothing at all
    // for a top-level category, because products only ever hang off
    // subcategories. The storefront's category pages would render an empty grid
    // with no error anywhere.
    //
    // Expressed as one OR rather than "look up the category, then query its
    // children" so it stays a single round trip, and stays correct for a
    // subcategory slug without a special case. The two-level cap is what makes
    // one level of `parent` sufficient.
    where.category = {
      isActive: true,
      OR: [
        { slug: { in: categorySlugs } },
        { parent: { slug: { in: categorySlugs }, isActive: true } },
      ],
    };
  }

  const matchingIds = q ? await findIdsMatching(q) : undefined;
  if (matchingIds) where.id = { in: matchingIds };

  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {};
    if (minPrice !== undefined) where.price.gte = minPrice;
    if (maxPrice !== undefined) where.price.lte = maxPrice;
  }

  if (featured) {
    where.isFeatured = true;
  }

  // The storefront only ever shows active products. The admin list needs to
  // reach hidden ones, which is what `isActive` overrides — it is the only way
  // to find a product that was switched off and forgotten.
  //
  // Honoured for the admin route alone. On the public route the parameter is
  // ignored rather than rejected: the storefront has no reason to send it, and
  // a 422 would turn a probe into a signal that the filter exists.
  if (adminView && isActive !== undefined) {
    where.isActive = isActive === "true";
  }

  if (maxStock !== undefined || inStock) {
    where.stockQuantity = { lte: maxStock, gt: inStock ? 0 : undefined };
  }

  if (onSale) {
    // "Discounted" means a struck-through price above the current one. A
    // compareAtPrice equal to or below the price is stale, not a sale.
    where.compareAtPrice = { not: null };
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
      { compareAtPrice: { gt: prisma.product.fields.price } },
    ];
  }

  const orderBy: Prisma.ProductOrderByWithRelationInput = {};
  if (sort === "price:asc") orderBy.price = "asc";
  else if (sort === "price:desc") orderBy.price = "desc";
  else if (sort === "createdAt:asc") orderBy.createdAt = "asc";
  else if (sort === "title:asc") orderBy.title = "asc";
  else if (sort === "title:desc") orderBy.title = "desc";
  else if (sort === "stock:asc") orderBy.stockQuantity = "asc";
  else if (sort === "stock:desc") orderBy.stockQuantity = "desc";
  else orderBy.createdAt = "desc";

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      // Many products share a price. Without a tie-breaker Postgres may order
      // them differently for each page, repeating some and skipping others.
      orderBy: [orderBy, { id: "asc" }],
      skip,
      take: limit,
      select: publicProductSelect,
    }),
    prisma.product.count({ where }),
  ]);

  return {
    products,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getProductBySlug(slug: string) {
  const product = await prisma.product.findUnique({
    where: { slug, isActive: true },
    select: publicProductSelect,
  });

  if (!product) {
    throw new NotFoundError("Product");
  }

  const relatedProducts = await prisma.product.findMany({
    where: {
      categoryId: product.categoryId,
      isActive: true,
      id: { not: product.id },
    },
    orderBy: { createdAt: "desc" as const },
    take: 4,
    select: {
      id: true,
      title: true,
      slug: true,
      price: true,
      // Without this the same product shows a struck-through price in the
      // catalogue grid and no discount at all in this strip, because the card
      // can only render what the summary carries.
      compareAtPrice: true,
      shortDescription: true,
      images: {
        where: { isPrimary: true },
        select: { id: true, url: true, altText: true },
        take: 1,
      },
    },
  });

  return { product, relatedProducts };
}

const productSlugTaken = async (slug: string): Promise<boolean> => {
  const found = await prisma.product.findUnique({ where: { slug }, select: { id: true } });
  return found !== null;
};

export async function createProduct(data: ProductCreateBody) {
  // An explicit slug is the admin's choice, so a clash is an error worth
  // reporting. A derived one is ours to make unique — Persian titles slugify to
  // nothing, so otherwise every product after the first would collide.
  const slug =
    data.slug ??
    (await uniqueSlug(data.title, { prefix: "product", isTaken: productSlugTaken }));

  if (data.slug && (await productSlugTaken(slug))) {
    throw new ConflictError("این اسلاگ محصول قبلاً استفاده شده است");
  }

  if (data.sku) {
    const existingSku = await prisma.product.findUnique({
      where: { sku: data.sku },
      select: { id: true },
    });
    if (existingSku) {
      throw new ConflictError("این شناسه SKU قبلاً استفاده شده است");
    }
  }

  await assertCategoryAcceptsProducts(data.categoryId);

  const images = normalizeImages(data.images);

  const product = await prisma.product.create({
    data: {
      ...data,
      slug,
      images: {
        create: images,
      },
    },
    select: publicProductSelect,
  });

  return { product };
}

export async function createProductWithAudit(data: ProductCreateBody, actorId?: string) {
  const result = await createProduct(data);
  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "CREATE",
      entityType: "Product",
      entityId: result.product.id,
      metadata: { slug: result.product.slug, title: result.product.title },
    });
  }
  return result;
}

export async function updateProduct(slug: string, data: ProductUpdateBody) {
  const product = await prisma.product.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!product) {
    throw new NotFoundError("Product");
  }

  const newSlug = data.slug ?? slug;
  if (newSlug !== slug) {
    const existing = await prisma.product.findUnique({
      where: { slug: newSlug },
      select: { id: true },
    });
    if (existing && existing.id !== product.id) {
      throw new ConflictError("این اسلاگ محصول قبلاً استفاده شده است");
    }
  }

  if (data.sku) {
    const existingSku = await prisma.product.findUnique({
      where: { sku: data.sku },
      select: { id: true },
    });
    if (existingSku && existingSku.id !== product.id) {
      throw new ConflictError("این شناسه SKU قبلاً استفاده شده است");
    }
  }

  if (data.categoryId) {
    await assertCategoryAcceptsProducts(data.categoryId);
  }

  const { images: inputImages, ...restData } = data;
  const updateData: Prisma.ProductUpdateInput = {
    ...restData,
    slug: newSlug,
  };

  if (inputImages) {
    const images = normalizeImages(inputImages);
    await prisma.productImage.deleteMany({ where: { productId: product.id } });
    updateData.images = {
      create: images,
    };
  }

  const updated = await prisma.product.update({
    where: { slug },
    data: updateData,
    select: publicProductSelect,
  });

  return { product: updated };
}

export async function updateProductWithAudit(
  slug: string,
  data: ProductUpdateBody,
  actorId?: string,
) {
  const existing = await prisma.product.findUnique({ where: { slug } });
  const before = existing
    ? {
        title: existing.title,
        price: existing.price,
        stockQuantity: existing.stockQuantity,
        isActive: existing.isActive,
        isFeatured: existing.isFeatured,
      }
    : {};

  const result = await updateProduct(slug, data);

  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "UPDATE",
      entityType: "Product",
      entityId: result.product.id,
      metadata: buildChangeMetadata(before, {
        title: result.product.title,
        price: result.product.price,
        stockQuantity: result.product.stockQuantity,
        isActive: result.product.isActive,
        isFeatured: result.product.isFeatured,
      }),
    });
  }

  return result;
}

export async function deleteProduct(slug: string, actorId?: string): Promise<{ success: true }> {
  const product = await prisma.product.findUnique({
    where: { slug },
    select: { id: true, title: true },
  });
  if (!product) {
    throw new NotFoundError("Product");
  }

  await prisma.product.update({
    where: { slug },
    data: { isActive: false },
  });

  if (actorId) {
    await logAudit({
      userId: actorId,
      action: "DELETE",
      entityType: "Product",
      entityId: product.id,
      metadata: { title: product.title, slug },
    });
  }

  return { success: true };
}


function normalizeImages(images: ProductCreateBody["images"]): ProductCreateBody["images"] {
  const hasPrimary = images.some((image) => image.isPrimary);
  if (!hasPrimary && images.length > 0) {
    return images.map((image, index) => (index === 0 ? { ...image, isPrimary: true } : image));
  }
  return images;
}
