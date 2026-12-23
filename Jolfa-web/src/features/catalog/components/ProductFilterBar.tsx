import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpDown, Check, ChevronDown, LayoutGrid, Search, Wallet, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select'
import { cn, formatNumber, formatPrice } from '@/lib/utils'
import { toEnglishDigits } from '@/lib/validation'
import { getCategories } from '../api'
import {
  hasFilters,
  isPriceRangeInvalid,
  isSameFilters,
  MAX_PRICE_DIGITS,
  NO_FILTERS,
  selectableCategories,
  SORT_OPTIONS,
  toggleCategory,
  type ListFilters,
  type ListSort,
} from '../filters'
import type { CategoryTreeDto } from '../types'

const PRICE_PRESETS: { label: string; min?: number; max?: number }[] = [
  { label: 'تا ۵۰۰ هزار', max: 500_000 },
  { label: '۵۰۰ هزار تا ۱ میلیون', min: 500_000, max: 1_000_000 },
  { label: '۱ تا ۱٫۵ میلیون', min: 1_000_000, max: 1_500_000 },
  { label: '۱٫۵ تا ۲ میلیون', min: 1_500_000, max: 2_000_000 },
  { label: 'بیش از ۲ میلیون', min: 2_000_000 },
]

const pill =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border px-3 text-sm lg:px-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const pillIdle = 'border-border bg-surface text-foreground hover:bg-muted'
const pillActive = 'border-primary bg-primary-soft text-primary'

interface ProductFilterBarProps {
  /** What the list below is showing. */
  applied: ListFilters
  onApply: (filters: ListFilters) => void
}

/**
 * The filter bar above the product list.
 *
 * Everything here edits a draft. Only «اعمال فیلترها» (or Enter) hands it over,
 * so picking five filters costs the server one request instead of five.
 */
export function ProductFilterBar({ applied, onApply }: ProductFilterBarProps) {
  const [draft, setDraft] = useState(applied)
  const [lastApplied, setLastApplied] = useState(applied)
  const [openMenu, setOpenMenu] = useState<'categories' | 'price' | null>(null)

  // Follow the URL when it changes from outside: back button, a menu link.
  if (!isSameFilters(applied, lastApplied)) {
    setLastApplied(applied)
    setDraft(applied)
  }

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'tree'],
    queryFn: () => getCategories(true),
    enabled: openMenu === 'categories' || draft.categories.length > 0,
    staleTime: 5 * 60_000,
  })
  const tree = categoriesQuery.data?.categories as CategoryTreeDto[] | undefined

  const isDirty = !isSameFilters(draft, applied)
  const priceInvalid = isPriceRangeInvalid(draft)
  const canApply = isDirty && !priceInvalid

  const update = (changes: Partial<ListFilters>) => setDraft({ ...draft, ...changes })

  function apply() {
    if (!canApply) return
    setOpenMenu(null)
    onApply(draft)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    apply()
  }

  const menuProps = (menu: 'categories' | 'price') => ({
    open: openMenu === menu,
    // A menu may only close itself: moving straight to the other one reports
    // this one closing after that one has opened.
    onOpenChange: (open: boolean) =>
      setOpenMenu((current) => (open ? menu : current === menu ? null : current)),
  })

  return (
    <form
      role="search"
      aria-label="فیلتر محصولات"
      onSubmit={handleSubmit}
      className="rounded-2xl border border-border bg-surface shadow-sm"
    >
      <div className="grid grid-cols-2 items-center gap-2 p-3 sm:flex sm:flex-wrap">
        <div className="col-span-2 w-full lg:w-auto lg:min-w-52 lg:flex-1">
          <Input
            type="search"
            aria-label="جستجو در محصولات"
            placeholder="جستجوی نام محصول ..."
            value={draft.q}
            maxLength={100}
            onChange={(event) => update({ q: event.target.value })}
            icon={<Search className="h-4 w-4" />}
            className="h-10 rounded-full"
          />
        </div>

        <Popover {...menuProps('categories')}>
          <PopoverTrigger asChild>
            <MenuButton
              icon={<LayoutGrid className="h-4 w-4" />}
              label="دسته‌بندی"
              count={draft.categories.length}
            />
          </PopoverTrigger>
          <PopoverContent aria-label="دسته‌بندی" className="w-[56rem]">
            <div className="min-h-0 overflow-y-auto p-4">
              {tree ? (
                <CategoryChoices
                  groups={selectableCategories(tree, draft.categories)}
                  selected={draft.categories}
                  onChange={(categories) => update({ categories })}
                />
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {categoriesQuery.isError
                    ? 'دسته‌بندی‌ها بارگذاری نشد. منو را ببندید و دوباره باز کنید.'
                    : 'در حال بارگذاری ...'}
                </p>
              )}
            </div>
            <MenuFooter
              canClear={draft.categories.length > 0}
              onClear={() => update({ categories: [] })}
              canApply={canApply}
              onApply={apply}
            />
          </PopoverContent>
        </Popover>

        <Popover {...menuProps('price')}>
          <PopoverTrigger asChild>
            <MenuButton
              icon={<Wallet className="h-4 w-4" />}
              label="قیمت"
              count={draft.minPrice || draft.maxPrice ? 1 : 0}
            />
          </PopoverTrigger>
          <PopoverContent aria-label="محدوده قیمت" className="w-96">
            <div className="min-h-0 space-y-4 overflow-y-auto p-4">
              <div className="grid grid-cols-2 gap-3">
                <PriceInput
                  label="از (تومان)"
                  value={draft.minPrice}
                  invalid={priceInvalid}
                  onChange={(minPrice) => update({ minPrice })}
                  onEnter={apply}
                />
                <PriceInput
                  label="تا (تومان)"
                  value={draft.maxPrice}
                  invalid={priceInvalid}
                  onChange={(maxPrice) => update({ maxPrice })}
                  onEnter={apply}
                />
              </div>
              {priceInvalid && (
                <p role="alert" className="text-xs text-danger">
                  «از» نباید بیشتر از «تا» باشد.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {PRICE_PRESETS.map(({ label, min, max }) => {
                  const active = draft.minPrice === min && draft.maxPrice === max
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        update(
                          active
                            ? { minPrice: undefined, maxPrice: undefined }
                            : { minPrice: min, maxPrice: max },
                        )
                      }
                      className={cn(pill, 'h-8 px-3 text-xs', active ? pillActive : pillIdle)}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
            <MenuFooter
              canClear={Boolean(draft.minPrice || draft.maxPrice)}
              onClear={() => update({ minPrice: undefined, maxPrice: undefined })}
              canApply={canApply}
              onApply={apply}
            />
          </PopoverContent>
        </Popover>

        <TogglePill
          label="فقط موجود"
          pressed={draft.inStock}
          onChange={(inStock) => update({ inStock })}
        />
        <TogglePill
          label="تخفیف‌دار"
          pressed={draft.onSale}
          onChange={(onSale) => update({ onSale })}
        />

        <Select value={draft.sort} onValueChange={(sort) => update({ sort: sort as ListSort })}>
          <SelectTrigger
            aria-label="مرتب‌سازی"
            className="h-10 shrink-0 rounded-full px-3 font-medium shadow-none sm:w-auto lg:px-4"
          >
            <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button type="submit" disabled={!canApply} className="h-10 shrink-0 sm:ms-auto">
          اعمال فیلترها
        </Button>
      </div>

      {(hasFilters(draft) || isDirty) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
          {draft.categories.map((slug) => (
            <Chip
              key={slug}
              label={categoryName(tree, slug)}
              onRemove={() => update({ categories: draft.categories.filter((s) => s !== slug) })}
            />
          ))}
          {(draft.minPrice || draft.maxPrice) && (
            <Chip
              label={priceLabel(draft)}
              onRemove={() => update({ minPrice: undefined, maxPrice: undefined })}
            />
          )}
          {draft.featured && (
            <Chip label="محصولات ویژه" onRemove={() => update({ featured: false })} />
          )}
          {hasFilters(draft) && (
            <button
              type="button"
              onClick={() => setDraft({ ...NO_FILTERS, sort: draft.sort })}
              className="rounded-full px-2 py-1 text-xs font-medium text-danger hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              پاک کردن همه
            </button>
          )}
          <p role="status" className="ms-auto text-xs text-muted-foreground">
            {isDirty && 'برای دیدن نتیجه، «اعمال فیلترها» را بزنید.'}
          </p>
        </div>
      )}
    </form>
  )
}

function categoryName(tree: CategoryTreeDto[] | undefined, slug: string): string {
  if (!tree) return '...'
  const match = tree.flatMap((group) => [group, ...group.children]).find((c) => c.slug === slug)
  return match?.name ?? 'دسته‌بندی نامشخص'
}

function priceLabel({ minPrice, maxPrice }: ListFilters): string {
  if (minPrice && maxPrice) return `${formatNumber(minPrice)} تا ${formatPrice(maxPrice)}`
  return minPrice ? `از ${formatPrice(minPrice)}` : `تا ${formatPrice(maxPrice ?? 0)}`
}

function MenuButton({
  icon,
  label,
  count,
  ...props
}: { icon: ReactNode; label: string; count: number } & React.ComponentPropsWithRef<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        pill,
        count > 0 ? pillActive : pillIdle,
        '[&[data-state=open]>svg:last-child]:rotate-180',
      )}
    >
      {icon}
      {label}
      {count > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs text-primary-foreground">
          {formatNumber(count)}
        </span>
      )}
      <ChevronDown className="h-4 w-4 transition-transform" />
    </button>
  )
}

function MenuFooter({
  canClear,
  onClear,
  canApply,
  onApply,
}: {
  canClear: boolean
  onClear: () => void
  canApply: boolean
  onApply: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border p-3">
      <Button type="button" variant="ghost" size="sm" disabled={!canClear} onClick={onClear}>
        پاک کردن
      </Button>
      <Button type="button" size="sm" disabled={!canApply} onClick={onApply}>
        اعمال فیلترها
      </Button>
    </div>
  )
}

function CategoryChoices({
  groups,
  selected,
  onChange,
}: {
  groups: CategoryTreeDto[]
  selected: string[]
  onChange: (selected: string[]) => void
}) {
  if (groups.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">دسته‌بندی‌ای ثبت نشده است.</p>
  }

  return (
    <div className="gap-6 sm:columns-2 lg:columns-3">
      {groups.map((group) => {
        const isWhole = selected.includes(group.slug)
        const isPartial = !isWhole && group.children.some((child) => selected.includes(child.slug))
        return (
          <fieldset key={group.id} className="mb-5 break-inside-avoid">
            <CategoryCheckbox
              category={group}
              checked={isWhole}
              indeterminate={isPartial}
              onToggle={() => onChange(toggleCategory(selected, group.slug, group))}
              className="font-semibold"
            />
            <div className="ms-3 border-s border-border ps-2">
              {group.children.map((child) => (
                <CategoryCheckbox
                  key={child.id}
                  category={child}
                  checked={isWhole || selected.includes(child.slug)}
                  onToggle={() => onChange(toggleCategory(selected, child.slug, group))}
                />
              ))}
            </div>
          </fieldset>
        )
      })}
    </div>
  )
}

function CategoryCheckbox({
  category,
  checked,
  indeterminate = false,
  onToggle,
  className,
}: {
  category: CategoryTreeDto
  checked: boolean
  indeterminate?: boolean
  onToggle: () => void
  className?: string
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted',
        className,
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = indeterminate
        }}
        onChange={onToggle}
        className="h-4 w-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 flex-1">{category.name}</span>
      <span className="text-xs font-normal text-muted-foreground">
        {formatNumber(category.productCount)}
      </span>
    </label>
  )
}

function PriceInput({
  label,
  value,
  invalid,
  onChange,
  onEnter,
}: {
  label: string
  value: number | undefined
  invalid: boolean
  onChange: (value: number | undefined) => void
  onEnter: () => void
}) {
  // The menu is rendered outside the form, so Enter has to be wired by hand.
  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    onEnter()
  }

  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={invalid}
        value={value ? formatNumber(value) : ''}
        onChange={(event) => {
          const digits = toEnglishDigits(event.target.value).replace(/\D/g, '')
          onChange(Number(digits.slice(0, MAX_PRICE_DIGITS)) || undefined)
        }}
        onKeyDown={handleKeyDown}
        className="tabular-nums"
      />
    </label>
  )
}

function TogglePill({
  label,
  pressed,
  onChange,
}: {
  label: string
  pressed: boolean
  onChange: (pressed: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={cn(pill, pressed ? pillActive : pillIdle)}
    >
      <span
        className={cn(
          'flex h-4 w-4 items-center justify-center rounded border',
          pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50',
        )}
      >
        {pressed && <Check className="h-3 w-3" />}
      </span>
      {label}
    </button>
  )
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pe-1 ps-3 text-xs font-medium text-foreground">
      {label}
      <button
        type="button"
        aria-label={`حذف ${label}`}
        onClick={onRemove}
        className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  )
}
