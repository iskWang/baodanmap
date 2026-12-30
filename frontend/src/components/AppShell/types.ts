import type { ReactNode } from "react";

export interface AppShellProps {
  readonly children: ReactNode;
  readonly topCenterSlot?: ReactNode;
  readonly showAppNav?: boolean;
}
