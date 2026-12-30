import { useNavigate } from "@tanstack/react-router";
import { useV2Workspace } from "../../state/v2WorkspaceState";
import { CompassIcon } from "../Icons";
import "./styles.css";
import type { OnboardingTourBarProps } from "./types";

export function OnboardingTourBar({ className }: OnboardingTourBarProps) {
  const navigate = useNavigate();
  const {
    isTourActive,
    tourStep,
    authToken,
    exitOnboardingTour,
  } = useV2Workspace();

  if (!isTourActive) return null;

  const handleExitToPersonal = () => {
    exitOnboardingTour({ markDismissed: true });
    if (authToken) {
      void navigate({ to: "/", replace: true });
    } else {
      void navigate({ to: "/auth", replace: true });
    }
  };

  const handleExitToAddPolicy = () => {
    exitOnboardingTour({ markDismissed: true });
    if (authToken) {
      void navigate({ to: "/policies", replace: true });
    } else {
      void navigate({
        to: "/auth",
        search: { redirectTo: "/policies" },
        replace: true,
      });
    }
  };

  return (
    <aside
      className={`v2-tour-bar ${className ?? ""}`.trim()}
      aria-label="操作導覽範例提示列"
    >
      <div className="v2-tour-bar-inner">
        <div className="v2-tour-bar-copy">
          <span className="v2-tour-stamp">
            <CompassIcon size={14} />
            <span>操作導覽範例 · 步驟 {tourStep} / 3</span>
          </span>
          <span className="v2-tour-desc">
            目前畫面使用隔離合成保單資料（大樹／球球／高山人壽），不會寫入您的個人空間。
          </span>
        </div>

        <div className="v2-tour-bar-actions">
          {authToken ? (
            <>
              <button
                type="button"
                className="v2-tour-ghost-btn"
                onClick={handleExitToPersonal}
              >
                跳過導覽，進入個人空間
              </button>
              <button
                type="button"
                className="v2-tour-primary-btn"
                onClick={handleExitToAddPolicy}
              >
                結束導覽，新增我的保單
              </button>
            </>
          ) : (
            <button
              type="button"
              className="v2-tour-primary-btn"
              onClick={handleExitToPersonal}
            >
              結束導覽，前往登入／建立我的保單
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
