import {
  CLAUSE_READINESS_LABELS,
  CONTRACT_STATUS_LABELS,
} from "../../data/v2WorkspaceData";
import "./styles.css";
import type {
  ClauseReadinessBadgeProps,
  ContractStatusBadgeProps,
} from "./types";

export function ContractStatusBadge({
  status,
  count,
}: ContractStatusBadgeProps) {
  return (
    <span className={`v2-badge v2-badge--contract-${status}`}>
      <span
        className={`v2-glyph v2-glyph--dot v2-glyph--contract-${status}`}
        aria-hidden="true"
      />
      <span>
        {CONTRACT_STATUS_LABELS[status]}
        {count !== undefined ? ` ${count}` : ""}
      </span>
    </span>
  );
}

export function ClauseReadinessBadge({
  status,
  count,
}: ClauseReadinessBadgeProps) {
  return (
    <span className={`v2-badge v2-badge--clause-${status}`}>
      <span
        className={`v2-glyph v2-glyph--square v2-glyph--clause-${status}`}
        aria-hidden="true"
      />
      <span>
        {CLAUSE_READINESS_LABELS[status]}
        {count !== undefined ? ` ${count}` : ""}
      </span>
    </span>
  );
}
