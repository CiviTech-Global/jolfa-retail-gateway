import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { HelmetProvider } from 'react-helmet-async'
import { CheckoutPage } from '@/features/checkout/pages/CheckoutPage'
import { OrderDetailPage } from './pages/OrderDetailPage'
import type { OrderDto } from './types'

/** The shop shows customers the tax by name and amount, and never its rate. */

const LABEL = 'مالیات بر ارزش افزوده'

const mocks = vi.hoisted(() => ({
  enabled: true,
  getOrder: vi.fn(),
}))

vi.mock('@/features/cart/context', () => ({
  useCart: () => ({
    items: [
      { product: { id: 'p1', slug: 'p1', title: 'کالا', price: 1_000_000 }, quantity: 1 },
    ],
    total: 1_000_000,
    clearCart: vi.fn(),
  }),
}))

vi.mock('@/features/cms/hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTaxSettings: () => ({ enabled: mocks.enabled, basisPoints: 700, label: LABEL }),
  useShippingCosts: () => ({ POST: 0, COURIER: 0 }),
  useOrderFees: () => [],
}))

vi.mock('@/features/addresses/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAddresses: vi.fn().mockResolvedValue({ addresses: [] }),
}))

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getOrder: mocks.getOrder,
  getPaymentMethods: vi.fn().mockResolvedValue({ methods: [] }),
}))

// jsdom has none, and the pages animate sections in as they scroll into view.
class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <HelmetProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </HelmetProvider>,
  )
}

function orderWith(taxAmount: number): OrderDto {
  return {
    id: 'o1',
    userId: 'u1',
    orderNumber: 'JRG-1',
    status: 'PROCESSING',
    paymentStatus: 'COMPLETED',
    totalAmount: 1_000_000,
    shippingCost: 0,
    discountAmount: 0,
    discountCode: null,
    taxAmount,
    taxLabel: taxAmount > 0 ? LABEL : null,
    packagingFee: 0,
    packagingFeeLabel: null,
    collectFreightFee: 0,
    collectFreightFeeLabel: null,
    finalAmount: 1_000_000 + taxAmount,
    trackingNumber: null,
    notes: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    items: [],
    shippingAddress: {} as OrderDto['shippingAddress'],
  }
}

function expectTaxWithoutRate(label: HTMLElement) {
  expect(label.parentElement).toHaveTextContent('۷۰٬۰۰۰')
  expect(label.parentElement?.textContent).not.toMatch(/[٪%]/)
}

describe('the tax line customers see', () => {
  beforeEach(() => {
    mocks.enabled = true
  })

  it('has the name and amount but no percentage at checkout', async () => {
    renderAt('/checkout')
    expectTaxWithoutRate(await screen.findByText(LABEL))
  })

  it('is absent at checkout while tax is off', async () => {
    mocks.enabled = false
    renderAt('/checkout')
    expect(await screen.findByText('مجموع')).toBeInTheDocument()
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
  })

  it('has the name and amount but no percentage on a placed order', async () => {
    mocks.getOrder.mockResolvedValue({ order: orderWith(70_000) })
    renderAt('/orders/o1')
    expectTaxWithoutRate(await screen.findByText(LABEL))
  })

  it('is absent on an order that was charged no tax', async () => {
    mocks.getOrder.mockResolvedValue({ order: orderWith(0) })
    renderAt('/orders/o1')
    expect(await screen.findByText('مبلغ نهایی')).toBeInTheDocument()
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
  })
})
