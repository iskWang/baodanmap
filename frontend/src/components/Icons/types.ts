import type { TerritoryCode } from "../../data/v2WorkspaceData";

export interface IconProps {
  readonly className?: string;
  readonly size?: number;
}

export interface TerritoryIconProps extends IconProps {
  readonly code: TerritoryCode;
}
