import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppProviders } from '@/providers'
import { AdminOrdersPage } from './AdminOrdersPage'

const api = vi.hoisted(() => ({
  getAdminOrders: vi.fn(),
  updateOrderStatus: vi.fn(),
  cancelOrder: vi.fn(),
}))

vi.mock('@/features/admin/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...api,
}))

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)

async function renderAndCancel() {
  render(
    <AppProviders>
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>
    </AppProviders>,
  )
  fireEvent.click((await screen.findAllByRole('button', { name: 'لغو شده' }))[0])
  return screen.findByRole('dialog')
}

describe('cancelling from the order list', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.cancelOrder.mockResolvedValue({ success: true })
    api.updateOrderStatus.mockResolvedValue({ order: {} })
    api.getAdminOrders.mockResolvedValue({
      orders: [
        {
          id: 'o1',
          orderNumber: 'JLF-1',
          status: 'PROCESSING',
          finalAmount: 100_000,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
  })

  it('asks first, then cancels for real rather than only changing the status', async () => {
    const dialog = await renderAndCancel()
    expect(api.cancelOrder).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'لغو سفارش' }))

    await waitFor(() => expect(api.cancelOrder).toHaveBeenCalledWith('o1', 'لغو توسط ادمین'))
    expect(api.updateOrderStatus).not.toHaveBeenCalled()
  })

  it('does nothing when the admin backs out', async () => {
    const dialog = await renderAndCancel()

    fireEvent.click(within(dialog).getByRole('button', { name: 'انصراف' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.cancelOrder).not.toHaveBeenCalled()
    expect(api.updateOrderStatus).not.toHaveBeenCalled()
  })
})
