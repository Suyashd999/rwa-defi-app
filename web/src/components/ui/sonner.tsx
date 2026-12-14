"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/**
 * Light toast in the card recipe (white, hairline, radius 8, 16 padding). State shows as the icon colour only:
 * no rich fills. The theme is fixed to light (there is no ThemeProvider and no dark grade).
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-info" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-danger" />,
        loading: <Loader2Icon className="size-4 animate-spin text-foreground" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-lg)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast !gap-3 !rounded-lg !border !border-border !bg-popover !p-4 !shadow-none",
          title: "!text-sm !font-medium !text-foreground",
          description: "!text-sm !text-foreground-soft",
          actionButton:
            "!h-8 !rounded-sm !bg-(--tint) !px-3 !text-sm !font-medium !text-foreground hover:!bg-(--tint-hover)",
          cancelButton: "!h-8 !rounded-sm !bg-(--tint) !px-3 !text-sm !font-medium !text-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
