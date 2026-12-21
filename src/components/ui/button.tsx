import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { Button as HeroButton } from "@heroui/react/button"
import { buttonVariants as heroVariants } from "@heroui/styles/components/button"

import { cn } from "@/lib/utils"

// HeroUI's button behind the props the app already uses. Colours are set per variant
// in index.css, from the app's theme.
const VARIANTS = {
  default: "primary",
  destructive: "danger",
  outline: "outline",
  secondary: "secondary",
  ghost: "ghost",
  link: "ghost",
} as const

const SIZES = { default: "md", sm: "sm", lg: "lg", icon: "md" } as const

type Appearance = {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
  className?: string
}

function heroProps({ variant = "default", size = "default", className }: Appearance) {
  return {
    variant: VARIANTS[variant],
    size: SIZES[size],
    isIconOnly: size === "icon",
    className: cn(variant === "link" && "underline-offset-4 hover:underline", className),
  }
}

function buttonVariants(appearance: Appearance = {}) {
  const { className, ...variants } = heroProps(appearance)
  return cn(heroVariants(variants), className)
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    Omit<Appearance, "className"> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, disabled, title, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot
          className={buttonVariants({ variant, size, className })}
          ref={ref}
          title={title}
          {...props}
        />
      )
    }
    return (
      <HeroButton
        {...(props as React.ComponentProps<typeof HeroButton>)}
        {...heroProps({ variant, size, className })}
        ref={ref}
        isDisabled={disabled}
        // HeroUI drops `title`, which the app uses for tooltips.
        render={title ? (domProps) => <button {...(domProps as React.ButtonHTMLAttributes<HTMLButtonElement>)} title={title} /> : undefined}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
