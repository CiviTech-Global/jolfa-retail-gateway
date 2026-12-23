export interface OrderItemDto {
  id: string
  productId: string
  quantity: number
  unitPrice: number
  totalPrice: number
  productTitle: string
  productSku: string | null
  product?: {
    slug: string
    images: { url: string }[]
  }
}

export interface OrderAddressDto {
  id: string
  title: string | null
  recipientName: string
  phone: string
  province: string
  city: string
  district: string | null
  postalCode: string | null
  addressLine: string
}

export interface OrderDto {
  id: string
  userId: string | null
  user?: { firstName: string | null; lastName: string | null; phone: string | null }
  orderNumber: string
  status: 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED'
  paymentStatus: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REFUNDED'
  totalAmount: number
  shippingCost: number
  discountAmount: number
  /** The discount code applied, as it was when the order was placed. */
  discountCode: string | null
  /** What was charged at the time, kept on the order. Zero means no tax. */
  taxAmount: number
  taxLabel: string | null
  /** The rate. Admin-only: omitted from customer order responses. */
  taxBasisPoints?: number
  /** Packaging and پس‌کرایه, as charged and named at the time. Null label means not charged. */
  packagingFee: number
  packagingFeeLabel: string | null
  collectFreightFee: number
  collectFreightFeeLabel: string | null
  finalAmount: number
  trackingNumber: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  items: OrderItemDto[]
  shippingAddress: OrderAddressDto
  payment?: {
    status: string
    gateway: string
  }
}

export interface ShippingAddressInput {
  title?: string
  recipientName: string
  phone: string
  province: string
  city: string
  district?: string
  postalCode?: string
  addressLine: string
}

export interface CreateOrderRequest {
  items: { productId: string; quantity: number }[]
  /** Pick a saved address, or supply `shippingAddress` — exactly one. */
  shippingAddressId?: string
  shippingAddress?: ShippingAddressInput
  /** Also store a typed address in the address book for next time. */
  saveAddress?: boolean
  shippingMethod: 'POST' | 'COURIER'
  customerNote?: string
  /** Priced on the server; a code that no longer applies fails the order with the reason. */
  discountCode?: string
}

export interface OrderListResponse {
  orders: OrderDto[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}
