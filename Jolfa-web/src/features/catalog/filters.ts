import type { CategoryTreeDto, ProductFilters } from './types'

/**
 * The /products filters. The URL is their only store: a filtered list can be
 * shared, reloaded and stepped back through, and an ordinary link such as a
 * banner's `/products?onSale=true` is a filter like any other.
 */

export const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'جدیدترین' },
  { value: 'createdAt:asc', label: 'قدیمی‌ترین' },
  { value: 'price:asc', label: 'ارزان‌ترین' },
  { value: 'price:desc', label: 'گران‌ترین' },
  { value: 'title:asc', label: 'نام محصول' },
] as const

export type ListSort = (typeof SORT_OPTIONS)[number]['value']

const DEFAULT_SORT: ListSort = 'createdAt:desc'

export interface ListFilters {
  q: string
  /** Slugs of either level; a top-level one stands for all its subcategories. */
  categories: string[]
  minPrice?: number
  maxPrice?: number
  inStock: boolean
  onSale: boolean
  featured: boolean
  sort: ListSort
}

export const NO_FILTERS: ListFilters = {
  q: '',
  categories: [],
  inStock: false,
  onSale: false,
  featured: false,
  sort: DEFAULT_SORT,
}

/** Digits a price may have: up to 999,999,999 Toman. */
export const MAX_PRICE_DIGITS = 9

/** Anything unusable in a hand-edited URL is ignored rather than sent on to fail. */
function parsePrice(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value) || value.length > MAX_PRICE_DIGITS) return undefined
  return Number(value) || undefined
}

export function parseFilters(params: URLSearchParams): ListFilters {
  return {
    q: params.get('q')?.trim() ?? '',
    categories: [...new Set((params.get('categorySlug') ?? '').split(',').filter(Boolean))],
    minPrice: parsePrice(params.get('minPrice')),
    maxPrice: parsePrice(params.get('maxPrice')),
    inStock: params.get('inStock') === 'true',
    onSale: params.get('onSale') === 'true',
    featured: params.get('featured') === 'true',
    sort: SORT_OPTIONS.find((option) => option.value === params.get('sort'))?.value ?? DEFAULT_SORT,
  }
}

export function parsePage(params: URLSearchParams): number {
  const page = Number(params.get('page'))
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

/** The same filters always give the same string, whatever order they were picked in. */
export function toSearchParams(filters: ListFilters, page = 1): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.q.trim()) params.set('q', filters.q.trim())
  if (filters.categories.length > 0) {
    params.set('categorySlug', [...filters.categories].sort().join(','))
  }
  if (filters.minPrice) params.set('minPrice', String(filters.minPrice))
  if (filters.maxPrice) params.set('maxPrice', String(filters.maxPrice))
  if (filters.inStock) params.set('inStock', 'true')
  if (filters.onSale) params.set('onSale', 'true')
  if (filters.featured) params.set('featured', 'true')
  if (filters.sort !== DEFAULT_SORT) params.set('sort', filters.sort)
  if (page > 1) params.set('page', String(page))
  return params
}

export function toApiFilters(filters: ListFilters, page: number, limit: number): ProductFilters {
  const { categories, ...rest } = filters
  return { ...rest, categorySlug: [...categories].sort().join(','), page, limit }
}

export function isSameFilters(a: ListFilters, b: ListFilters): boolean {
  return toSearchParams(a).toString() === toSearchParams(b).toString()
}

/** Whether anything narrows the list. The sort only reorders it. */
export function hasFilters(filters: ListFilters): boolean {
  return !isSameFilters({ ...filters, sort: DEFAULT_SORT }, NO_FILTERS)
}

export function isPriceRangeInvalid({ minPrice, maxPrice }: ListFilters): boolean {
  return minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice
}

/**
 * What the category menu offers: categories with something in them, plus any
 * already selected, so a selection can always be seen and undone.
 */
export function selectableCategories(
  tree: CategoryTreeDto[],
  selected: string[],
): CategoryTreeDto[] {
  const isOffered = (category: CategoryTreeDto) =>
    category.productCount > 0 || selected.includes(category.slug)
  return tree
    .map((group) => ({ ...group, children: group.children.filter(isOffered) }))
    .filter((group) => isOffered(group) || group.children.length > 0)
}

/**
 * Ticks or unticks a category. A whole group is held as its own slug, so
 * unticking one subcategory of a ticked group keeps the others.
 */
export function toggleCategory(
  selected: string[],
  slug: string,
  group: Pick<CategoryTreeDto, 'slug' | 'children'>,
): string[] {
  const childSlugs = group.children.map((child) => child.slug)
  const outside = selected.filter((s) => s !== group.slug && !childSlugs.includes(s))
  const isWhole = selected.includes(group.slug)

  if (slug === group.slug) return isWhole ? outside : [...outside, slug]

  const current = isWhole ? childSlugs : selected.filter((s) => childSlugs.includes(s))
  const next = current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug]
  if (next.length > 1 && next.length === childSlugs.length) return [...outside, group.slug]
  return [...outside, ...next]
}
