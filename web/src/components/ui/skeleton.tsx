import { cn } from "@/lib/utils"

/** Static `--secondary` block at the final size of the thing it stands for. No pulse, no shimmer. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn("rounded-sm bg-secondary", className)}
      {...props}
    />
  )
}

export { Skeleton }
