import type {
  ClauseReadinessStatus,
  ContractStatus,
} from "../../data/v2WorkspaceData";

export interface ContractStatusBadgeProps {
  readonly status: ContractStatus;
  readonly count?: number;
}

export interface ClauseReadinessBadgeProps {
  readonly status: ClauseReadinessStatus;
  readonly count?: number;
}
