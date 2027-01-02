import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import gsap from "gsap";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PasskeyManagerModal } from "../PasskeyManagerModal";
import {
  animateSlidingIndicator,
  prefersReducedMotion,
  type IndicatorRect,
} from "../../lib/motion";
import { useV2Workspace } from "../../state/v2WorkspaceState";
import {
  ArrowRightIcon,
  BrandMarkIcon,
  ChevronDownIcon,
  CompassIcon,
  EventNavIcon,
  HomeNavIcon,
  LibraryNavIcon,
  LogOutIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  UserIcon,
  XIcon,
} from "../Icons";
import { OnboardingTourBar } from "../OnboardingTourBar";
import "./styles.css";
import type { AppShellProps } from "./types";

const NAV_ITEMS = [
  { to: "/", label: "首頁總覽", icon: HomeNavIcon },
  { to: "/events", label: "就醫事件", icon: EventNavIcon },
  { to: "/policies", label: "保單與條款庫", icon: LibraryNavIcon },
] as const;

let lastDesktopNavRect: IndicatorRect | null = null;

function DesktopNav() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const navRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const [hasIndicator, setHasIndicator] = useState(false);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator) return;
    const activeEl = nav.querySelector<HTMLElement>(".is-active");
    if (!activeEl) return;

    const ctx = gsap.context(() => {
      const nextRect = animateSlidingIndicator(
        indicator,
        activeEl,
        lastDesktopNavRect,
        (settledRect) => {
          lastDesktopNavRect = settledRect;
        },
      );
      if (nextRect) {
        setHasIndicator(true);
      }
    }, navRef);

    return () => ctx.revert();
  }, [pathname]);

  useEffect(() => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator) return;

    const syncIndicatorNow = () => {
      const activeEl = nav.querySelector<HTMLElement>(".is-active");
      if (!activeEl) return;
      const rect = animateSlidingIndicator(indicator, activeEl, null);
      if (rect) {
        lastDesktopNavRect = rect;
      }
    };

    window.addEventListener("resize", syncIndicatorNow);
    let lastNavWidth = nav.clientWidth;
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextNavWidth = nav.clientWidth;
            if (nextNavWidth === lastNavWidth) return;
            lastNavWidth = nextNavWidth;
            syncIndicatorNow();
          })
        : null;
    observer?.observe(nav);

    return () => {
      window.removeEventListener("resize", syncIndicatorNow);
      observer?.disconnect();
    };
  }, []);

  return (
    <nav
      ref={navRef}
      className={`v2-nav ${hasIndicator ? "has-indicator" : ""}`}
      style={{ minWidth: "min-content" }}
      aria-label="主要三大區域導覽"
    >
      <span
        ref={indicatorRef}
        className="v2-nav-indicator"
        aria-hidden="true"
      />
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
        return (
          <Link
            key={item.to}
            to={item.to}
            className={`v2-nav-link ${isActive ? "is-active" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            <Icon size={16} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function MobileBottomNav() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  return (
    <nav className="v2-mobile-nav" aria-label="手機版底部導覽">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
        return (
          <Link
            key={item.to}
            to={item.to}
            className={`v2-mobile-nav-link ${isActive ? "is-active" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            <Icon size={19} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

const COMPACT_SEARCH_WIDTH = 144;
const EXPANDED_SEARCH_WIDTH = 288;
const DESKTOP_MEDIA_QUERY = "(min-width: 900px)";

function matchesDesktopViewport(): boolean {
  return window.matchMedia?.(DESKTOP_MEDIA_QUERY).matches ?? false;
}

function subscribeToDesktopViewport(onChange: () => void) {
  const media = window.matchMedia?.(DESKTOP_MEDIA_QUERY);
  if (!media) return () => {};
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }
  media.addListener(onChange);
  return () => media.removeListener(onChange);
}

const getServerDesktopViewport = () => false;

function GlobalSearchBar() {
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const { homeKeyword, setHomeKeyword } = useV2Workspace();

  const isHome = pathname === "/";
  const isDesktop = useSyncExternalStore(
    subscribeToDesktopViewport,
    matchesDesktopViewport,
    getServerDesktopViewport,
  );
  const [isFocused, setIsFocused] = useState(false);
  const isExpanded = isHome || isFocused;
  const [draft, setDraft] = useState<{ source: string; value: string } | null>(
    null,
  );
  if (draft && draft.source !== homeKeyword) setDraft(null);

  const formRef = useRef<HTMLFormElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevExpandedRef = useRef<boolean | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!isHome || !isDesktop || !input) return;
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    // A background tab can update activeElement without dispatching focus.
    setIsFocused(document.activeElement === input);
  }, [isHome, isDesktop]);

  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;

    if (!isDesktop) {
      prevExpandedRef.current = null;
      form.style.width = "";
      return;
    }

    const computeTargetWidth = () => {
      const clusterWidth = form.parentElement?.clientWidth ?? 640;
      const maxForCluster =
        clusterWidth >= 600
          ? EXPANDED_SEARCH_WIDTH
          : Math.max(120, Math.floor(clusterWidth * 0.44));
      return isExpanded
        ? Math.min(EXPANDED_SEARCH_WIDTH, maxForCluster)
        : Math.min(COMPACT_SEARCH_WIDTH, Math.floor(clusterWidth * 0.28));
    };

    const targetWidth = computeTargetWidth();
    const shouldAnimate =
      prevExpandedRef.current !== null &&
      prevExpandedRef.current !== isExpanded;

    prevExpandedRef.current = isExpanded;
    let widthTween: gsap.core.Tween | undefined;

    if (shouldAnimate) {
      const reduced = prefersReducedMotion();
      widthTween = gsap.to(form, {
        width: targetWidth,
        duration: reduced ? 0.24 : 0.34,
        ease: isExpanded
          ? reduced
            ? "power2.out"
            : "back.out(1.25)"
          : "power2.out",
        overwrite: "auto",
      });
    } else {
      gsap.set(form, { width: targetWidth });
    }

    const parent = form.parentElement;
    let lastParentWidth = parent?.clientWidth;
    const observer =
      parent && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextParentWidth = parent.clientWidth;
            if (nextParentWidth === lastParentWidth) return;
            lastParentWidth = nextParentWidth;
            widthTween?.kill();
            gsap.set(form, { width: computeTargetWidth() });
          })
        : null;
    if (observer && parent) observer.observe(parent);

    return () => {
      observer?.disconnect();
      widthTween?.kill();
    };
  }, [isExpanded, isDesktop]);

  const activeValue =
    !isHome && draft?.source === homeKeyword ? draft.value : homeKeyword;
  const hasValue = activeValue.trim().length > 0;

  const updateKeyword = (value: string) => {
    if (isHome) {
      setHomeKeyword(value);
    } else {
      setDraft({ source: homeKeyword, value });
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLFormElement>) => {
    const nextFocused = e.relatedTarget as Node | null;
    if (nextFocused && e.currentTarget.contains(nextFocused)) {
      return;
    }
    setIsFocused(false);
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = activeValue.trim();
    setDraft(null);
    setHomeKeyword(cleaned);
    inputRef.current?.blur();
    setIsFocused(false);
    if (!isHome) {
      void navigate({ to: "/" });
    }
  };

  return (
    <form
      ref={formRef}
      role="search"
      aria-label="關鍵字即時聚焦保單"
      data-search-expanded={isExpanded ? "true" : "false"}
      className={`v2-top-search ${!isExpanded ? "is-compact" : ""}`}
      style={{ flexShrink: 1, minWidth: 0 }}
      onClick={() => inputRef.current?.focus()}
      onBlur={handleBlur}
      onSubmit={handleSubmit}
    >
      <SearchIcon size={16} className="v2-top-search-icon" />
      <input
        ref={inputRef}
        type="search"
        value={activeValue}
        onFocus={() => setIsFocused(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") inputRef.current?.blur();
        }}
        onChange={(e) => updateKeyword(e.target.value)}
        placeholder={
          isExpanded ? "搜尋症狀或處置（如青光眼）" : "搜尋保障..."
        }
        aria-label="輸入就醫關鍵字聚焦相關保障"
        className="v2-top-search-input"
      />
      {hasValue && isExpanded && (
        <button
          type="button"
          className="v2-icon-clear-btn"
          onClick={(e) => {
            e.stopPropagation();
            updateKeyword("");
            inputRef.current?.focus();
          }}
          aria-label="清除關鍵字"
        >
          <XIcon size={14} />
        </button>
      )}
      {isFocused && (
        <button
          type="submit"
          className="v2-top-search-submit"
          aria-label="送出並前往首頁聚焦"
          title="聚焦相關保障"
        >
          <ArrowRightIcon size={14} />
        </button>
      )}
    </form>
  );
}

export function AppShell({
  children,
  topCenterSlot,
  showAppNav = true,
}: AppShellProps) {
  const navigate = useNavigate();
  const {
    isDemoMode,
    isTourActive,
    startOnboardingTour,
    authToken,
    authEmail,
    authUserId,
    authClient,
    signOut,
    isAuthenticatedOnline,
    storageError,
    clearStorageError,
    syncError,
    clearSyncError,
    hasFailedEventWrites,
    hasUnsavedOnlineWork,
    retryFailedEventWrites,
    noteConflict,
    reloadConflictedNote,
  } = useV2Workspace();

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [managePasskeys, setManagePasskeys] = useState(false);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen]);

  const confirmDiscardIfUnsaved = () => {
    if (!isAuthenticatedOnline || !hasUnsavedOnlineWork) return true;
    return window.confirm(
      "目前尚有未同步的線上草稿、錯誤或版本衝突，切換模式或登出會清除未儲存內容，確定要繼續嗎？",
    );
  };

  const handleReplayTour = () => {
    if (!confirmDiscardIfUnsaved()) return;
    setAccountMenuOpen(false);
    startOnboardingTour();
    void navigate({ to: "/" });
  };

  const handleSignOut = () => {
    if (!confirmDiscardIfUnsaved()) return;
    setAccountMenuOpen(false);
    void signOut();
    void navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="v2-shell">
      <header className="v2-topbar">
        <div className="v2-topbar-inner">
          <div className="v2-brand-group">
            {showAppNav ? (
              <Link to="/" className="v2-brand-link">
                <span className="v2-brand-badge">
                  <BrandMarkIcon size={19} />
                </span>
                <span className="v2-brand-name">BaoDanMap</span>
              </Link>
            ) : (
              <span className="v2-brand-link">
                <span className="v2-brand-badge">
                  <BrandMarkIcon size={19} />
                </span>
                <span className="v2-brand-name">BaoDanMap</span>
              </span>
            )}
          </div>

          <div className="v2-topbar-center-cluster">
            {topCenterSlot ?? <GlobalSearchBar />}
            {showAppNav && (
              <>
                <span className="v2-topbar-divider" aria-hidden="true" />
                <DesktopNav />
              </>
            )}
          </div>

          <div className="v2-topbar-actions">
            {showAppNav && (
              <Link to="/policies" className="v2-topbar-add-btn">
                <PlusIcon size={15} />
                <span>新增保單</span>
              </Link>
            )}

            {authToken ? (
              <div ref={accountMenuRef} className="v2-account-menu">
                <button
                  type="button"
                  ref={accountTrigger}
                  className="v2-account-trigger"
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label="帳號選單"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                >
                  <UserIcon size={15} />
                  <span className="v2-account-email">
                    {authEmail ?? "個人帳號"}
                  </span>
                  <ChevronDownIcon size={14} />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="帳號操作"
                    className="v2-account-dropdown"
                  >
                    <div className="v2-account-dropdown-head">
                      <span className="v2-account-dropdown-label">
                        已登入個人私有空間
                      </span>
                      <span className="v2-account-dropdown-email">
                        {authEmail ?? "雲端個人空間"}
                      </span>
                    </div>
                    {isAuthenticatedOnline && authUserId && (
                      <button
                        type="button"
                        role="menuitem"
                        className="v2-account-dropdown-item"
                        aria-haspopup="dialog"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setManagePasskeys(true);
                        }}
                      >
                        <ShieldCheckIcon size={15} />
                        <span>管理 Passkey</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="v2-account-dropdown-item"
                      onClick={handleReplayTour}
                    >
                      <CompassIcon size={15} />
                      <span>重新觀看操作導覽</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="v2-account-dropdown-item is-danger"
                      onClick={() => void handleSignOut()}
                    >
                      <LogOutIcon size={15} />
                      <span>登出</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {isDemoMode && !isTourActive && (
                  <span className="v2-demo-pill">開發範例檢視</span>
                )}
                <Link to="/auth" className="v2-mode-toggle">
                  登入／註冊
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {managePasskeys && isAuthenticatedOnline && authUserId && (
        <PasskeyManagerModal
          client={authClient}
          expectedUserId={authUserId}
          onClose={() => {
            setManagePasskeys(false);
            accountTrigger.current?.focus();
          }}
        />
      )}

      <OnboardingTourBar />

      {storageError && (
        <div role="alert" className="v2-alert-banner">
          <span>{storageError}</span>
          <button
            type="button"
            className="v2-text-btn"
            onClick={clearStorageError}
          >
            關閉
          </button>
        </div>
      )}

      {noteConflict && (
        <div role="alert" className="v2-alert-banner">
          <span>
            {noteConflict.message}
            {noteConflict.currentVersion !== null
              ? `（目前伺服器版本 v${noteConflict.currentVersion}）`
              : ""}
          </span>
          <button
            type="button"
            className="v2-text-btn"
            onClick={() => {
              void reloadConflictedNote(
                noteConflict.eventId,
                noteConflict.coverageId,
              );
            }}
          >
            重新載入最新資料
          </button>
        </div>
      )}

      {hasFailedEventWrites && (
        <div role="alert" className="v2-alert-banner">
          <span>尚有未同步至伺服器的事件變更，草稿已保留於畫面中。</span>
          <button
            type="button"
            className="v2-text-btn"
            onClick={() => {
              void retryFailedEventWrites();
            }}
          >
            重試失敗寫入
          </button>
        </div>
      )}

      {syncError && (
        <div role="alert" className="v2-alert-banner">
          <span>{syncError}</span>
          <button
            type="button"
            className="v2-text-btn"
            onClick={clearSyncError}
          >
            關閉
          </button>
        </div>
      )}

      <div className="v2-shell-main">{children}</div>

      <footer className="v2-footer" aria-label="產品邊界與免責說明">
        <div className="v2-footer-inner">
          <p className="v2-footer-text">
            BaoDanMap（保單地圖）僅供整理自有保單契約範圍與並排查閱條文原文，不做醫療決策、理賠裁決、理賠試算、投保推薦或代送理賠；實際給付認定以保單條款原文及保險公司正式核定為準。
          </p>
          <span className="v2-footer-meta">
            一次性 OCR 不留原圖 · 雙狀態嚴格分離
          </span>
        </div>
      </footer>

      {showAppNav && <MobileBottomNav />}
    </div>
  );
}
