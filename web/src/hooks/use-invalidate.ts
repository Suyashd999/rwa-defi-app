"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

/** Returns a function that refetches every active wagmi/react-query read (call after any tx). */
export function useInvalidateAll(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(() => queryClient.invalidateQueries(), [queryClient]);
}
