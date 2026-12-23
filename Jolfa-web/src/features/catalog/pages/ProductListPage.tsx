import { useRef } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn, formatNumber } from '@/lib/utils'
import { ProductFilterBar } from '../components/ProductFilterBar'
import { ProductGrid } from '../components/ProductGrid'
import { getProducts } from '../api'
import {
  hasFilters,
  parseFilters,
  parsePage,
  toApiFilters,
  toSearchParams,
  type ListFilters,
} from '../filters'
import type { ProductListMeta } from '../types'

const PAGE_SIZE = 24

export function ProductListPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const listRef = useRef<HTMLElement>(null)
  const filters = parseFilters(searchParams)
  const page = parsePage(searchParams)

  const { data, isError, isPlaceholderData, isFetching, refetch } = useQuery({
    queryKey: ['products', 'list', toSearchParams(filters, page).toString()],
    queryFn: () => getProducts(toApiFilters(filters, page, PAGE_SIZE)),
    placeholderData: keepPreviousData,
    // Matches the API's own cache time: going back to a list seen a moment ago
    // does not ask the server again.
    staleTime: 60_000,
  })

  function goToPage(next: number) {
    setSearchParams(toSearchParams(filters, next))
    listRef.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:py-8">
      <h1 className="mb-4 text-xl font-bold text-foreground md:text-2xl">محصولات</h1>

      <ProductFilterBar
        applied={filters}
        onApply={(next) => setSearchParams(toSearchParams(next))}
      />

      <section
        ref={listRef}
        aria-label="فهرست محصولات"
        aria-busy={isFetching}
        className="mt-5 scroll-mt-20"
      >
        {data ? (
          <>
            <p role="status" className="mb-4 text-sm text-muted-foreground">
              {resultSummary(data.meta, data.products.length)}
            </p>
            {data.products.length > 0 ? (
              <div className={cn('transition-opacity', isPlaceholderData && 'opacity-50')}>
                <ProductGrid products={data.products} />
              </div>
            ) : (
              <EmptyList filters={filters} total={data.meta.total} />
            )}
            <Pagination meta={data.meta} disabled={isPlaceholderData} onChange={goToPage} />
          </>
        ) : isError ? (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center">
            <p className="text-muted-foreground">فهرست محصولات بارگذاری نشد.</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => void refetch()}>
              تلاش دوباره
            </Button>
          </div>
        ) : (
          <div
            aria-label="در حال بارگذاری"
            className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5"
          >
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-[3/4]" />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function resultSummary({ total, page, limit }: ProductListMeta, shown: number): string {
  if (shown === 0) return `${formatNumber(total)} محصول`
  const first = (page - 1) * limit + 1
  return `${formatNumber(total)} محصول، نمایش ${formatNumber(first)} تا ${formatNumber(first + shown - 1)}`
}

function EmptyList({ filters, total }: { filters: ListFilters; total: number }) {
  // Products match, but the URL asks for a page past the last one.
  const isPastTheEnd = total > 0
  const message = isPastTheEnd
    ? 'این صفحه محصولی ندارد.'
    : hasFilters(filters)
      ? 'محصولی با این فیلترها پیدا نشد.'
      : 'هیچ محصولی یافت نشد.'

  return (
    <div className="rounded-2xl border border-border bg-surface p-12 text-center">
      <p className="text-muted-foreground">{message}</p>
      {(isPastTheEnd || hasFilters(filters)) && (
        <Link
          to={isPastTheEnd ? `/products?${toSearchParams(filters)}` : '/products'}
          className="mt-4 inline-block text-sm font-medium text-primary hover:underline"
        >
          {isPastTheEnd ? 'رفتن به صفحه اول' : 'مشاهده همه محصولات'}
        </Link>
      )}
    </div>
  )
}

function Pagination({
  meta,
  disabled,
  onChange,
}: {
  meta: ProductListMeta
  disabled: boolean
  onChange: (page: number) => void
}) {
  if (meta.totalPages <= 1) return null

  return (
    <nav aria-label="صفحه‌بندی" className="mt-8 flex items-center justify-center gap-3">
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || meta.page <= 1}
        // A page past the end comes back to the last real one.
        onClick={() => onChange(Math.min(meta.page - 1, meta.totalPages))}
      >
        قبلی
      </Button>
      <span className="text-sm text-foreground">
        صفحه {formatNumber(meta.page)} از {formatNumber(meta.totalPages)}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || meta.page >= meta.totalPages}
        onClick={() => onChange(meta.page + 1)}
      >
        بعدی
      </Button>
    </nav>
  )
}
