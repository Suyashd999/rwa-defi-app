import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/**
 * One button pair (tonal): `default` is the filled teal primary; every other variant is the tonal secondary
 * (ink 8% tint, no outline, 14% on hover). `destructive` is the secondary with a danger label, never a red fill.
 * Hover and press motion live in globals.css (`[data-slot="button"]`) so every button moves the same way.
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-sm border border-transparent text-base font-medium whitespace-nowrap outline-none select-none disabled:pointer-events-none disabled:opacity-50 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 aria-invalid:outline-2 aria-invalid:outline-offset-2 aria-invalid:outline-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklab,var(--primary)_86%,black)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        secondary:
          "bg-(--tint) text-secondary-foreground hover:bg-(--tint-hover) aria-expanded:bg-(--tint-hover)",
        outline:
          "bg-(--tint) text-secondary-foreground hover:bg-(--tint-hover) aria-expanded:bg-(--tint-hover)",
        ghost:
          "bg-(--tint) text-secondary-foreground hover:bg-(--tint-hover) aria-expanded:bg-(--tint-hover)",
        destructive:
          "bg-(--tint) text-danger hover:bg-(--tint-hover) focus-visible:outline-danger",
        link: "link h-auto rounded-none bg-transparent p-0 text-foreground",
      },
      size: {
        default: "h-11 px-6",
        lg: "h-11 px-6",
        sm: "h-11 px-4 text-sm md:h-8 md:px-3",
        xs: "h-11 px-4 text-sm md:h-8 md:px-3",
        icon: "size-11",
        "icon-sm": "size-11 md:size-8",
        "icon-xs": "size-11 md:size-8",
        "icon-lg": "size-11",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0 md:h-auto md:px-0" }],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
