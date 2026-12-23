import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { AppProviders } from '@/providers'
import { ProductListPage } from './ProductListPage'

const api = vi.hoisted(() => ({ getProducts: vi.fn(), getCategories: vi.fn() }))

vi.mock('@/features/catalog/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...api,
}))

Element.prototype.scrollIntoView = vi.fn()

function renderAt(url: string) {
  const router = createMemoryRouter([{ path: '/products', element: <ProductListPage /> }], {
    initialEntries: [url],
  })
  render(
    <AppProviders>
      {/* The app's own client is shared, and would carry lists between tests. */}
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </AppProviders>,
  )
  return router
}

const applyButton = () => screen.getAllByRole('button', { name: 'اعمال فیلترها' })[0]
const searchBox = () => screen.getByRole('searchbox')
const lastRequest = () => api.getProducts.mock.lastCall?.[0]

async function ready() {
  await screen.findByText('شامپو')
  api.getProducts.mockClear()
}

describe('the product list filters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getProducts.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({
        products: [{ id: 'p1', title: 'شامپو', slug: 'p1', price: 100_000, compareAtPrice: null, stockQuantity: 5, shortDescription: null, images: [] }],
        meta: { page, limit: 24, total: 60, totalPages: 3 },
      }),
    )
    api.getCategories.mockResolvedValue({
      categories: [
        {
          id: 'g', name: 'بهداشت', slug: 'g', productCount: 5,
          children: [
            { id: 'a', name: 'خمیردندان', slug: 'a', productCount: 3, children: [] },
            { id: 'b', name: 'مسواک', slug: 'b', productCount: 2, children: [] },
          ],
        },
      ],
    })
  })

  it('asks the server for nothing until Apply, then once for everything', async () => {
    const router = renderAt('/products')
    await ready()
    expect(applyButton()).toBeDisabled()

    fireEvent.change(searchBox(), { target: { value: 'کرم' } })
    fireEvent.click(screen.getByRole('button', { name: 'فقط موجود' }))
    fireEvent.click(screen.getByRole('button', { name: 'تخفیف‌دار' }))
    fireEvent.click(screen.getByRole('button', { name: /^قیمت/ }))
    fireEvent.change(screen.getByLabelText('از (تومان)'), { target: { value: '۵۰۰٬۰۰۰' } })
    // Straight from one menu to the other: the first must not close the second.
    fireEvent.click(screen.getByRole('button', { name: /^دسته‌بندی/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /مسواک/ }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)))

    expect(api.getProducts).not.toHaveBeenCalled()
    expect(router.state.location.search).toBe('')

    const menu = screen.getByRole('dialog')
    fireEvent.click(within(menu).getByRole('button', { name: 'اعمال فیلترها' }))

    await waitFor(() => expect(api.getProducts).toHaveBeenCalledTimes(1))
    expect(lastRequest()).toMatchObject({
      q: 'کرم', categorySlug: 'b', minPrice: 500_000, inStock: true, onSale: true, page: 1,
    })
    expect(new URLSearchParams(router.state.location.search).get('categorySlug')).toBe('b')
  })

  it('does not reload when filters are cleared, only when that is applied', async () => {
    renderAt('/products?inStock=true&minPrice=500000')
    await ready()

    fireEvent.click(screen.getByRole('button', { name: 'پاک کردن همه' }))
    expect(api.getProducts).not.toHaveBeenCalled()

    fireEvent.click(applyButton())
    await waitFor(() => expect(lastRequest()).toMatchObject({ inStock: false, minPrice: undefined }))
  })

  it('turns pages with the applied filters, not the unapplied ones', async () => {
    renderAt('/products?q=کرم')
    await ready()

    fireEvent.click(screen.getByRole('button', { name: 'فقط موجود' }))
    fireEvent.click(screen.getByRole('button', { name: 'بعدی' }))

    await waitFor(() => expect(lastRequest()).toMatchObject({ q: 'کرم', page: 2, inStock: false }))
    expect(screen.getByRole('button', { name: 'فقط موجود' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('goes back to the first page when new filters are applied', async () => {
    renderAt('/products?page=3')
    await ready()

    fireEvent.change(searchBox(), { target: { value: 'کرم' } })
    fireEvent.submit(screen.getByRole('search'))

    await waitFor(() => expect(lastRequest()).toMatchObject({ q: 'کرم', page: 1 }))
  })

  it('reads its filters from a link and follows the back button', async () => {
    const router = renderAt('/products?onSale=true')
    await ready()
    const onSale = () => screen.getByRole('button', { name: 'تخفیف‌دار' })
    expect(onSale()).toHaveAttribute('aria-pressed', 'true')

    await act(() => router.navigate('/products'))
    expect(onSale()).toHaveAttribute('aria-pressed', 'false')

    await act(() => router.navigate(-1))
    expect(onSale()).toHaveAttribute('aria-pressed', 'true')
  })

  it('refuses a price range that is upside down', async () => {
    renderAt('/products')
    await ready()

    fireEvent.click(screen.getByRole('button', { name: /^قیمت/ }))
    fireEvent.change(screen.getByLabelText('از (تومان)'), { target: { value: '900000' } })
    fireEvent.change(screen.getByLabelText('تا (تومان)'), { target: { value: '100000' } })

    expect(screen.getByRole('alert')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByLabelText('تا (تومان)'), { key: 'Enter' })
    expect(api.getProducts).not.toHaveBeenCalled()
  })

  it('says so when the list fails to load, rather than showing it as empty', async () => {
    api.getProducts.mockRejectedValue(new Error('down'))
    renderAt('/products')

    expect(await screen.findByText('فهرست محصولات بارگذاری نشد.')).toBeInTheDocument()
  })
})
