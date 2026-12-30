import { useNavigate, useSearch } from "@tanstack/react-router";
import gsap from "gsap";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  BrandMarkIcon,
  CheckIcon,
  CompassIcon,
  EyeIcon,
  EyeOffIcon,
  ShieldCheckIcon,
} from "../components/Icons";
import {
  AuthClientError,
  createAuthClient,
  type AuthClient,
} from "../lib/authClient";
import {
  animateBannerDismiss,
  animateBannerEnter,
  animateErrorShake,
  animateFocusBounce,
  animatePressPop,
} from "../lib/microMotion";
import { prefersReducedMotion } from "../lib/motion";
import {
  readHasReturningAccount,
  useV2Workspace,
} from "../state/v2WorkspaceState";

export function sanitizeRedirectPath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/auth")
  ) {
    return "/";
  }
  return trimmed;
}

interface PreviewSlide {
  readonly step: 1 | 2 | 3;
  readonly badge: string;
  readonly shortLabel: string;
  readonly title: string;
  readonly description: string;
  readonly imageSrc: string;
  readonly imageAlt: string;
}

const PREVIEW_SLIDES: readonly PreviewSlide[] = [
  {
    step: 1,
    badge: "1 / 3 · 關鍵字即時聚焦",
    shortLabel: "1 聚焦保單",
    title: "輸入日常病症，一眼鎖定相關保單",
    description:
      "不必背保險術語，輸入「青光眼手術」或「跌倒」，立刻把相關保障挑出來。",
    imageSrc: "/illustrations/auth-slide-1-focus.webp",
    imageAlt: "日光書桌上整理好的保單資料夾與放大鏡聚焦相關保障的溫和插畫",
  },
  {
    step: 2,
    badge: "2 / 3 · 白話情境引導",
    shortLabel: "2 白話引導",
    title: "回答白話情境題，縮小近似條文範圍",
    description:
      "依身體部位與門診手術 2-2-7、處置 2-2-6 等條件，快速篩出相近的保單條文。",
    imageSrc: "/illustrations/auth-slide-2-guide.webp",
    imageAlt: "書桌上三張漸進卡片與緞帶引導釐清就醫情境的溫和插畫",
  },
  {
    step: 3,
    badge: "3 / 3 · 原文並排核對",
    shortLabel: "3 原文並排",
    title: "去識別化重點與條文原文並排核對",
    description:
      "左看診斷重點、右對條號頁碼與原始 PDF，清楚整理要向保險公司確認的事項。",
    imageSrc: "/illustrations/auth-slide-3-compare.webp",
    imageAlt: "去識別化診斷重點與附書籤保單條文並排平放於書桌上的溫和插畫",
  },
] as const;

function SlideDeskArtwork({ step }: { readonly step: 1 | 2 | 3 }) {
  if (step === 1) {
    return (
      <svg
        viewBox="0 0 1200 900"
        preserveAspectRatio="xMidYMid slice"
        className="v2-auth-backdrop-svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bg-s1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#edf3ee" />
            <stop offset="55%" stopColor="#f6f8f5" />
            <stop offset="100%" stopColor="#e5f0ec" />
          </linearGradient>
        </defs>
        <rect width="1200" height="900" fill="url(#bg-s1)" />
        <path d="M0 0 L520 0 L310 900 L0 900 Z" fill="#ffffff" opacity="0.52" />
        <circle cx="960" cy="180" r="240" fill="#e6f6f4" opacity="0.65" />
        <g transform="translate(150 155)">
          <rect x="0" y="34" width="218" height="310" rx="22" fill="#ffffff" stroke="#0f766e" strokeWidth="3" />
          <rect x="34" y="84" width="136" height="16" rx="8" fill="#0f766e" />
          <rect x="34" y="120" width="110" height="12" rx="6" fill="#99dad3" />
          <rect x="34" y="148" width="144" height="12" rx="6" fill="#dfe4de" />
          <rect x="34" y="176" width="122" height="12" rx="6" fill="#dfe4de" />
          <circle cx="54" cy="284" r="16" fill="#e6f6f4" stroke="#0f766e" strokeWidth="2.5" />

          <rect x="252" y="16" width="232" height="328" rx="22" fill="#ffffff" stroke="#9a3f15" strokeWidth="3" />
          <rect x="288" y="68" width="148" height="16" rx="8" fill="#9a3f15" />
          <rect x="288" y="106" width="116" height="12" rx="6" fill="#edc3ad" />
          <rect x="288" y="136" width="154" height="12" rx="6" fill="#dfe4de" />
          <rect x="288" y="164" width="132" height="12" rx="6" fill="#dfe4de" />
          <rect x="288" y="270" width="32" height="32" rx="8" fill="#fdf1ea" stroke="#9a3f15" strokeWidth="2.5" />

          <rect x="520" y="56" width="150" height="270" rx="18" fill="#e2e8e2" opacity="0.58" />
          <rect x="694" y="56" width="150" height="270" rx="18" fill="#e2e8e2" opacity="0.38" />

          <circle cx="240" cy="196" r="96" fill="#e6f6f4" fillOpacity="0.45" stroke="#0f766e" strokeWidth="5" />
          <path d="M308 264 L382 338" stroke="#0f766e" strokeWidth="10" strokeLinecap="round" />
        </g>
      </svg>
    );
  }
  if (step === 2) {
    return (
      <svg
        viewBox="0 0 1200 900"
        preserveAspectRatio="xMidYMid slice"
        className="v2-auth-backdrop-svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bg-s2" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f5efe9" />
            <stop offset="52%" stopColor="#f7f8f6" />
            <stop offset="100%" stopColor="#e6f2ef" />
          </linearGradient>
        </defs>
        <rect width="1200" height="900" fill="url(#bg-s2)" />
        <circle cx="240" cy="190" r="220" fill="#fdf1ea" opacity="0.7" />
        <g transform="translate(120 150)">
          <path
            d="M150 230 C 280 230, 290 125, 430 125 C 570 125, 600 250, 760 250"
            fill="none"
            stroke="#9a3f15"
            strokeWidth="6"
            strokeDasharray="12 10"
            strokeLinecap="round"
          />
          <rect x="20" y="130" width="240" height="220" rx="22" fill="#ffffff" stroke="#0f766e" strokeWidth="3" />
          <circle cx="84" cy="194" r="22" fill="#e6f6f4" stroke="#0f766e" strokeWidth="2.8" />
          <path d="M74 194 l7 7 l14 -14" fill="none" stroke="#0f766e" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="62" y="246" width="144" height="14" rx="7" fill="#172126" opacity="0.78" />
          <rect x="62" y="278" width="108" height="11" rx="5.5" fill="#99dad3" />

          <rect x="350" y="42" width="252" height="228" rx="22" fill="#ffffff" stroke="#9a3f15" strokeWidth="3" />
          <circle cx="414" cy="108" r="22" fill="#fdf1ea" stroke="#9a3f15" strokeWidth="2.8" />
          <path d="M404 108 l7 7 l14 -14" fill="none" stroke="#9a3f15" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="392" y="160" width="156" height="14" rx="7" fill="#9a3f15" opacity="0.88" />
          <rect x="392" y="192" width="124" height="11" rx="5.5" fill="#edc3ad" />

          <rect x="688" y="128" width="256" height="278" rx="22" fill="#ffffff" stroke="#0f766e" strokeWidth="3" />
          <path d="M858 128 V212 L884 194 L910 212 V128 Z" fill="#0f766e" />
          <rect x="730" y="194" width="106" height="15" rx="7.5" fill="#0f766e" />
          <rect x="730" y="236" width="166" height="12" rx="6" fill="#99dad3" />
          <rect x="730" y="268" width="150" height="12" rx="6" fill="#dfe4de" />
          <rect x="730" y="300" width="132" height="12" rx="6" fill="#dfe4de" />
        </g>
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 1200 900"
      preserveAspectRatio="xMidYMid slice"
      className="v2-auth-backdrop-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bg-s3" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#edf3ef" />
          <stop offset="50%" stopColor="#f7f8f6" />
          <stop offset="100%" stopColor="#f6eee7" />
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg-s3)" />
      <path d="M720 0 L1200 0 L1200 900 L940 900 Z" fill="#ffffff" opacity="0.45" />
      <g transform="translate(150 135)">
        <rect x="0" y="18" width="404" height="396" rx="24" fill="#ffffff" stroke="#9a3f15" strokeWidth="3" />
        <path d="M318 58 L356 74 V104 C356 128 340 146 318 154 C296 146 280 128 280 104 V74 Z" fill="#fdf1ea" stroke="#9a3f15" strokeWidth="2.8" />
        <rect x="46" y="76" width="184" height="18" rx="9" fill="#9a3f15" />
        <rect x="46" y="124" width="198" height="13" rx="6.5" fill="#edc3ad" />
        <rect x="46" y="182" width="300" height="14" rx="7" fill="#dfe4de" />
        <rect x="46" y="220" width="272" height="14" rx="7" fill="#dfe4de" />
        <rect x="46" y="258" width="240" height="14" rx="7" fill="#dfe4de" />
        <rect x="46" y="324" width="164" height="30" rx="15" fill="#fdf1ea" stroke="#edc3ad" strokeWidth="2" />

        <rect x="466" y="18" width="404" height="396" rx="24" fill="#ffffff" stroke="#0f766e" strokeWidth="3" />
        <path d="M768 18 V126 L798 102 L828 126 V18 Z" fill="#0f766e" />
        <rect x="512" y="76" width="204" height="18" rx="9" fill="#0f766e" />
        <rect x="512" y="128" width="292" height="38" rx="10" fill="#e6f6f4" />
        <rect x="532" y="141" width="222" height="12" rx="6" fill="#0f766e" opacity="0.78" />
        <rect x="512" y="196" width="300" height="14" rx="7" fill="#dfe4de" />
        <rect x="512" y="234" width="276" height="14" rx="7" fill="#dfe4de" />
        <rect x="512" y="272" width="236" height="14" rx="7" fill="#dfe4de" />
        <rect x="512" y="324" width="180" height="30" rx="15" fill="#e6f6f4" stroke="#99dad3" strokeWidth="2" />
      </g>
    </svg>
  );
}

type AuthTab = "signin" | "signup";
type AuthView = AuthTab | "recover";

const AUTH_SLOW_HINT_MS = 8_000;
const AUTH_TIMEOUT_MS = 20_000;
const RECOVER_COOLDOWN_SEC = 60;
const SLIDE_AUTO_ADVANCE_MS = 3_000;
const ERROR_AUTO_DISMISS_MS = 4_500;

export interface AuthPageProps {
  readonly authClient?: AuthClient;
  readonly redirectToOverride?: string;
}

export function AuthPage({
  authClient: injectedAuthClient,
  redirectToOverride,
}: AuthPageProps = {}) {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as {
    readonly redirectTo?: unknown;
  };
  const redirectTarget = sanitizeRedirectPath(
    redirectToOverride ?? search?.redirectTo,
  );

  const {
    authToken,
    isTourActive,
    setAuthSession,
    startOnboardingTour,
    signedOutNotice,
    clearSignedOutNotice,
    getLogoutSyncSeq,
    subscribeLogout,
  } = useV2Workspace();

  const [view, setView] = useState<AuthView>(() =>
    readHasReturningAccount() ? "signin" : "signup",
  );
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [userPaused, setUserPaused] = useState<boolean>(() =>
    prefersReducedMotion(),
  );
  const [controlHovered, setControlHovered] = useState<boolean>(false);
  const isSlideAutoPaused = userPaused || controlHovered;
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [passwordTouched, setPasswordTouched] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [slowHint, setSlowHint] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [emailExistsPrompt, setEmailExistsPrompt] = useState<boolean>(false);
  const [recoverResult, setRecoverResult] = useState<{
    readonly kind: "sent" | "smtp_unconfigured";
    readonly message: string;
  } | null>(null);
  const [recoverCooldown, setRecoverCooldown] = useState<number>(0);
  const [failedImages, setFailedImages] = useState<
    Readonly<Record<string, boolean>>
  >({});

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const slideLayerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const slideCopyRef = useRef<HTMLDivElement | null>(null);
  const formPanelRef = useRef<HTMLDivElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const activeDashFillRef = useRef<HTMLSpanElement | null>(null);
  const hasMountedSlideRef = useRef<boolean>(false);
  const hasMountedViewRef = useRef<boolean>(false);
  const abortRef = useRef<AbortController | null>(null);
  const submitSeqRef = useRef<number>(0);

  useEffect(() => {
    if (authToken && !isTourActive) {
      void navigate({ to: redirectTarget, replace: true });
    }
  }, [authToken, isTourActive, navigate, redirectTarget]);

  // Synchronously cancel any in-flight auth request on cross-tab/local logout
  // and clean up GSAP/AbortController on unmount (external subscription, not state mirroring).
  useEffect(() => {
    const layers = slideLayerRefs.current;
    const unsubscribeLogout = subscribeLogout(() => {
      submitSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setBusy(false);
      setSlowHint(false);
    });
    return () => {
      unsubscribeLogout();
      submitSeqRef.current += 1;
      abortRef.current?.abort();
      layers.forEach((layer) => {
        if (!layer) return;
        gsap.killTweensOf(layer);
        const media = layer.querySelector<HTMLElement>(
          ".v2-auth-backdrop-img, .v2-auth-backdrop-svg",
        );
        if (media) gsap.killTweensOf(media);
      });
    };
  }, [subscribeLogout]);

  useEffect(() => {
    if (recoverCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRecoverCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recoverCooldown]);

  // Auto-dismiss transient error banner with GSAP spring retract after 4.5s
  useEffect(() => {
    if (!submitError) return;
    animateBannerEnter(errorBannerRef.current);
    let cancelDismiss: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelDismiss = animateBannerDismiss(errorBannerRef.current, () => {
        setSubmitError(null);
      });
    }, ERROR_AUTO_DISMISS_MS);
    return () => {
      window.clearTimeout(timer);
      cancelDismiss?.();
    };
  }, [submitError]);

  // Auto-advance preview slides every 3 seconds (respects reduced motion initial state & user pause)
  useEffect(() => {
    if (isSlideAutoPaused) return;
    const timer = window.setTimeout(() => {
      setSlideIndex((prev) => (prev + 1) % PREVIEW_SLIDES.length);
    }, SLIDE_AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [slideIndex, isSlideAutoPaused]);

  // Initial entrance choreography for split editorial stage & docked form sheet
  useLayoutEffect(() => {
    const root = shellRef.current;
    if (!root) return;
    const reduced = prefersReducedMotion();
    const ctx = gsap.context(() => {
      const brandRow = root.querySelector<HTMLElement>(".v2-auth-brand-row");
      const sheetChildren = root.querySelectorAll<HTMLElement>(
        ".v2-auth-sheet-inner > *",
      );
      const promiseStrip = root.querySelector<HTMLElement>(
        ".v2-auth-promise-strip",
      );

      if (brandRow) {
        gsap.fromTo(
          brandRow,
          { opacity: 0, y: reduced ? 0 : -10 },
          {
            opacity: 1,
            y: 0,
            duration: reduced ? 0.16 : 0.45,
            ease: "power3.out",
            clearProps: "transform,opacity",
          },
        );
      }

      if (sheetChildren.length > 0) {
        gsap.fromTo(
          sheetChildren,
          { opacity: 0, y: reduced ? 0 : 16, scale: reduced ? 1 : 0.985 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: reduced ? 0.18 : 0.48,
            stagger: reduced ? 0.02 : 0.06,
            ease: "power3.out",
            clearProps: "transform,opacity",
          },
        );
      }

      if (promiseStrip) {
        gsap.fromTo(
          promiseStrip,
          { opacity: 0, y: reduced ? 0 : 8 },
          {
            opacity: 1,
            y: 0,
            duration: reduced ? 0.16 : 0.45,
            delay: reduced ? 0 : 0.18,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
        );
      }
    }, shellRef);
    return () => ctx.revert();
  }, []);

  // Zero-flash overlapping cross-fade + gentle Ken Burns drift + smooth copy reveal
  useLayoutEffect(() => {
    const layers = slideLayerRefs.current;
    const reduced = prefersReducedMotion();
    const isInitial = !hasMountedSlideRef.current;
    hasMountedSlideRef.current = true;

    layers.forEach((layer, idx) => {
      if (!layer) return;
      const isActive = idx === slideIndex;
      const imgOrSvg = layer.querySelector<HTMLElement>(
        ".v2-auth-backdrop-img, .v2-auth-backdrop-svg",
      );

      if (isInitial) {
        gsap.set(layer, {
          opacity: isActive ? 1 : 0,
          zIndex: isActive ? 2 : 1,
        });
        if (imgOrSvg && isActive && !reduced) {
          gsap.fromTo(
            imgOrSvg,
            { scale: 1.045 },
            {
              scale: 1,
              duration: SLIDE_AUTO_ADVANCE_MS / 1000 + 0.6,
              ease: "power1.out",
              overwrite: "auto",
            },
          );
        }
        return;
      }

      gsap.set(layer, { zIndex: isActive ? 2 : 1 });
      gsap.to(layer, {
        opacity: isActive ? 1 : 0,
        duration: reduced ? 0.16 : 0.85,
        ease: "power2.inOut",
        overwrite: "auto",
      });

      if (imgOrSvg && isActive && !reduced) {
        gsap.fromTo(
          imgOrSvg,
          { scale: 1.045 },
          {
            scale: 1,
            duration: SLIDE_AUTO_ADVANCE_MS / 1000 + 0.6,
            ease: "power1.out",
            overwrite: "auto",
          },
        );
      }
    });

    const copyEl = slideCopyRef.current;
    if (!copyEl) return;
    const copyNodes = copyEl.querySelectorAll<HTMLElement>(
      ".v2-auth-headline, .v2-auth-subline",
    );
    if (copyNodes.length === 0) return;

    const copyTween = gsap.fromTo(
      copyNodes,
      { opacity: 0, y: reduced ? 0 : 10 },
      {
        opacity: 1,
        y: 0,
        duration: reduced ? 0.16 : 0.55,
        stagger: reduced ? 0 : 0.06,
        ease: "power2.out",
        clearProps: "transform,opacity",
        overwrite: "auto",
      },
    );

    return () => {
      copyTween.kill();
    };
  }, [slideIndex]);

  // Active dash bar progress fill synced to 3s auto-advance timer
  useLayoutEffect(() => {
    const fillEl = activeDashFillRef.current;
    if (!fillEl) return;
    if (isSlideAutoPaused) {
      gsap.killTweensOf(fillEl);
      gsap.set(fillEl, { scaleX: 1, transformOrigin: "left center" });
      return;
    }
    const tween = gsap.fromTo(
      fillEl,
      { scaleX: 0, transformOrigin: "left center" },
      {
        scaleX: 1,
        duration: SLIDE_AUTO_ADVANCE_MS / 1000,
        ease: "none",
        overwrite: "auto",
      },
    );
    return () => {
      tween.kill();
    };
  }, [slideIndex, isSlideAutoPaused]);

  // Spring scale + stagger form panel transition when switching between signin / signup / recover
  useLayoutEffect(() => {
    if (!hasMountedViewRef.current) {
      hasMountedViewRef.current = true;
      return;
    }
    const panelEl = formPanelRef.current;
    if (!panelEl) return;
    const reduced = prefersReducedMotion();
    const ctx = gsap.context(() => {
      gsap.fromTo(
        panelEl,
        {
          opacity: reduced ? 0 : 0.15,
          scale: reduced ? 1 : 0.92,
          y: reduced ? 0 : 14,
          transformOrigin: "50% 10%",
        },
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: reduced ? 0.18 : 0.52,
          ease: reduced ? "power2.out" : "back.out(1.75)",
          clearProps: "transform,opacity",
          overwrite: "auto",
        },
      );

      if (!reduced) {
        const blocks = panelEl.querySelectorAll<HTMLElement>(
          ".v2-auth-card-head, .v2-auth-field, .v2-auth-privacy-note, .v2-auth-submit-btn, .v2-auth-secondary-row, .v2-auth-demo-box",
        );
        if (blocks.length > 0) {
          gsap.fromTo(
            blocks,
            { opacity: 0, y: 12, scale: 0.96 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.46,
              stagger: 0.045,
              ease: "back.out(1.4)",
              clearProps: "transform,opacity",
              overwrite: "auto",
            },
          );
        }
      }
    }, formPanelRef);
    return () => ctx.revert();
  }, [view]);

  const activeSlide = PREVIEW_SLIDES[slideIndex] ?? PREVIEW_SLIDES[0]!;
  const isPasswordLongEnough = password.length >= 8;
  const showSignupPasswordError =
    view === "signup" && passwordTouched && !isPasswordLongEnough;

  const switchTab = (nextTab: AuthTab, focusTarget?: "email" | "password") => {
    submitSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setView(nextTab);
    setPassword("");
    setPasswordTouched(false);
    setShowPassword(false);
    setSubmitError(null);
    setEmailExistsPrompt(false);
    setRecoverResult(null);
    setSlowHint(false);
    setBusy(false);

    queueMicrotask(() => {
      if (
        focusTarget === "password" ||
        (focusTarget === undefined && email.trim())
      ) {
        passwordInputRef.current?.focus();
      } else {
        emailInputRef.current?.focus();
      }
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setSubmitError("請輸入電子郵件。");
      emailInputRef.current?.focus();
      animateErrorShake(emailInputRef.current);
      return;
    }

    if (view === "signup" && password.length < 8) {
      setPasswordTouched(true);
      setSubmitError(null);
      passwordInputRef.current?.focus();
      animateErrorShake(passwordInputRef.current);
      return;
    }

    if (view === "signin" && !password) {
      setSubmitError("請輸入密碼。");
      passwordInputRef.current?.focus();
      animateErrorShake(passwordInputRef.current);
      return;
    }

    const reqSeq = ++submitSeqRef.current;
    const startLogoutSeq = getLogoutSyncSeq();
    const submittedView = view;
    setBusy(true);
    setSlowHint(false);
    setSubmitError(null);
    setEmailExistsPrompt(false);
    clearSignedOutNotice();

    const controller = new AbortController();
    abortRef.current = controller;
    const slowTimer = window.setTimeout(() => {
      if (
        submitSeqRef.current === reqSeq &&
        getLogoutSyncSeq() === startLogoutSeq
      ) {
        setSlowHint(true);
      }
    }, AUTH_SLOW_HINT_MS);
    const timeoutTimer = window.setTimeout(
      () => controller.abort(),
      AUTH_TIMEOUT_MS,
    );

    try {
      const client = injectedAuthClient ?? createAuthClient();
      const result =
        submittedView === "signin"
          ? await client.signInWithPassword(
              trimmedEmail,
              password,
              controller.signal,
            )
          : await client.signUpWithPassword(
              trimmedEmail,
              password,
              controller.signal,
            );
      if (
        submitSeqRef.current !== reqSeq ||
        getLogoutSyncSeq() !== startLogoutSeq
      ) {
        return;
      }
      setAuthSession(result);
      setPassword("");
      void navigate({ to: redirectTarget, replace: true });
    } catch (err) {
      if (
        submitSeqRef.current !== reqSeq ||
        getLogoutSyncSeq() !== startLogoutSeq
      ) {
        return;
      }
      if (err instanceof AuthClientError) {
        if (err.code === "email_exists" && submittedView === "signup") {
          setEmailExistsPrompt(true);
          setSubmitError(null);
        } else {
          setSubmitError(err.message);
        }
        if (err.code === "invalid_credentials") {
          setPassword("");
          passwordInputRef.current?.focus();
          animateErrorShake(passwordInputRef.current);
        } else {
          animateErrorShake(formPanelRef.current);
        }
      } else {
        setSubmitError(
          err instanceof Error && err.message
            ? err.message
            : "驗證請求失敗，請稍後再試。",
        );
      }
    } finally {
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      if (submitSeqRef.current === reqSeq) {
        abortRef.current = null;
        setBusy(false);
        setSlowHint(false);
      }
    }
  };

  const handleRecoverSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || recoverCooldown > 0) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setSubmitError("請輸入要重設密碼的電子郵件。");
      emailInputRef.current?.focus();
      animateErrorShake(emailInputRef.current);
      return;
    }

    const reqSeq = ++submitSeqRef.current;
    setBusy(true);
    setSlowHint(false);
    setSubmitError(null);
    setRecoverResult(null);

    const controller = new AbortController();
    abortRef.current = controller;
    const slowTimer = window.setTimeout(() => {
      if (submitSeqRef.current === reqSeq) {
        setSlowHint(true);
      }
    }, AUTH_SLOW_HINT_MS);
    const timeoutTimer = window.setTimeout(
      () => controller.abort(),
      AUTH_TIMEOUT_MS,
    );

    try {
      const client = injectedAuthClient ?? createAuthClient();
      const res = await client.requestPasswordReset(
        trimmedEmail,
        controller.signal,
      );
      if (submitSeqRef.current !== reqSeq) return;
      setRecoverResult(res);
      setRecoverCooldown(RECOVER_COOLDOWN_SEC);
    } catch (err) {
      if (submitSeqRef.current !== reqSeq) return;
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : "重設密碼請求失敗，請稍後再試。",
      );
    } finally {
      window.clearTimeout(slowTimer);
      window.clearTimeout(timeoutTimer);
      if (submitSeqRef.current === reqSeq) {
        abortRef.current = null;
        setBusy(false);
        setSlowHint(false);
      }
    }
  };

  const handleLaunchDemoTour = () => {
    clearSignedOutNotice();
    startOnboardingTour();
    void navigate({ to: "/" });
  };

  return (
    <div ref={shellRef} className="v2-auth-shell">
      <div className="v2-auth-grid">
        <aside
          className="v2-auth-preview-col v2-auth-slide-stage"
          aria-label="三步驟功能預覽"
        >
          <div className="v2-auth-backdrop" aria-hidden="true">
            {PREVIEW_SLIDES.map((slide, idx) => (
              <div
                key={slide.step}
                ref={(el) => {
                  slideLayerRefs.current[idx] = el;
                }}
                className="v2-auth-backdrop-layer"
              >
                {!failedImages[slide.imageSrc] ? (
                  <img
                    src={slide.imageSrc}
                    alt=""
                    className="v2-auth-backdrop-img"
                    width={1536}
                    height={1024}
                    onError={() =>
                      setFailedImages((prev) => ({
                        ...prev,
                        [slide.imageSrc]: true,
                      }))
                    }
                  />
                ) : (
                  <SlideDeskArtwork step={slide.step} />
                )}
              </div>
            ))}
            <div className="v2-auth-backdrop-scrim" />
          </div>

          <div className="v2-auth-preview-overlay">
            <div className="v2-auth-preview-top">
              <div className="v2-auth-brand-row">
                <span className="v2-brand-badge">
                  <BrandMarkIcon size={20} />
                </span>
                <span className="v2-auth-brand-title">BaoDanMap 保單地圖</span>
              </div>
            </div>

            <div className="v2-auth-preview-bottom">
              <div ref={slideCopyRef} className="v2-auth-hero-copy">
                <h1 className="v2-auth-headline">{activeSlide.title}</h1>
                <p className="v2-auth-subline">{activeSlide.description}</p>
              </div>

              <div
                className="v2-auth-slide-controls"
                onMouseEnter={() => setControlHovered(true)}
                onMouseLeave={() => setControlHovered(false)}
                onFocus={() => setControlHovered(true)}
                onBlur={() => setControlHovered(false)}
              >
                <div
                  className="v2-auth-dash-group"
                  role="group"
                  aria-label="切換預覽步驟"
                >
                  {PREVIEW_SLIDES.map((slide, idx) => (
                    <button
                      key={slide.step}
                      type="button"
                      className={`v2-auth-dash-btn ${idx === slideIndex ? "is-active" : ""}`}
                      aria-label={slide.shortLabel}
                      aria-pressed={idx === slideIndex}
                      title={slide.shortLabel}
                      onClick={() => setSlideIndex(idx)}
                    >
                      <span className="v2-auth-dash-bar" aria-hidden="true">
                        {idx === slideIndex && (
                          <span
                            ref={activeDashFillRef}
                            className="v2-auth-dash-fill"
                          />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="v2-auth-pause-btn"
                  aria-pressed={userPaused}
                  aria-label={userPaused ? "繼續自動輪播" : "暫停自動輪播"}
                  title={userPaused ? "繼續自動輪播" : "暫停自動輪播"}
                  onClick={(e) => {
                    animatePressPop(e.currentTarget);
                    setUserPaused((prev) => !prev);
                  }}
                >
                  {userPaused ? (
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 12 12"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M3.4 2.1L10.1 6L3.4 9.9V2.1Z" />
                    </svg>
                  ) : (
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 12 12"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <rect x="2.5" y="2.2" width="2.4" height="7.6" rx="0.6" />
                      <rect x="7.1" y="2.2" width="2.4" height="7.6" rx="0.6" />
                    </svg>
                  )}
                </button>
              </div>

              <div className="v2-auth-promise-strip">
                <ShieldCheckIcon size={17} className="v2-auth-promise-icon" />
                <span>
                  個人私有空間隔離 · 條文僅供原文對照 · 不做理賠結論或保單推銷
                </span>
              </div>
            </div>
          </div>
        </aside>

        <main className="v2-auth-form-col">
          <div className="v2-auth-sheet-inner">
            <div className="v2-auth-mobile-brand">
              <span className="v2-brand-badge">
                <BrandMarkIcon size={19} />
              </span>
              <span className="v2-auth-brand-title">BaoDanMap 保單地圖</span>
            </div>

            {signedOutNotice && (
              <div role="status" className="v2-auth-status-banner">
                <span>{signedOutNotice}</span>
                <button
                  type="button"
                  className="v2-text-btn"
                  onClick={clearSignedOutNotice}
                >
                  關閉
                </button>
              </div>
            )}

            {view === "recover" ? (
              <div ref={formPanelRef} className="v2-auth-form-panel">
                <form
                  aria-label="重設密碼表單"
                className="v2-auth-form"
                onSubmit={(e) => void handleRecoverSubmit(e)}
                noValidate
              >
                <div className="v2-auth-card-head">
                  <h2 className="v2-auth-card-title">重設登入密碼</h2>
                  <p className="v2-auth-card-desc">
                    輸入您的註冊電子郵件，我們會向認證服務請求寄發密碼重設連結。
                  </p>
                </div>

                {submitError && (
                  <div
                    ref={errorBannerRef}
                    role="alert"
                    className="v2-auth-error-box"
                  >
                    {submitError}
                  </div>
                )}

                {recoverResult && (
                  <div
                    role="status"
                    className={
                      recoverResult.kind === "smtp_unconfigured"
                        ? "v2-auth-warn-box"
                        : "v2-auth-status-banner"
                    }
                  >
                    {recoverResult.message}
                  </div>
                )}

                <div className="v2-auth-field">
                  <label
                    htmlFor="v2-auth-recover-email"
                    className="v2-auth-label"
                  >
                    電子郵件
                  </label>
                  <input
                    id="v2-auth-recover-email"
                    ref={emailInputRef}
                    type="email"
                    name="email"
                    autoComplete="email"
                    className="v2-auth-input"
                    placeholder="name@example.com"
                    value={email}
                    readOnly={busy}
                    onFocus={(e) => animateFocusBounce(e.currentTarget)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setSubmitError(null);
                    }}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="v2-primary-btn v2-auth-submit-btn"
                  disabled={busy || recoverCooldown > 0}
                >
                  {busy
                    ? "寄送請求中…"
                    : recoverCooldown > 0
                      ? `${recoverCooldown} 秒後可重新寄送`
                      : "寄送重設連結"}
                </button>

                {slowHint && (
                  <p className="v2-auth-slow-hint">
                    連線較慢，正在等待認證服務回應…
                  </p>
                )}

                <button
                  type="button"
                  className="v2-auth-link-btn"
                  onClick={() => switchTab("signin", "email")}
                >
                  返回登入
                </button>
              </form>
              </div>
            ) : (
              <>
                <div
                  className="v2-auth-tabs"
                  role="tablist"
                  aria-label="帳號模式"
                  data-active={view}
                >
                  <span
                    className="v2-auth-tab-indicator"
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "signin"}
                    className={`v2-auth-tab ${view === "signin" ? "is-active" : ""}`}
                    onClick={() => switchTab("signin")}
                  >
                    登入
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "signup"}
                    className={`v2-auth-tab ${view === "signup" ? "is-active" : ""}`}
                    onClick={() => switchTab("signup")}
                  >
                    註冊
                  </button>
                </div>

                <div ref={formPanelRef} className="v2-auth-form-panel">
                <form
                  aria-label={view === "signin" ? "帳號登入表單" : "建立帳號表單"}
                  className="v2-auth-form"
                  onSubmit={(e) => void handleSubmit(e)}
                  noValidate
                >
                  <div className="v2-auth-card-head">
                    <h2 className="v2-auth-card-title">
                      {view === "signin"
                        ? "登入您的個人私有空間"
                        : "建立個人私有空間"}
                    </h2>
                    <p className="v2-auth-card-desc">
                      {view === "signin"
                        ? "登入後即可同步您的保單契約、條款索引與就醫對照備忘。"
                        : "註冊後可先看 1 分鐘操作範例，或直接建立第一張保單。"}
                    </p>
                  </div>

                  {submitError && (
                    <div
                      ref={errorBannerRef}
                      role="alert"
                      className="v2-auth-error-box"
                    >
                      {submitError}
                    </div>
                  )}

                  <div className="v2-auth-field">
                    <label htmlFor="v2-auth-email" className="v2-auth-label">
                      電子郵件
                    </label>
                    <input
                      id="v2-auth-email"
                      ref={emailInputRef}
                      type="email"
                      name="email"
                      autoComplete="email"
                      className={`v2-auth-input ${emailExistsPrompt ? "is-error" : ""}`}
                      placeholder="name@example.com"
                      value={email}
                      readOnly={busy}
                      onFocus={(e) => animateFocusBounce(e.currentTarget)}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setSubmitError(null);
                        setEmailExistsPrompt(false);
                      }}
                      required
                    />
                    {emailExistsPrompt && (
                      <div role="alert" className="v2-auth-inline-notice">
                        <span>此電子郵件已註冊過帳號，是否改為直接登入？</span>
                        <button
                          type="button"
                          className="v2-auth-inline-action"
                          onClick={() => switchTab("signin", "password")}
                        >
                          帶入此信箱前往登入
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="v2-auth-field">
                    <label htmlFor="v2-auth-password" className="v2-auth-label">
                      {view === "signin" ? "密碼" : "設定密碼"}
                    </label>
                    <div className="v2-auth-pwd-wrap">
                      <input
                        id="v2-auth-password"
                        ref={passwordInputRef}
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete={
                          view === "signin"
                            ? "current-password"
                            : "new-password"
                        }
                        className={`v2-auth-input ${showSignupPasswordError ? "is-error" : ""}`}
                        placeholder={
                          view === "signin" ? "請輸入密碼" : "至少 8 個字元"
                        }
                        value={password}
                        readOnly={busy}
                        onFocus={(e) => animateFocusBounce(e.currentTarget)}
                        onBlur={() => {
                          if (view === "signup" && password.length > 0) {
                            setPasswordTouched(true);
                          }
                        }}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setSubmitError(null);
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="v2-auth-pwd-toggle"
                        aria-label={showPassword ? "隱藏密碼" : "顯示密碼"}
                        aria-pressed={showPassword}
                        onClick={(e) => {
                          animatePressPop(e.currentTarget);
                          setShowPassword((prev) => !prev);
                        }}
                      >
                        {showPassword ? (
                          <EyeOffIcon size={17} />
                        ) : (
                          <EyeIcon size={17} />
                        )}
                        <span>{showPassword ? "隱藏" : "顯示"}</span>
                      </button>
                    </div>
                    {view === "signup" && (
                      <div
                        className={`v2-auth-pwd-rule ${
                          showSignupPasswordError
                            ? "is-error"
                            : isPasswordLongEnough
                              ? "is-ok"
                              : ""
                        }`}
                        role={showSignupPasswordError ? "alert" : undefined}
                      >
                        {isPasswordLongEnough && <CheckIcon size={14} />}
                        <span>
                          {showSignupPasswordError
                            ? "密碼至少需 8 個字元。"
                            : isPasswordLongEnough
                              ? "已達 8 個字元最低長度要求。"
                              : "至少 8 個字元，建議混合英文與數字。"}
                        </span>
                      </div>
                    )}
                  </div>

                  {view === "signup" && (
                    <p className="v2-auth-privacy-note">
                      建立帳號後，您的保單與就醫紀錄僅存於個人私有空間，不與他人共用。
                    </p>
                  )}

                  <button
                    type="submit"
                    className="v2-primary-btn v2-auth-submit-btn"
                    disabled={busy}
                  >
                    {busy
                      ? view === "signin"
                        ? "登入中…"
                        : "建立帳號中…"
                      : view === "signin"
                        ? "登入"
                        : "建立帳號並開始"}
                  </button>

                  {slowHint && (
                    <p className="v2-auth-slow-hint">
                      連線較慢，正在等待認證服務回應…
                    </p>
                  )}

                  {view === "signin" && (
                    <div className="v2-auth-secondary-row">
                      <button
                        type="button"
                        className="v2-auth-link-btn"
                        onClick={() => {
                          submitSeqRef.current += 1;
                          abortRef.current?.abort();
                          abortRef.current = null;
                          setBusy(false);
                          setSlowHint(false);
                          setView("recover");
                          setSubmitError(null);
                          setRecoverResult(null);
                        }}
                      >
                        忘記密碼？
                      </button>
                    </div>
                  )}
                </form>

                {view === "signup" && (
                  <div className="v2-auth-demo-box">
                    <div className="v2-auth-demo-copy">
                      <strong className="v2-auth-demo-title">
                        想先看看怎麼用再註冊？
                      </strong>
                      <p className="v2-auth-demo-desc">
                        免建立帳號、不留任何資料，以大樹人壽／球球人壽／高山人壽範例保單完整體驗對照流程。
                      </p>
                    </div>
                    <button
                      type="button"
                      className="v2-auth-demo-btn"
                      onClick={handleLaunchDemoTour}
                    >
                      <CompassIcon size={16} />
                      <span>先看操作範例（1 分鐘導覽）</span>
                    </button>
                  </div>
                )}
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
