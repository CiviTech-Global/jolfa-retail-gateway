import { describe, expect, it } from 'vitest'
import {
  NO_FILTERS,
  parseFilters,
  parsePage,
  selectableCategories,
  toggleCategory,
  toSearchParams,
} from './filters'
import type { CategoryTreeDto } from './types'

function category(slug: string, productCount: number, children: CategoryTreeDto[] = []) {
  return { id: slug, name: slug, slug, productCount, children } as CategoryTreeDto
}

describe('filters in the URL', () => {
  it('survives a round trip', () => {
    const filters = {
      q: 'شامپو',
      categories: ['a', 'b'],
      minPrice: 100_000,
      maxPrice: 900_000,
      inStock: true,
      onSale: true,
      featured: true,
      sort: 'price:asc' as const,
    }
    const params = toSearchParams(filters, 3)
    expect(parseFilters(params)).toEqual(filters)
    expect(parsePage(params)).toBe(3)
  })

  it('leaves defaults out, and does not depend on the order of picking', () => {
    expect(toSearchParams(NO_FILTERS).toString()).toBe('')
    expect(toSearchParams({ ...NO_FILTERS, categories: ['b', 'a'] }).toString()).toBe(
      toSearchParams({ ...NO_FILTERS, categories: ['a', 'b'] }).toString(),
    )
  })

  it('ignores values the API would refuse', () => {
    const params = new URLSearchParams('minPrice=abc&maxPrice=99999999999&sort=x&page=-2&inStock=1x')
    expect(parseFilters(params)).toEqual(NO_FILTERS)
    expect(parsePage(params)).toBe(1)
  })
})

describe('choosing categories', () => {
  const group = category('g', 3, [category('a', 1), category('b', 1), category('c', 1)])

  it('replaces single picks with the group, and keeps other groups', () => {
    expect(toggleCategory(['a', 'x'], 'g', group)).toEqual(['x', 'g'])
    expect(toggleCategory(['g', 'x'], 'g', group)).toEqual(['x'])
  })

  it('keeps the rest when one is unticked from a whole group', () => {
    expect(toggleCategory(['g'], 'b', group)).toEqual(['a', 'c'])
  })

  it('becomes the group once every subcategory is ticked', () => {
    expect(toggleCategory(['a', 'b'], 'c', group)).toEqual(['g'])
  })

  it('offers no empty category unless it is already selected', () => {
    const tree = [category('g', 1, [category('a', 1), category('empty', 0)]), category('none', 0)]
    const slugs = (selected: string[]) =>
      selectableCategories(tree, selected).flatMap((g) => [g.slug, ...g.children.map((c) => c.slug)])
    expect(slugs([])).toEqual(['g', 'a'])
    expect(slugs(['empty'])).toEqual(['g', 'a', 'empty'])
  })
})
