import * as React from "react"
import { createPortal } from "react-dom"
import { Alert as HeroAlert, CloseButton } from "@heroui/react"

import { cn } from "@/lib/utils"

type AlertProps = {
  variant?: "default" | "destructive" | "success" | "warning"
  /** Show the cross that removes the alert. */
  dismissible?: boolean
  /** Called when the cross is pressed, so the owner of the message can clear it too. */
  onDismiss?: () => void
  className?: string
  children?: React.ReactNode
}

const STATUS = {
  default: "default",
  destructive: "danger",
  success: "success",
  warning: "warning",
} as const

let stack: HTMLElement | null = null

/** One shared column in the top right corner that every dismissible alert is drawn into. */
function alertStack(): HTMLElement {
  if (stack?.isConnected) return stack
  stack = document.createElement("div")
  stack.className =
    "pointer-events-none fixed top-[5.5rem] right-4 z-[100] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
  document.body.appendChild(stack)
  return stack
}

function Alert({ variant = "default", dismissible = true, onDismiss, className, children }: AlertProps) {
  const [dismissed, setDismissed] = React.useState(false)
  if (dismissed) return null

  if (!dismissible) {
    // Permanent notices stay in the page, in the flow.
    return (
      <HeroAlert status={STATUS[variant]} className={cn("w-full", className)}>
        <HeroAlert.Indicator />
        <HeroAlert.Content>{children}</HeroAlert.Content>
      </HeroAlert>
    )
  }

  // Errors float in the top right corner; the container's padding and margins do not apply to them.
  return createPortal(
    <HeroAlert
      status={STATUS[variant]}
      className="pointer-events-auto w-full gap-2 !rounded-2xl !px-3 !py-2 shadow-lg"
    >
      <HeroAlert.Indicator className="shrink-0 !p-0.5" />
      <HeroAlert.Content className="min-w-0 flex-1">{children}</HeroAlert.Content>
      <CloseButton
        className="!size-5 shrink-0 !rounded-lg [&_svg]:!size-3"
        aria-label="Dismiss"
        onPress={() => {
          setDismissed(true)
          onDismiss?.()
        }}
      />
    </HeroAlert>,
    alertStack(),
  )
}

function AlertTitle({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <HeroAlert.Title className={className}>{children}</HeroAlert.Title>
}

function AlertDescription({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <HeroAlert.Description className={cn("line-clamp-2 break-all text-xs leading-5", className)}>{children}</HeroAlert.Description>
}

export { Alert, AlertTitle, AlertDescription }
