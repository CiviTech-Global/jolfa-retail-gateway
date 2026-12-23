import * as PopoverPrimitive from '@radix-ui/react-popover'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Popover(props: PopoverPrimitive.PopoverProps) {
  return <PopoverPrimitive.Root {...props} />
}

export function PopoverTrigger(props: PopoverPrimitive.PopoverTriggerProps) {
  return <PopoverPrimitive.Trigger {...props} />
}

export function PopoverContent({
  children,
  className,
  ...props
}: { children: ReactNode; className?: string } & Omit<
  PopoverPrimitive.PopoverContentProps,
  'children' | 'className'
>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align="start"
        sideOffset={8}
        collisionPadding={16}
        // Closing returns focus to the button. When another popover has already
        // taken it, pulling it back would close that one as it opens.
        onCloseAutoFocus={(event) => {
          if (document.activeElement !== document.body) event.preventDefault()
        }}
        {...props}
        className={cn(
          'z-40 flex max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-lg outline-none',
          className,
        )}
      >
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  )
}
