import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SYNTHETIC_EVENTS_V2,
  SYNTHETIC_POLICIES_V2,
  type ClauseExcerptIndexItem,
  type ClauseSourceType,
  type ClinicalFactV2,
  type ContractStatus,
  type CoverageV2Item,
  type GuidedContextState,
  type MedicalEventV2,
  type PolicyV2Record,
  type PublicClauseCandidate,
  type TerritoryCode,
} from "../data/v2WorkspaceData";
import {
  ApiError,
  COOKIE_SESSION_TOKEN,
  createApiClient,
  type ClauseSectionApiResponse,
  type ClauseVersionApiResponse,
  type ApiClient,
} from "../lib/apiClient";
import { authError, createAuthClient, type AuthClient } from "../lib/authClient";
import {
  buildDomainRequirementsPayload,
  buildEventFromComparisonApi,
  buildPoliciesFromApi,
  mapCareSettingToApi,
  mapCauseToApi,
  mapSourceTypeToApi,
  normalizeMaskedPolicyNumber,
  type NoteVersionMapEntry,
} from "../lib/apiAdapter";

export const V2_STORAGE_KEY = "baodanmap.v2_workspace.v2";
export const AUTH_TOUR_DISMISSED_KEY = "baodanmap.tour_dismissed";
export const AUTH_LOGOUT_SYNC_KEY = "baodanmap.auth_logout_sync";
export const AUTH_SESSION_SYNC_KEY = "baodanmap.auth_session_sync";
const AUTH_BROADCAST_CHANNEL = "baodanmap.auth_channel";

function broadcastAuthChange(type: "logout" | "session_changed", senderId: string) {
  const eventId = `${senderId}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const key = type === "logout" ? AUTH_LOGOUT_SYNC_KEY : AUTH_SESSION_SYNC_KEY;
  try {
    // Storage and channel carry only opaque identifiers, never account data.
    window.localStorage.setItem(key, eventId);
  } catch {
    // BroadcastChannel can still notify peers when browser storage is disabled.
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.postMessage({ type, senderId, eventId });
      channel.close();
    } catch {
      // Storage events remain available in browsers without working channels.
    }
  }
}

function readTourDismissed(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(AUTH_TOUR_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeTourDismissed(dismissed: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (dismissed) {
      window.localStorage.setItem(AUTH_TOUR_DISMISSED_KEY, "1");
    } else {
      window.localStorage.removeItem(AUTH_TOUR_DISMISSED_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

function clearStoredPersonalCache(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.removeItem(V2_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export interface AddPolicyInput {
  readonly insurerName: string;
  readonly policyNumberMasked: string;
  readonly effectiveDate: string;
  readonly contractStatus: ContractStatus;
  readonly role: "main" | "rider";
  readonly displayName: string;
  readonly territories: readonly TerritoryCode[];
  readonly sumInsuredLabel: string;
  readonly benefitFocus: string;
  readonly clauseSourceType: ClauseSourceType | null;
  readonly clauseSourceValue: string;
  readonly selectedPublicCandidate?: PublicClauseCandidate | null;
}

export interface AttachClauseInput {
  readonly sourceType: ClauseSourceType;
  readonly sourceValue: string;
  readonly selectedCandidate?: PublicClauseCandidate | null;
}

export interface NoteConflictState {
  readonly eventId: string;
  readonly coverageId: string;
  readonly currentVersion: number | null;
  readonly message: string;
}

export type SyncStatus = "idle" | "loading" | "synced" | "error";
export type NoteSaveState = "idle" | "saving" | "saved" | "conflict" | "error";

interface AttachedClauseOverride {
  readonly clauseReadiness: "draft" | "ready";
  readonly clauseVisibility: "private_upload" | "public_catalog";
  readonly clauseSourceType: ClauseSourceType;
  readonly clauseVersionLabel: string;
  readonly pdfSourceUrl: string | null;
  readonly officialClauseUrl: string | null;
  readonly scanWarningNote: string | null;
  readonly excerpts: readonly ClauseExcerptIndexItem[];
}

interface PersistedV2State {
  readonly personalPolicies: readonly PolicyV2Record[];
  readonly personalEvents: readonly MedicalEventV2[];
  readonly demoReviewedOverrides: Readonly<Record<string, readonly string[]>>;
  readonly demoMemoOverrides: Readonly<Record<string, string>>;
  readonly demoReadyCoverages: readonly string[];
  readonly demoAttachedClauses: Readonly<Record<string, AttachedClauseOverride>>;
}

const EMPTY_PERSISTED: PersistedV2State = {
  personalPolicies: [],
  personalEvents: [],
  demoReviewedOverrides: {},
  demoMemoOverrides: {},
  demoReadyCoverages: [],
  demoAttachedClauses: {},
};

function readPersistedV2(): PersistedV2State {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return EMPTY_PERSISTED;
    }
    const raw = window.localStorage.getItem(V2_STORAGE_KEY);
    if (!raw) return EMPTY_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedV2State>;
    return {
      personalPolicies: Array.isArray(parsed.personalPolicies)
        ? parsed.personalPolicies
        : [],
      personalEvents: Array.isArray(parsed.personalEvents)
        ? parsed.personalEvents
        : [],
      demoReviewedOverrides: parsed.demoReviewedOverrides ?? {},
      demoMemoOverrides: parsed.demoMemoOverrides ?? {},
      demoReadyCoverages: Array.isArray(parsed.demoReadyCoverages)
        ? parsed.demoReadyCoverages
        : [],
      demoAttachedClauses: parsed.demoAttachedClauses ?? {},
    };
  } catch {
    return EMPTY_PERSISTED;
  }
}

function writePersistedV2(state: PersistedV2State): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return true;
    }
    window.localStorage.setItem(V2_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function buildAttachedClause(
  input: AttachClauseInput,
  fallbackTitle: string,
  territories: readonly TerritoryCode[],
): AttachedClauseOverride {
  const cand = input.selectedCandidate ?? null;
  if (input.sourceType === "agent_lookup" && cand) {
    return {
      clauseReadiness: "draft",
      clauseVisibility: "public_catalog",
      clauseSourceType: "agent_lookup",
      clauseVersionLabel: `${cand.versionLabel}（Agent 配對草稿）`,
      pdfSourceUrl: null,
      officialClauseUrl: cand.officialClauseUrl,
      scanWarningNote: `已由 Agent 配對公開版本（${cand.approvalDocNo}），核對後請點選「確認條款無誤」。`,
      excerpts: cand.excerpts,
    };
  }
  return {
    clauseReadiness: "draft",
    clauseVisibility:
      input.sourceType === "pdf_upload" ? "private_upload" : "public_catalog",
    clauseSourceType: input.sourceType,
    clauseVersionLabel:
      input.sourceType === "pdf_upload"
        ? `個人上傳 PDF（${input.sourceValue || "待核對"}）`
        : "官方條款網址（草稿待核對）",
    pdfSourceUrl:
      input.sourceType === "pdf_upload" ? input.sourceValue || null : null,
    officialClauseUrl:
      input.sourceType === "official_url" ? input.sourceValue || null : null,
    scanWarningNote: "已建立條款索引草稿，核對版本無誤後可點選「確認條款無誤」。",
    excerpts: [
      {
        id: `ex-attach-${Date.now()}`,
        sectionNo: "條款目錄草稿",
        pageNo: 1,
        topic: `${fallbackTitle} 保障範圍摘錄`,
        verbatimText:
          "已附掛條款來源，實際內容請點擊原始 PDF 或官方條款網址查閱完整原文。",
        waitingPeriodNote: "請依原始條款等待期章節核對。",
        exclusionNote: "請依原始條款除外責任章節核對。",
        keywords: [fallbackTitle],
        territories: territories.length > 0 ? territories : ["other"],
      },
    ],
  };
}

function formatSyncError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return "登入驗證已過期或無效，請重新登入後再試。";
    }
    if (err.status === 503) {
      return "後端資料庫目前暫時無法連線，請稍後再試。";
    }
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "與後端伺服器同步失敗，請稍後再試。";
}

async function loadCoverageMap(api: Pick<ApiClient, "getCoverageMap">, signal: AbortSignal) {
  const { policies, coverages } = await api.getCoverageMap(COOKIE_SESSION_TOKEN, signal);
  const policiesById = new Map(policies.map((p) => [p.id, p]));
  return buildPoliciesFromApi({
    policies: policies.map((p) => ({
      id: p.id,
      insurer_name: p.insurer,
      policy_number_masked: `****${p.policy_tail.slice(-4).replace(/^\*+/, "")}`,
      effective_date: p.effective_date,
      status: p.status,
      created_at: "",
    })),
    coverages: coverages.map((coverage) => {
      const policy = policiesById.get(coverage.policy_id);
      if (!policy) throw new Error("保障項目找不到對應保單，請重新整理。");
      return {
        id: coverage.id,
        policy_id: policy.id,
        display_name: coverage.name,
        territory_categories: coverage.categories_json,
        status: policy.status,
        effective_date: policy.effective_date,
        coverage_role: "main",
        clause_readiness: coverage.clause_readiness === "draft"
          ? "draft_pending_check" : coverage.clause_readiness,
        clause_version_id: null,
        terminated_date: null,
        sum_insured_note: null,
        endorsement_note: null,
        created_at: "",
      };
    }),
    clausesById: new Map(),
    sectionsByClauseId: new Map(),
  });
}

export interface AuthSessionInput {
  readonly accessToken: string;
  readonly userId?: string;
  readonly email: string | null;
}

export type OnboardingTourStep = 1 | 2 | 3;

export interface V2WorkspaceContextValue {
  readonly isDemoMode: boolean;
  readonly setDemoMode: (next: boolean) => void;
  readonly isTourActive: boolean;
  readonly tourStep: OnboardingTourStep;
  readonly setTourStep: (step: OnboardingTourStep) => void;
  readonly hasDismissedTour: boolean;
  readonly startOnboardingTour: () => void;
  readonly exitOnboardingTour: (options?: {
    readonly markDismissed?: boolean;
  }) => void;
  readonly authClient: AuthClient;
  readonly isAuthChecking: boolean;
  readonly authToken: string | null;
  readonly authEmail: string | null;
  readonly authUserId: string | null;
  readonly setAuthToken: (token: string | null) => void;
  readonly setAuthSession: (session: AuthSessionInput | null) => void;
  readonly signOut: (options?: {
    readonly revokeFn?: () => Promise<boolean>;
    readonly revokeTimeoutMs?: number;
  }) => Promise<void>;
  readonly signedOutNotice: string | null;
  readonly signOutRevokeFailed: boolean;
  readonly retryRemoteSignOut: (revokeFn?: () => Promise<boolean>) => Promise<boolean>;
  readonly clearSignedOutNotice: () => void;
  readonly getLogoutSyncSeq: () => number;
  readonly subscribeLogout: (listener: () => void) => () => void;
  readonly isAuthenticatedOnline: boolean;
  readonly syncStatus: SyncStatus;
  readonly syncError: string | null;
  readonly clearSyncError: () => void;
  readonly hasFailedEventWrites: boolean;
  readonly hasUnsavedOnlineWork: boolean;
  readonly retryFailedEventWrites: () => Promise<void>;
  readonly noteSaveState: NoteSaveState;
  readonly noteConflict: NoteConflictState | null;
  readonly clearNoteConflict: () => void;
  readonly reloadConflictedNote: (
    eventId: string,
    coverageId: string,
  ) => Promise<void>;
  readonly refreshFromServer: () => Promise<void>;
  readonly homeKeyword: string;
  readonly setHomeKeyword: (value: string) => void;
  readonly activeEventId: string | null;
  readonly setActiveEventId: (id: string | null) => void;
  readonly policies: readonly PolicyV2Record[];
  readonly coverages: readonly CoverageV2Item[];
  readonly events: readonly MedicalEventV2[];
  readonly storageError: string | null;
  readonly clearStorageError: () => void;
  readonly startEventFromKeyword: (keyword: string) => string;
  readonly updateEventGuided: (
    eventId: string,
    patch: Partial<GuidedContextState>,
  ) => void;
  readonly setEventStage: (
    eventId: string,
    stage: "guiding" | "comparing",
  ) => void;
  readonly addClinicalFact: (
    eventId: string,
    fact: Omit<ClinicalFactV2, "id">,
  ) => void;
  readonly toggleReviewedClause: (
    eventId: string,
    clauseId: string,
    coverageId?: string,
  ) => void;
  readonly updateEventMemo: (eventId: string, memo: string) => void;
  readonly addPersonalPolicy: (input: AddPolicyInput) => Promise<boolean>;
  readonly attachClauseToCoverage: (
    coverageId: string,
    input: AttachClauseInput,
  ) => void;
  readonly markCoverageClauseReady: (coverageId: string) => void;
}

const V2WorkspaceContext = createContext<V2WorkspaceContextValue | null>(null);

export function V2WorkspaceProvider({
  children,
  initialDemoMode,
  initialAuthToken,
  initialAuthEmail = null,
  initialTourActive = false,
  apiClient: injectedApiClient,
  authClient: injectedAuthClient,
}: {
  readonly children: ReactNode;
  readonly initialDemoMode?: boolean;
  readonly initialAuthToken?: string | null;
  readonly initialAuthEmail?: string | null;
  readonly initialTourActive?: boolean;
  readonly apiClient?: ApiClient;
  readonly authClient?: AuthClient;
}) {
  const authClient = useMemo(
    () => injectedAuthClient ?? createAuthClient(),
    [injectedAuthClient],
  );
  const [sessionCheck, setSessionCheck] = useState<{ broadcast: boolean } | null>(
    initialAuthToken === undefined && initialDemoMode === undefined && !initialTourActive
      ? { broadcast: true } : null,
  );
  const sessionCheckRef = useRef<AbortController | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const baseApiClient = useMemo(() => injectedApiClient ?? createApiClient(), [injectedApiClient]);
  const [isDemoMode, setDemoModeState] = useState<boolean>(
    initialTourActive || (initialDemoMode ?? false),
  );
  const [isTourActive, setIsTourActive] = useState<boolean>(initialTourActive);
  const [tourStep, setTourStep] = useState<OnboardingTourStep>(1);
  const [hasDismissedTour, setHasDismissedTour] = useState<boolean>(() =>
    readTourDismissed(),
  );
  const [authToken, setAuthTokenState] = useState<string | null>(
    initialAuthToken ?? null,
  );
  const [authEmail, setAuthEmail] = useState<string | null>(initialAuthEmail);
  const isAuthChecking = sessionCheck !== null && !authToken;
  const [coverageMapOnly, setCoverageMapOnly] = useState(false);
  const [signedOutNotice, setSignedOutNotice] = useState<string | null>(null);
  const [signOutRevokeFailed, setSignOutRevokeFailed] = useState(false);
  const [homeKeyword, setHomeKeyword] = useState<string>("");
  const [persisted, setPersisted] = useState<PersistedV2State>(() =>
    readPersistedV2(),
  );
  const [demoEventsLocal, setDemoEventsLocal] =
    useState<readonly MedicalEventV2[]>(SYNTHETIC_EVENTS_V2);
  const [serverPolicies, setServerPolicies] = useState<
    readonly PolicyV2Record[]
  >([]);
  const [serverEvents, setServerEvents] = useState<readonly MedicalEventV2[]>(
    [],
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [hasFailedEventWrites, setHasFailedEventWrites] = useState(false);
  const [hasInFlightEventWrites, setHasInFlightEventWrites] = useState(false);
  const [hasInFlightPolicyWrites, setHasInFlightPolicyWrites] = useState(false);
  const [noteSaveState, setNoteSaveState] = useState<NoteSaveState>("idle");
  const [noteConflict, setNoteConflictState] =
    useState<NoteConflictState | null>(null);
  const [activeEventId, setActiveEventId] = useState<string | null>(
    SYNTHETIC_EVENTS_V2[0]?.id ?? null,
  );
  const [storageError, setStorageError] = useState<string | null>(null);

  const isAuthenticatedOnline = !isDemoMode && Boolean(authToken);

  // Separate accountEpoch (changes ONLY on account/mode switch) from refreshSeq
  // (changes on each GET refresh) so refreshes never cancel same-account queued writes.
  const accountEpochRef = useRef<number>(0);
  const logoutSyncSeqRef = useRef<number>(0);
  const logoutListenersRef = useRef<Set<() => void>>(new Set());
  const seenAuthEventIdsRef = useRef<Set<string>>(new Set());
  const tabIdRef = useRef<string>(
    `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`,
  );
  const refreshSeqRef = useRef<number>(0);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const noteVersionsRef = useRef<Map<string, Map<string, NoteVersionMapEntry>>>(
    new Map(),
  );
  const primaryNoteCoverageRef = useRef<Map<string, string>>(new Map());
  const coverageClauseIdRef = useRef<Map<string, string>>(new Map());
  const noteQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const eventWriteQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const eventQueueKeyRef = useRef<Map<string, string>>(new Map());
  const pendingEventIdRef = useRef<Map<string, Promise<string | null>>>(
    new Map(),
  );
  const pendingServerEventIdRef = useRef<Map<string, string>>(new Map());
  const resolvedEventIdRef = useRef<Map<string, string>>(new Map());
  const inFlightNotesRef = useRef<number>(0);
  const inFlightEventWritesRef = useRef<number>(0);
  const inFlightPolicyWritesRef = useRef<number>(0);
  const eventMutationGenRef = useRef<number>(0);
  const noteConflictsMapRef = useRef<Map<string, NoteConflictState>>(new Map());
  const noteErrorsMapRef = useRef<Map<string, string>>(new Map());
  const reloadingNoteCountsRef = useRef<Map<string, number>>(new Map());
  const eventWriteErrorsMapRef = useRef<Map<string, string>>(new Map());
  const failedEventOpsRef = useRef<
    Map<
      string,
      {
        readonly eventId: string;
        readonly kind: "create" | "date" | "guided" | "stage" | "fact" | "note";
        readonly fact?: ClinicalFactV2;
        readonly coverageId?: string;
      }
    >
  >(new Map());
  const isRetryingFailedWritesRef = useRef<boolean>(false);
  const serverEventsRef = useRef<readonly MedicalEventV2[]>(serverEvents);
  serverEventsRef.current = serverEvents;

  const syncDerivedNoteUiState = useCallback(
    (fallbackIdle = false) => {
      const firstConflict =
        noteConflictsMapRef.current.values().next().value ?? null;
      setNoteConflictState(firstConflict);
      if (inFlightNotesRef.current > 0) {
        setNoteSaveState("saving");
      } else if (noteConflictsMapRef.current.size > 0) {
        setNoteSaveState("conflict");
      } else if (noteErrorsMapRef.current.size > 0) {
        setNoteSaveState("error");
      } else {
        setNoteSaveState(fallbackIdle ? "idle" : "saved");
      }
    },
    [],
  );

  const resetOnlineSessionState = useCallback(() => {
    accountEpochRef.current += 1;
    refreshSeqRef.current += 1;
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    noteVersionsRef.current = new Map();
    primaryNoteCoverageRef.current = new Map();
    coverageClauseIdRef.current = new Map();
    noteQueueRef.current = new Map();
    eventWriteQueueRef.current = new Map();
    eventQueueKeyRef.current = new Map();
    pendingEventIdRef.current = new Map();
    pendingServerEventIdRef.current = new Map();
    resolvedEventIdRef.current = new Map();
    inFlightNotesRef.current = 0;
    inFlightEventWritesRef.current = 0;
    inFlightPolicyWritesRef.current = 0;
    eventMutationGenRef.current = 0;
    noteConflictsMapRef.current = new Map();
    noteErrorsMapRef.current = new Map();
    reloadingNoteCountsRef.current = new Map();
    eventWriteErrorsMapRef.current = new Map();
    failedEventOpsRef.current = new Map();
    isRetryingFailedWritesRef.current = false;
    serverEventsRef.current = [];
    setServerPolicies([]);
    setServerEvents([]);
    setSyncStatus("idle");
    setCoverageMapOnly(false);
    setSyncError(null);
    setHasFailedEventWrites(false);
    setHasInFlightEventWrites(false);
    setHasInFlightPolicyWrites(false);
    setNoteSaveState("idle");
    setNoteConflictState(null);
  }, []);

  const setDemoMode = useCallback(
    (next: boolean) => {
      if (next !== isDemoMode) {
        resetOnlineSessionState();
      }
      setDemoModeState(next);
    },
    [isDemoMode, resetOnlineSessionState],
  );

  const setAuthToken = useCallback(
    (next: string | null) => {
      if (next !== authToken) {
        resetOnlineSessionState();
        setAuthUserId(null);
      }
      setAuthTokenState(next);
      if (next === null) {
        setAuthEmail(null);
      } else {
        setSignOutRevokeFailed(false);
        setSignedOutNotice(null);
      }
    },
    [authToken, resetOnlineSessionState],
  );

  const setAuthSession = useCallback(
    (session: AuthSessionInput | null, broadcast = true) => {
      const nextToken = session?.accessToken ?? null;
      const nextId = session?.userId ?? null;
      sessionCheckRef.current?.abort();
      setSessionCheck(null);
      if (nextToken !== authToken || nextId !== authUserId || session?.email !== authEmail) {
        resetOnlineSessionState();
        setHomeKeyword("");
        setActiveEventId(null);
        if (authUserId !== null && nextId !== authUserId) {
          clearStoredPersonalCache();
          setPersisted(EMPTY_PERSISTED);
        }
      }
      setAuthUserId(nextId);
      setAuthTokenState(nextToken);
      setAuthEmail(session?.email ?? null);
      if (session) {
        setDemoModeState(false);
        setIsTourActive(false);
        setSignedOutNotice(null);
        setSignOutRevokeFailed(false);
        if (broadcast && nextToken === COOKIE_SESSION_TOKEN && nextId) {
          broadcastAuthChange("session_changed", tabIdRef.current);
        }
      }
    },
    [authToken, authEmail, authUserId, resetOnlineSessionState],
  );

  const startOnboardingTour = useCallback(() => {
    resetOnlineSessionState();
    setDemoModeState(true);
    setIsTourActive(true);
    setTourStep(1);
    setHomeKeyword("");
    setActiveEventId(SYNTHETIC_EVENTS_V2[0]?.id ?? null);
  }, [resetOnlineSessionState]);

  const exitOnboardingTour = useCallback(
    (options?: { readonly markDismissed?: boolean }) => {
      resetOnlineSessionState();
      setIsTourActive(false);
      setDemoModeState(false);
      setHomeKeyword("");
      if (options?.markDismissed !== false) {
        writeTourDismissed(true);
        setHasDismissedTour(true);
      }
    },
    [resetOnlineSessionState],
  );

  const performLocalSignOut = useCallback(
    (notice: string) => {
      logoutSyncSeqRef.current += 1;
      sessionCheckRef.current?.abort();
      setSessionCheck(null);
      logoutListenersRef.current.forEach((listener) => {
        try {
          listener();
        } catch {
          // Isolate subscriber errors during sign-out cleanup.
        }
      });
      resetOnlineSessionState();
      clearStoredPersonalCache();
      setPersisted(EMPTY_PERSISTED);
      setAuthTokenState(null);
      setAuthEmail(null);
      setAuthUserId(null);
      setDemoModeState(false);
      setIsTourActive(false);
      setHomeKeyword("");
      setActiveEventId(null);
      setSignOutRevokeFailed(false);
      setSignedOutNotice(notice);
    },
    [resetOnlineSessionState],
  );

  useEffect(() => {
    if (!sessionCheck) return;
    const controller = new AbortController();
    sessionCheckRef.current = controller;
    const epoch = accountEpochRef.current;
    async function checkSession(broadcast: boolean) {
      try {
        const session = await authClient.getSession(controller.signal);
        if (controller.signal.aborted || epoch !== accountEpochRef.current) return;
        if (session) {
          // A sibling opening the same account must not discard local drafts or echo a login.
          if (session.userId !== authUserId || session.email !== authEmail) {
            setAuthSession({ accessToken: COOKIE_SESSION_TOKEN, ...session }, broadcast);
          }
        } else if (authToken) {
          performLocalSignOut("登入狀態已變更，請重新登入。");
        }
      } catch (error) {
        if (!controller.signal.aborted && epoch === accountEpochRef.current) {
          if (authToken) performLocalSignOut(authError(error).message);
          else setSignedOutNotice(authError(error).message);
        }
      } finally {
        if (!controller.signal.aborted) setSessionCheck(null);
      }
    }
    void checkSession(sessionCheck.broadcast);
    return () => controller.abort();
  }, [authClient, sessionCheck, authUserId, authEmail, authToken, setAuthSession, performLocalSignOut]);

  const apiClient = useMemo(() => {
    if (!authUserId || isDemoMode) return baseApiClient;
    const epoch = accountEpochRef.current;
    return baseApiClient.forUser(authUserId, () => {
      // A missed cross-tab signal must not leave a stale workspace active.
      if (epoch !== accountEpochRef.current) return;
      performLocalSignOut("登入帳號已變更，請重新登入。");
      setSessionCheck({ broadcast: false });
    });
  }, [baseApiClient, authUserId, authEmail, isDemoMode, performLocalSignOut]);

  const getLogoutSyncSeq = useCallback(() => logoutSyncSeqRef.current, []);

  const subscribeLogout = useCallback((listener: () => void) => {
    logoutListenersRef.current.add(listener);
    return () => {
      logoutListenersRef.current.delete(listener);
    };
  }, []);

  const revokeRemote = useCallback(async (
    revoke: () => Promise<boolean> = () => authClient.signOut(),
    timeoutMs = 5_000,
  ): Promise<boolean> => {
    const epoch = accountEpochRef.current;
    let timeoutId: number | undefined;
    let revoked = false;
    try {
      revoked = await Promise.race([
        revoke(),
        new Promise<boolean>((resolve) => {
          timeoutId = window.setTimeout(() => resolve(false), timeoutMs);
        }),
      ]);
    } catch {
      revoked = false;
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    }
    if (accountEpochRef.current === epoch) {
      setSignOutRevokeFailed(!revoked);
      setSignedOutNotice(revoked
        ? "您已安全登出。"
        : "伺服器登出失敗，此瀏覽器的登入憑證可能仍有效。在成功登出前，重新整理或重新開啟網頁可能會恢復登入。請重試登出。");
    }
    return revoked;
  }, [authClient]);

  const retryRemoteSignOut = useCallback((revokeFn?: () => Promise<boolean>) => {
    performLocalSignOut("正在重試遠端登出…");
    broadcastAuthChange("logout", tabIdRef.current);
    return revokeRemote(revokeFn);
  }, [performLocalSignOut, revokeRemote]);

  const signOut = useCallback<V2WorkspaceContextValue["signOut"]>(
    async (options) => {
      // The shared cookie may still exist even when this tab has no local session.
      performLocalSignOut("已清除此裝置的登入狀態，正在同步撤銷遠端工作階段…");
      broadcastAuthChange("logout", tabIdRef.current);
      await revokeRemote(options?.revokeFn, options?.revokeTimeoutMs);
    },
    [performLocalSignOut, revokeRemote],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleChange = (type: "session_changed" | "logout", eventId: string) => {
      const seen = seenAuthEventIdsRef.current;
      if (!eventId || seen.has(eventId) || eventId.startsWith(`${tabIdRef.current}:`)) return;
      if (seen.size > 50) seen.clear();
      seen.add(eventId);
      if (type === "logout") {
        performLocalSignOut("您已於另一個分頁登出，本頁已清除登入狀態。");
      } else if (authToken || (!isDemoMode && !isTourActive)) {
        sessionCheckRef.current?.abort();
        setSessionCheck({ broadcast: false });
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (!event.newValue) return;
      if (event.key === AUTH_LOGOUT_SYNC_KEY) handleChange("logout", event.newValue);
      if (event.key === AUTH_SESSION_SYNC_KEY) handleChange("session_changed", event.newValue);
    };
    window.addEventListener("storage", onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (
          msg: MessageEvent<{
            readonly type?: string;
            readonly senderId?: string;
            readonly eventId?: string;
          }>,
        ) => {
          const { type, senderId, eventId } = msg.data ?? {};
          if ((type === "logout" || type === "session_changed") &&
              senderId !== tabIdRef.current && typeof eventId === "string") {
            handleChange(type, eventId);
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [authToken, isDemoMode, isTourActive, performLocalSignOut]);

  const commitPersisted = useCallback((next: PersistedV2State): boolean => {
    if (!writePersistedV2(next)) {
      setStorageError("本機儲存空間寫入失敗，請檢查瀏覽器空間或權限設定。");
      return false;
    }
    setPersisted(next);
    setStorageError(null);
    return true;
  }, []);

  const refreshFromServer = useCallback(
    async (
      expectedAccountEpoch?: number,
      options?: { readonly forceOverwrite?: boolean },
    ): Promise<boolean> => {
      if (!authToken || isDemoMode) {
        return false;
      }
      const accountEpoch = accountEpochRef.current;
      if (
        expectedAccountEpoch !== undefined &&
        expectedAccountEpoch !== accountEpoch
      ) {
        return false;
      }
      const forceOverwrite = options?.forceOverwrite ?? false;

      refreshAbortRef.current?.abort();
      const controller = new AbortController();
      refreshAbortRef.current = controller;
      const seq = ++refreshSeqRef.current;
      const mutationGenAtStart = eventMutationGenRef.current;

      setSyncStatus("loading");
      if (
        forceOverwrite ||
        (eventWriteErrorsMapRef.current.size === 0 &&
          noteErrorsMapRef.current.size === 0 &&
          noteConflictsMapRef.current.size === 0)
      ) {
        setSyncError(null);
      }

      try {
        // Probe only the policies endpoint for cookie sessions: a 404 on
        // another resource must not hide a broken full API.
        const policiesRequest = apiClient.listPolicies(authToken, controller.signal);
        if (authToken === COOKIE_SESSION_TOKEN) {
          try {
            await policiesRequest;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404) throw error;
            if (controller.signal.aborted) return false;
            setCoverageMapOnly(true);
            const mapped = await loadCoverageMap(apiClient, controller.signal);
            if (controller.signal.aborted || accountEpoch !== accountEpochRef.current ||
                seq !== refreshSeqRef.current) return false;
            setServerPolicies(mapped);
            setSyncStatus("synced");
            return true;
          }
        }
        const [apiPolicies, apiCoverages, apiClauses, apiEvents] =
          await Promise.all([
            policiesRequest,
            apiClient.listCoverages(authToken, controller.signal),
            apiClient.listClauseVersions(authToken, controller.signal),
            apiClient.listMedicalEvents(authToken, controller.signal),
          ]);

        const clausesById = new Map<string, ClauseVersionApiResponse>(
          apiClauses.map((c) => [c.id, c]),
        );
        const boundClauseIds = Array.from(
          new Set(
            apiCoverages
              .map((c) => c.clause_version_id)
              .filter((id): id is string => Boolean(id)),
          ),
        );
        const sectionsEntries = await Promise.all(
          boundClauseIds.map(async (clauseId) => {
            const secs = await apiClient.listClauseSections(
              authToken,
              clauseId,
              controller.signal,
            );
            return [clauseId, secs] as const;
          }),
        );
        const sectionsByClauseId = new Map<
          string,
          readonly ClauseSectionApiResponse[]
        >(sectionsEntries);

        const comparisons = await Promise.all(
          apiEvents.map((ev) =>
            apiClient.getSideBySideComparison(
              authToken,
              ev.id,
              controller.signal,
            ),
          ),
        );

        if (
          accountEpoch !== accountEpochRef.current ||
          seq !== refreshSeqRef.current ||
          controller.signal.aborted
        ) {
          return false;
        }

        const nextCovClauseMap = new Map<string, string>();
        for (const cov of apiCoverages) {
          if (cov.clause_version_id) {
            nextCovClauseMap.set(cov.id, cov.clause_version_id);
          }
        }
        coverageClauseIdRef.current = nextCovClauseMap;

        const nextPolicies = buildPoliciesFromApi({
          policies: apiPolicies,
          coverages: apiCoverages,
          clausesById,
          sectionsByClauseId,
        });
        setCoverageMapOnly(false);
        setServerPolicies(nextPolicies);

        const hasUnsavedWork =
          eventMutationGenRef.current !== mutationGenAtStart ||
          inFlightNotesRef.current > 0 ||
          inFlightEventWritesRef.current > 0 ||
          noteConflictsMapRef.current.size > 0 ||
          noteErrorsMapRef.current.size > 0 ||
          eventWriteErrorsMapRef.current.size > 0 ||
          pendingEventIdRef.current.size > 0;

        if (forceOverwrite || !hasUnsavedWork) {
          const nextNoteMap = new Map<
            string,
            Map<string, NoteVersionMapEntry>
          >();
          const nextPrimaryCovMap = new Map<string, string>();
          const nextEvents: MedicalEventV2[] = [];
          for (const comp of comparisons) {
            const { event, notesByCoverageId, primaryMemoCoverageId } =
              buildEventFromComparisonApi(comp);
            nextEvents.push(event);
            nextNoteMap.set(event.id, new Map(notesByCoverageId));
            if (primaryMemoCoverageId) {
              nextPrimaryCovMap.set(event.id, primaryMemoCoverageId);
            }
          }
          // While an event is still completing creation (POST + initial guided PUT),
          // keep the local draft (which may contain user edits) and exclude its server
          // duplicate until creationPromise finishes.
          const pendingServerIds = new Set(
            pendingServerEventIdRef.current.values(),
          );
          const filteredNextEvents = nextEvents.filter(
            (e) => !pendingServerIds.has(e.id),
          );
          const serverIds = new Set(filteredNextEvents.map((e) => e.id));
          const pendingLocalEvents = serverEventsRef.current.filter(
            (ev) => pendingEventIdRef.current.has(ev.id) && !serverIds.has(ev.id),
          );
          const mergedEvents = [...pendingLocalEvents, ...filteredNextEvents];

          noteVersionsRef.current = nextNoteMap;
          primaryNoteCoverageRef.current = nextPrimaryCovMap;
          serverEventsRef.current = mergedEvents;
          setServerEvents(mergedEvents);
          if (forceOverwrite) {
            noteConflictsMapRef.current = new Map();
            noteErrorsMapRef.current = new Map();
          }
          syncDerivedNoteUiState(true);
        }
        setSyncStatus("synced");
        return true;
      } catch (err) {
        if (
          accountEpoch !== accountEpochRef.current ||
          seq !== refreshSeqRef.current ||
          controller.signal.aborted
        ) {
          return false;
        }
        setSyncStatus("error");
        setSyncError(formatSyncError(err));
        return false;
      }
    },
    [apiClient, authToken, isDemoMode, syncDerivedNoteUiState],
  );

  useEffect(() => {
    if (isAuthenticatedOnline) {
      void refreshFromServer();
      return () => {
        refreshAbortRef.current?.abort();
      };
    }
    if (isDemoMode) {
      const controller = new AbortController();
      void apiClient
        .listDemoClauseVersions(controller.signal)
        .catch(() => undefined);
      return () => controller.abort();
    }
    return undefined;
  }, [isAuthenticatedOnline, isDemoMode, refreshFromServer, apiClient]);

  const getStableEventQueueKey = useCallback((eventId: string): string => {
    return eventQueueKeyRef.current.get(eventId) ?? eventId;
  }, []);

  const reloadConflictedNote = useCallback(
    async (eventId: string, coverageId: string) => {
      if (!authToken || isDemoMode) return;
      const accountEpoch = accountEpochRef.current;
      const queueKey = `${getStableEventQueueKey(eventId)}:${coverageId}`;
      reloadingNoteCountsRef.current.set(
        queueKey,
        (reloadingNoteCountsRef.current.get(queueKey) ?? 0) + 1,
      );
      const prev = noteQueueRef.current.get(queueKey) ?? Promise.resolve();

      const next = prev
        .catch(() => undefined)
        .then(async () => {
          if (accountEpoch !== accountEpochRef.current) return;
          try {
            const comp = await apiClient.getSideBySideComparison(
              authToken,
              eventId,
            );
            if (accountEpoch !== accountEpochRef.current) return;
            const { notesByCoverageId } = buildEventFromComparisonApi(comp);
            const serverEntry = notesByCoverageId.get(coverageId);
            const eventNotes =
              noteVersionsRef.current.get(eventId) ??
              new Map<string, NoteVersionMapEntry>();
            if (serverEntry) {
              eventNotes.set(coverageId, serverEntry);
            } else {
              eventNotes.delete(coverageId);
            }
            noteVersionsRef.current.set(eventId, eventNotes);

            // Clear ONLY this specific (eventId, coverageId) conflict/error;
            // keep all other coverages' conflicts, errors, and guided/fact drafts intact.
            noteConflictsMapRef.current.delete(queueKey);
            noteErrorsMapRef.current.delete(queueKey);
            noteErrorsMapRef.current.delete(`${queueKey}:memo`);
            noteErrorsMapRef.current.delete(`${queueKey}:reviewed`);
            eventMutationGenRef.current += 1;

            // Because edits to a conflicted/reloading note are blocked until ALL
            // overlapping reload requests finish, we can safely reconcile BOTH
            // reviewedClauseIds and personalMemo for this coverage.
            const isPrimaryMemoCov =
              primaryNoteCoverageRef.current.get(eventId) === coverageId;
            const nextEvents = serverEventsRef.current.map((ev) => {
              if (ev.id !== eventId) return ev;
              const filteredReviewed = ev.reviewedClauseIds.filter(
                (id) => id !== coverageId,
              );
              const nextReviewed = serverEntry?.reviewed
                ? [...filteredReviewed, coverageId]
                : filteredReviewed;
              return {
                ...ev,
                reviewedClauseIds: nextReviewed,
                personalMemo: isPrimaryMemoCov
                  ? (serverEntry?.personalMemo ?? "")
                  : ev.personalMemo,
              };
            });
            serverEventsRef.current = nextEvents;
            setServerEvents(nextEvents);
            syncDerivedNoteUiState(true);
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              setSyncError(formatSyncError(err));
            }
          } finally {
            if (accountEpoch === accountEpochRef.current) {
              const remaining =
                (reloadingNoteCountsRef.current.get(queueKey) ?? 1) - 1;
              if (remaining <= 0) {
                reloadingNoteCountsRef.current.delete(queueKey);
              } else {
                reloadingNoteCountsRef.current.set(queueKey, remaining);
              }
            }
          }
        });

      noteQueueRef.current.set(queueKey, next);
      await next;
    },
    [
      apiClient,
      authToken,
      getStableEventQueueKey,
      isDemoMode,
      syncDerivedNoteUiState,
    ],
  );

  const resolveServerEventId = useCallback(
    async (eventId: string): Promise<string | null> => {
      const stableKey = getStableEventQueueKey(eventId);
      const pending =
        pendingEventIdRef.current.get(eventId) ??
        pendingEventIdRef.current.get(stableKey);
      if (pending) {
        return pending;
      }
      const alreadyResolved = resolvedEventIdRef.current.get(eventId);
      if (alreadyResolved) {
        return alreadyResolved;
      }
      // Never send an unresolved local temporary ID to the backend.
      if (eventId.startsWith("ev-")) {
        return null;
      }
      return eventId;
    },
    [getStableEventQueueKey],
  );

  const enqueueEventWrite = useCallback(
    (eventId: string, task: () => Promise<void>) => {
      const accountEpoch = accountEpochRef.current;
      const queueKey = getStableEventQueueKey(eventId);
      const prev = eventWriteQueueRef.current.get(queueKey) ?? Promise.resolve();
      inFlightEventWritesRef.current += 1;
      setHasInFlightEventWrites(true);
      eventMutationGenRef.current += 1;
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          try {
            if (accountEpoch !== accountEpochRef.current) return;
            await task();
          } finally {
            if (accountEpoch === accountEpochRef.current) {
              inFlightEventWritesRef.current = Math.max(
                0,
                inFlightEventWritesRef.current - 1,
              );
              setHasInFlightEventWrites(inFlightEventWritesRef.current > 0);
              eventMutationGenRef.current += 1;
            }
          }
        });
      eventWriteQueueRef.current.set(queueKey, next);
    },
    [getStableEventQueueKey],
  );

  const policies = useMemo<readonly PolicyV2Record[]>(() => {
    if (isAuthenticatedOnline) {
      return serverPolicies;
    }
    if (!isDemoMode) {
      return persisted.personalPolicies;
    }
    const readySet = new Set(persisted.demoReadyCoverages);
    return SYNTHETIC_POLICIES_V2.map((pol) => ({
      ...pol,
      coverages: pol.coverages.map((cov) => {
        const attached = persisted.demoAttachedClauses[cov.id];
        const base = attached ? { ...cov, ...attached } : cov;
        return readySet.has(cov.id)
          ? {
              ...base,
              clauseReadiness: "ready" as const,
              scanWarningNote: null,
            }
          : base;
      }),
    }));
  }, [
    isAuthenticatedOnline,
    serverPolicies,
    isDemoMode,
    persisted.personalPolicies,
    persisted.demoReadyCoverages,
    persisted.demoAttachedClauses,
  ]);

  const coverages = useMemo<readonly CoverageV2Item[]>(
    () => policies.flatMap((p) => p.coverages),
    [policies],
  );

  const events = useMemo<readonly MedicalEventV2[]>(() => {
    if (isAuthenticatedOnline) {
      return serverEvents;
    }
    if (!isDemoMode) {
      return persisted.personalEvents;
    }
    return demoEventsLocal.map((ev) => ({
      ...ev,
      reviewedClauseIds:
        persisted.demoReviewedOverrides[ev.id] ?? ev.reviewedClauseIds,
      personalMemo: persisted.demoMemoOverrides[ev.id] ?? ev.personalMemo,
    }));
  }, [
    isAuthenticatedOnline,
    serverEvents,
    isDemoMode,
    persisted.personalEvents,
    demoEventsLocal,
    persisted.demoReviewedOverrides,
    persisted.demoMemoOverrides,
  ]);

  useEffect(() => {
    if (events.length === 0) {
      setActiveEventId(null);
      return;
    }
    if (!activeEventId || !events.some((e) => e.id === activeEventId)) {
      setActiveEventId(events[0]!.id);
    }
  }, [events, activeEventId]);

  const recordEventWriteFailure = useCallback(
    (
      key: string,
      err: unknown,
      op: {
        readonly eventId: string;
        readonly kind: "create" | "date" | "guided" | "stage" | "fact" | "note";
        readonly fact?: ClinicalFactV2;
        readonly coverageId?: string;
      },
    ) => {
      const msg = formatSyncError(err);
      eventWriteErrorsMapRef.current.set(key, msg);
      failedEventOpsRef.current.set(key, op);
      setHasFailedEventWrites(true);
      setSyncError(msg);
    },
    [],
  );

  const clearEventWriteFailure = useCallback((key: string) => {
    eventWriteErrorsMapRef.current.delete(key);
    failedEventOpsRef.current.delete(key);
    setHasFailedEventWrites(eventWriteErrorsMapRef.current.size > 0);
  }, []);

  const executeCreateEvent = useCallback(
    async (tempId: string, accountEpoch: number): Promise<string | null> => {
      if (!authToken) return null;
      const currentEvent = serverEventsRef.current.find(
        (ev) =>
          ev.id === tempId || ev.id === resolvedEventIdRef.current.get(tempId),
      );
      if (!currentEvent) return null;

      inFlightEventWritesRef.current += 1;
      setHasInFlightEventWrites(true);
      eventMutationGenRef.current += 1;
      let createdServerId: string | null =
        resolvedEventIdRef.current.get(tempId) ?? null;

      try {
        if (!createdServerId) {
          const created = await apiClient.createMedicalEvent(authToken, {
            title: currentEvent.title,
            keyword_query: currentEvent.guided.keyword || currentEvent.title,
            event_date_start: currentEvent.guided.eventDate || null,
            stage:
              currentEvent.stage === "guiding"
                ? "pre_treatment"
                : "post_treatment",
          });
          if (accountEpoch !== accountEpochRef.current) return null;
          createdServerId = created.id;
          pendingServerEventIdRef.current.set(tempId, createdServerId);
          eventQueueKeyRef.current.set(createdServerId, tempId);
          clearEventWriteFailure(`${tempId}:create`);
        }

        const targetServerId = createdServerId;
        const latestEvent =
          serverEventsRef.current.find(
            (ev) => ev.id === tempId || ev.id === targetServerId,
          ) ?? currentEvent;
        try {
          await apiClient.upsertGuidedContext(authToken, targetServerId, {
            cause_type: mapCauseToApi(latestEvent.guided.cause),
            body_systems: latestEvent.guided.bodySystems,
            care_setting: mapCareSettingToApi(latestEvent.guided.careSettings),
            location_type:
              latestEvent.guided.location === "unsure"
                ? "unknown"
                : latestEvent.guided.location,
            nhi_status:
              latestEvent.guided.nhiStatus === "unsure"
                ? "unknown"
                : latestEvent.guided.nhiStatus,
            domain_requirements_json: buildDomainRequirementsPayload(
              latestEvent.guided.layer2Answers,
              latestEvent.guided.careSettings,
            ),
          });
          clearEventWriteFailure(`${tempId}:guided`);
        } catch (guidedErr) {
          if (accountEpoch === accountEpochRef.current) {
            recordEventWriteFailure(`${tempId}:guided`, guidedErr, {
              eventId: targetServerId,
              kind: "guided",
            });
          }
        }

        if (accountEpoch !== accountEpochRef.current) return null;
        resolvedEventIdRef.current.set(tempId, targetServerId);
        const tempPrimaryCov = primaryNoteCoverageRef.current.get(tempId);
        if (tempPrimaryCov) {
          primaryNoteCoverageRef.current.set(targetServerId, tempPrimaryCov);
          primaryNoteCoverageRef.current.delete(tempId);
        }
        pendingEventIdRef.current.delete(tempId);
        pendingServerEventIdRef.current.delete(tempId);
        eventMutationGenRef.current += 1;
        const alreadyHasServerId = serverEventsRef.current.some(
          (ev) => ev.id === targetServerId,
        );
        const updatedEvents = alreadyHasServerId
          ? serverEventsRef.current.filter((ev) => ev.id !== tempId)
          : serverEventsRef.current.map((ev) =>
              ev.id === tempId ? { ...ev, id: targetServerId } : ev,
            );
        serverEventsRef.current = updatedEvents;
        setServerEvents(updatedEvents);
        setActiveEventId((curr) => (curr === tempId ? targetServerId : curr));
        return targetServerId;
      } catch (err) {
        pendingEventIdRef.current.delete(tempId);
        pendingServerEventIdRef.current.delete(tempId);
        if (accountEpoch === accountEpochRef.current && !createdServerId) {
          recordEventWriteFailure(`${tempId}:create`, err, {
            eventId: tempId,
            kind: "create",
          });
        }
        return createdServerId;
      } finally {
        if (accountEpoch === accountEpochRef.current) {
          inFlightEventWritesRef.current = Math.max(
            0,
            inFlightEventWritesRef.current - 1,
          );
          setHasInFlightEventWrites(inFlightEventWritesRef.current > 0);
        }
      }
    },
    [authToken, apiClient, clearEventWriteFailure, recordEventWriteFailure],
  );

  const syncEventNotePatch = useCallback(
    (
      eventId: string,
      coverageId: string,
      patch: { readonly reviewed?: boolean; readonly personalMemo?: string },
      options?: { readonly retryKey?: string },
    ): Promise<void> => {
      if (!authToken) return Promise.resolve();
      const accountEpoch = accountEpochRef.current;
      const queueKey = `${getStableEventQueueKey(eventId)}:${coverageId}`;
      const prev = noteQueueRef.current.get(queueKey) ?? Promise.resolve();

      inFlightNotesRef.current += 1;
      eventMutationGenRef.current += 1;
      setNoteSaveState("saving");

      const next = prev
        .catch(() => undefined)
        .then(async () => {
          try {
            if (accountEpoch !== accountEpochRef.current) return;
            const serverEventId = await resolveServerEventId(eventId);
            if (accountEpoch !== accountEpochRef.current) {
              return;
            }
            if (!serverEventId) {
              const msg = "事件建立未完成，備忘尚未儲存，請稍後重試。";
              if (patch.personalMemo !== undefined) {
                noteErrorsMapRef.current.set(`${queueKey}:memo`, msg);
              }
              if (patch.reviewed !== undefined) {
                noteErrorsMapRef.current.set(`${queueKey}:reviewed`, msg);
              }
              recordEventWriteFailure(
                options?.retryKey ?? `${queueKey}:note`,
                new Error(msg),
                {
                  eventId,
                  kind: "note",
                  coverageId,
                },
              );
              return;
            }

            // Read latest persisted fields AT EXECUTION TIME so interleaved
            // memo edits and reviewed toggles never overwrite each other.
            const eventNotes =
              noteVersionsRef.current.get(serverEventId) ??
              new Map<string, NoteVersionMapEntry>();
            const existing = eventNotes.get(coverageId);
            const nextReviewed = patch.reviewed ?? existing?.reviewed ?? false;
            const nextMemo =
              patch.personalMemo ?? existing?.personalMemo ?? "";

            const saved = existing
              ? await apiClient.updateEventClauseNote(
                  authToken,
                  serverEventId,
                  coverageId,
                  {
                    expected_version: existing.version,
                    reviewed: nextReviewed,
                    personal_memo: nextMemo,
                  },
                )
              : await apiClient.createEventClauseNote(
                  authToken,
                  serverEventId,
                  {
                    coverage_id: coverageId,
                    reviewed: nextReviewed,
                    personal_memo: nextMemo,
                  },
                );
            if (accountEpoch !== accountEpochRef.current) return;
            eventNotes.set(coverageId, {
              coverageId,
              version: saved.version,
              reviewed: saved.reviewed,
              personalMemo: saved.personal_memo,
            });
            noteVersionsRef.current.set(serverEventId, eventNotes);
            noteConflictsMapRef.current.delete(queueKey);
            noteErrorsMapRef.current.delete(queueKey);
            if (patch.personalMemo !== undefined) {
              noteErrorsMapRef.current.delete(`${queueKey}:memo`);
              noteErrorsMapRef.current.delete(
                `${getStableEventQueueKey(serverEventId)}:no-coverage`,
              );
            }
            if (patch.reviewed !== undefined) {
              noteErrorsMapRef.current.delete(`${queueKey}:reviewed`);
            }
            clearEventWriteFailure(`${queueKey}:note`);
            if (options?.retryKey) {
              clearEventWriteFailure(options.retryKey);
            }
            eventMutationGenRef.current += 1;
          } catch (err) {
            if (accountEpoch !== accountEpochRef.current) return;
            const serverEventId =
              resolvedEventIdRef.current.get(eventId) ?? eventId;
            if (err instanceof ApiError && err.status === 409 && err.currentVersion !== null) {
              noteErrorsMapRef.current.delete(queueKey);
              noteErrorsMapRef.current.delete(`${queueKey}:memo`);
              noteErrorsMapRef.current.delete(`${queueKey}:reviewed`);
              clearEventWriteFailure(`${queueKey}:note`);
              if (options?.retryKey) {
                clearEventWriteFailure(options.retryKey);
              }
              noteConflictsMapRef.current.set(queueKey, {
                eventId: serverEventId,
                coverageId,
                currentVersion: err.currentVersion,
                message:
                  "這筆個人備忘已被另一台裝置更新，系統已攔截覆蓋。請先重新載入最新版本。",
              });
              return;
            }
            const errMsg = formatSyncError(err);
            if (patch.personalMemo !== undefined) {
              noteErrorsMapRef.current.set(`${queueKey}:memo`, errMsg);
            }
            if (patch.reviewed !== undefined) {
              noteErrorsMapRef.current.set(`${queueKey}:reviewed`, errMsg);
            }
            if (
              patch.personalMemo === undefined &&
              patch.reviewed === undefined
            ) {
              noteErrorsMapRef.current.set(queueKey, errMsg);
            }
            if (options?.retryKey) {
              recordEventWriteFailure(options.retryKey, err, {
                eventId: serverEventId,
                kind: "note",
                coverageId,
              });
            } else {
              setSyncError(errMsg);
            }
            return;
          } finally {
            if (accountEpoch === accountEpochRef.current) {
              inFlightNotesRef.current = Math.max(
                0,
                inFlightNotesRef.current - 1,
              );
              syncDerivedNoteUiState(false);
            }
          }
        });

      noteQueueRef.current.set(queueKey, next);
      return next;
    },
    [
      apiClient,
      authToken,
      clearEventWriteFailure,
      getStableEventQueueKey,
      recordEventWriteFailure,
      resolveServerEventId,
      syncDerivedNoteUiState,
    ],
  );

  const retryFailedEventWrites = useCallback(async () => {
    if (!authToken || isDemoMode || isRetryingFailedWritesRef.current) return;
    isRetryingFailedWritesRef.current = true;
    const accountEpoch = accountEpochRef.current;
    try {
      const entries = Array.from(failedEventOpsRef.current.entries()).sort(
        ([, a], [, b]) => {
          if (a.kind === "create" && b.kind !== "create") return -1;
          if (a.kind !== "create" && b.kind === "create") return 1;
          return 0;
        },
      );
      const tasks: Promise<void>[] = [];
      for (const [key, op] of entries) {
        const done = new Promise<void>((resolve) => {
          enqueueEventWrite(op.eventId, async () => {
            try {
              if (accountEpoch !== accountEpochRef.current) return;
              if (op.kind === "create") {
                await executeCreateEvent(op.eventId, accountEpoch);
                return;
              }
              const serverEventId = await resolveServerEventId(op.eventId);
              if (!serverEventId || accountEpoch !== accountEpochRef.current) {
                return;
              }
              const latestEvent = serverEventsRef.current.find(
                (ev) => ev.id === serverEventId || ev.id === op.eventId,
              );
              if (!latestEvent) {
                clearEventWriteFailure(key);
                return;
              }
              if (op.kind === "date") {
                try {
                  await apiClient.updateMedicalEvent(authToken, serverEventId, {
                    event_date_start: latestEvent.guided.eventDate || null,
                  });
                  if (accountEpoch === accountEpochRef.current) {
                    clearEventWriteFailure(key);
                  }
                } catch (err) {
                  if (accountEpoch === accountEpochRef.current) {
                    recordEventWriteFailure(key, err, op);
                  }
                }
                return;
              }
              if (op.kind === "guided") {
                try {
                  await apiClient.upsertGuidedContext(authToken, serverEventId, {
                    cause_type: mapCauseToApi(latestEvent.guided.cause),
                    body_systems: latestEvent.guided.bodySystems,
                    care_setting: mapCareSettingToApi(
                      latestEvent.guided.careSettings,
                    ),
                    location_type:
                      latestEvent.guided.location === "unsure"
                        ? "unknown"
                        : latestEvent.guided.location,
                    nhi_status:
                      latestEvent.guided.nhiStatus === "unsure"
                        ? "unknown"
                        : latestEvent.guided.nhiStatus,
                    domain_requirements_json: buildDomainRequirementsPayload(
                      latestEvent.guided.layer2Answers,
                      latestEvent.guided.careSettings,
                    ),
                  });
                  if (accountEpoch === accountEpochRef.current) {
                    clearEventWriteFailure(key);
                  }
                } catch (err) {
                  if (accountEpoch === accountEpochRef.current) {
                    recordEventWriteFailure(key, err, op);
                  }
                }
                return;
              }
              if (op.kind === "stage") {
                try {
                  await apiClient.updateMedicalEvent(authToken, serverEventId, {
                    stage:
                      latestEvent.stage === "guiding"
                        ? "pre_treatment"
                        : "post_treatment",
                  });
                  if (accountEpoch === accountEpochRef.current) {
                    clearEventWriteFailure(key);
                  }
                } catch (err) {
                  if (accountEpoch === accountEpochRef.current) {
                    recordEventWriteFailure(key, err, op);
                  }
                }
                return;
              }
              if (op.kind === "fact" && op.fact) {
                try {
                  const savedFact = await apiClient.createClinicalFact(
                    authToken,
                    serverEventId,
                    {
                      fact_stage: "documented",
                      fact_type: "diagnosis",
                      event_start_date: op.fact.isoDate || null,
                      raw_date_text: op.fact.rawRocDate || null,
                      description: op.fact.summary,
                      source_type: op.fact.sourceRef.includes("OCR")
                        ? "ephemeral_ocr"
                        : "manual",
                    },
                  );
                  if (accountEpoch === accountEpochRef.current) {
                    const updatedEvents = serverEventsRef.current.map((ev) =>
                      ev.id === serverEventId
                        ? {
                            ...ev,
                            clinicalFacts: ev.clinicalFacts.map((f) =>
                              f.id === op.fact!.id
                                ? { ...f, id: savedFact.id }
                                : f,
                            ),
                          }
                        : ev,
                    );
                    serverEventsRef.current = updatedEvents;
                    setServerEvents(updatedEvents);
                    clearEventWriteFailure(key);
                  }
                } catch (err) {
                  if (accountEpoch === accountEpochRef.current) {
                    recordEventWriteFailure(key, err, op);
                  }
                }
                return;
              }
              if (op.kind === "note" && op.coverageId) {
                const covId = op.coverageId;
                const qKey = `${getStableEventQueueKey(serverEventId)}:${covId}`;
                if (noteConflictsMapRef.current.has(qKey)) {
                  clearEventWriteFailure(key);
                  return;
                }
                const isPrimary =
                  primaryNoteCoverageRef.current.get(serverEventId) === covId;
                const nextReviewed =
                  latestEvent.reviewedClauseIds.includes(covId);
                const patch = isPrimary
                  ? {
                      reviewed: nextReviewed,
                      personalMemo: latestEvent.personalMemo,
                    }
                  : { reviewed: nextReviewed };
                await syncEventNotePatch(serverEventId, covId, patch, {
                  retryKey: key,
                });
              }
            } finally {
              resolve();
            }
          });
        });
        tasks.push(done);
      }
      await Promise.all(tasks);
      if (
        accountEpoch === accountEpochRef.current &&
        eventWriteErrorsMapRef.current.size === 0 &&
        noteErrorsMapRef.current.size === 0 &&
        noteConflictsMapRef.current.size === 0
      ) {
        setSyncError(null);
      }
    } finally {
      isRetryingFailedWritesRef.current = false;
    }
  }, [
    authToken,
    isDemoMode,
    enqueueEventWrite,
    executeCreateEvent,
    resolveServerEventId,
    getStableEventQueueKey,
    syncEventNotePatch,
    apiClient,
    clearEventWriteFailure,
    recordEventWriteFailure,
  ]);

  const startEventFromKeyword = useCallback(
    (keyword: string): string => {
      const clean = keyword.trim() || "新就醫事件";
      const tempId = `ev-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const inferredCause =
        clean.includes("跌倒") ||
        clean.includes("骨折") ||
        clean.includes("意外")
          ? "accident"
          : "illness";
      const inferredBody =
        clean.includes("青光眼") || clean.includes("白內障")
          ? (["eye"] as const)
          : clean.includes("牙")
            ? (["dental_oral"] as const)
            : clean.includes("骨折") || clean.includes("跌倒")
              ? (["musculoskeletal"] as const)
              : (["systemic_other"] as const);
      const inferredSettings =
        clean.includes("手術") || clean.includes("2-2-7")
          ? (["outpatient_surgery"] as const)
          : clean.includes("住院")
            ? (["inpatient"] as const)
            : clean.includes("跌倒") || clean.includes("骨折")
              ? (["emergency", "outpatient_general"] as const)
              : (["unsure"] as const);

      const today = new Date().toISOString().slice(0, 10);
      const newEvent: MedicalEventV2 = {
        id: tempId,
        title: clean,
        stage: "guiding",
        updatedAt: today,
        isSynthetic: isDemoMode,
        guided: {
          keyword: clean,
          cause: inferredCause,
          bodySystems: [...inferredBody],
          careSettings: [...inferredSettings],
          eventDate: today,
          location: "domestic",
          nhiStatus: "nhi",
          layer2Answers: {},
        },
        clinicalFacts: [],
        reviewedClauseIds: [],
        personalMemo: "",
      };

      if (isAuthenticatedOnline && authToken) {
        const accountEpoch = accountEpochRef.current;
        const nextEvents = [newEvent, ...serverEventsRef.current];
        serverEventsRef.current = nextEvents;
        setServerEvents(nextEvents);
        setActiveEventId(tempId);

        // Keep initial POST + initial guided-context PUT inside creationPromise so
        // any subsequent edits (whether keyed by tempId or created.id) wait in one queue.
        const creationPromise = executeCreateEvent(tempId, accountEpoch);
        pendingEventIdRef.current.set(tempId, creationPromise);
        return tempId;
      }

      if (isDemoMode) {
        setDemoEventsLocal((prev) => [newEvent, ...prev]);
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: [newEvent, ...persisted.personalEvents],
        });
      }
      setActiveEventId(tempId);
      return tempId;
    },
    [
      isDemoMode,
      isAuthenticatedOnline,
      authToken,
      apiClient,
      persisted,
      commitPersisted,
    ],
  );

  const updateEventGuided = useCallback(
    (eventId: string, patch: Partial<GuidedContextState>) => {
      const apply = (list: readonly MedicalEventV2[]) =>
        list.map((ev) =>
          ev.id === eventId ||
          ev.id === resolvedEventIdRef.current.get(eventId)
            ? {
                ...ev,
                guided: {
                  ...ev.guided,
                  ...patch,
                  layer2Answers: patch.layer2Answers
                    ? { ...ev.guided.layer2Answers, ...patch.layer2Answers }
                    : ev.guided.layer2Answers,
                },
              }
            : ev,
        );

      if (isAuthenticatedOnline && authToken) {
        const accountEpoch = accountEpochRef.current;
        const resolvedId = resolvedEventIdRef.current.get(eventId) ?? eventId;
        const current = serverEventsRef.current.find(
          (e) => e.id === eventId || e.id === resolvedId,
        );
        if (!current) return;
        const nextGuided: GuidedContextState = {
          ...current.guided,
          ...patch,
          layer2Answers: patch.layer2Answers
            ? { ...current.guided.layer2Answers, ...patch.layer2Answers }
            : current.guided.layer2Answers,
        };
        const nextEvents = apply(serverEventsRef.current);
        serverEventsRef.current = nextEvents;
        setServerEvents(nextEvents);
        enqueueEventWrite(eventId, async () => {
          const stableKey = getStableEventQueueKey(eventId);
          const serverEventId = await resolveServerEventId(eventId);
          if (accountEpoch !== accountEpochRef.current) return;
          if (!serverEventId) {
            const pendingErr = new Error(
              "事件尚未建立完成，修改已保留於草稿，請點擊重試失敗寫入。",
            );
            if ("eventDate" in patch) {
              recordEventWriteFailure(`${stableKey}:date`, pendingErr, {
                eventId,
                kind: "date",
              });
            }
            recordEventWriteFailure(`${stableKey}:guided`, pendingErr, {
              eventId,
              kind: "guided",
            });
            return;
          }
          if ("eventDate" in patch) {
            try {
              await apiClient.updateMedicalEvent(authToken, serverEventId, {
                event_date_start: nextGuided.eventDate || null,
              });
              if (accountEpoch !== accountEpochRef.current) return;
              clearEventWriteFailure(`${stableKey}:date`);
            } catch (err) {
              if (accountEpoch === accountEpochRef.current) {
                recordEventWriteFailure(`${stableKey}:date`, err, {
                  eventId: serverEventId,
                  kind: "date",
                });
              }
            }
          }
          try {
            await apiClient.upsertGuidedContext(authToken, serverEventId, {
              cause_type: mapCauseToApi(nextGuided.cause),
              body_systems: nextGuided.bodySystems,
              care_setting: mapCareSettingToApi(nextGuided.careSettings),
              location_type:
                nextGuided.location === "unsure"
                  ? "unknown"
                  : nextGuided.location,
              nhi_status:
                nextGuided.nhiStatus === "unsure"
                  ? "unknown"
                  : nextGuided.nhiStatus,
              domain_requirements_json: buildDomainRequirementsPayload(
                nextGuided.layer2Answers,
                nextGuided.careSettings,
              ),
            });
            if (accountEpoch === accountEpochRef.current) {
              clearEventWriteFailure(`${stableKey}:guided`);
            }
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              recordEventWriteFailure(`${stableKey}:guided`, err, {
                eventId: serverEventId,
                kind: "guided",
              });
            }
          }
        });
        return;
      }

      if (isDemoMode) {
        setDemoEventsLocal(apply);
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: apply(persisted.personalEvents),
        });
      }
    },
    [
      isAuthenticatedOnline,
      authToken,
      enqueueEventWrite,
      resolveServerEventId,
      apiClient,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const setEventStage = useCallback(
    (eventId: string, stage: "guiding" | "comparing") => {
      const apply = (list: readonly MedicalEventV2[]) =>
        list.map((ev) =>
          ev.id === eventId ||
          ev.id === resolvedEventIdRef.current.get(eventId)
            ? { ...ev, stage }
            : ev,
        );

      if (isAuthenticatedOnline && authToken) {
        const accountEpoch = accountEpochRef.current;
        const nextEvents = apply(serverEventsRef.current);
        serverEventsRef.current = nextEvents;
        setServerEvents(nextEvents);
        enqueueEventWrite(eventId, async () => {
          const stableKey = getStableEventQueueKey(eventId);
          const serverEventId = await resolveServerEventId(eventId);
          if (accountEpoch !== accountEpochRef.current) return;
          if (!serverEventId) {
            recordEventWriteFailure(
              `${stableKey}:stage`,
              new Error("事件尚未建立完成，階段變更已保留於草稿，請點擊重試失敗寫入。"),
              { eventId, kind: "stage" },
            );
            return;
          }
          try {
            await apiClient.updateMedicalEvent(authToken, serverEventId, {
              stage: stage === "guiding" ? "pre_treatment" : "post_treatment",
            });
            if (accountEpoch === accountEpochRef.current) {
              clearEventWriteFailure(`${stableKey}:stage`);
            }
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              recordEventWriteFailure(`${stableKey}:stage`, err, {
                eventId: serverEventId,
                kind: "stage",
              });
            }
          }
        });
        return;
      }

      if (isDemoMode) {
        setDemoEventsLocal(apply);
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: apply(persisted.personalEvents),
        });
      }
    },
    [
      isAuthenticatedOnline,
      authToken,
      enqueueEventWrite,
      resolveServerEventId,
      apiClient,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const addClinicalFact = useCallback(
    (eventId: string, fact: Omit<ClinicalFactV2, "id">) => {
      const created: ClinicalFactV2 = {
        ...fact,
        id: `cf-${Date.now()}`,
      };
      const apply = (list: readonly MedicalEventV2[]) =>
        list.map((ev) =>
          ev.id === eventId ||
          ev.id === resolvedEventIdRef.current.get(eventId)
            ? { ...ev, clinicalFacts: [...ev.clinicalFacts, created] }
            : ev,
        );

      if (isAuthenticatedOnline && authToken) {
        const accountEpoch = accountEpochRef.current;
        const nextEvents = apply(serverEventsRef.current);
        serverEventsRef.current = nextEvents;
        setServerEvents(nextEvents);
        enqueueEventWrite(eventId, async () => {
          const stableKey = getStableEventQueueKey(eventId);
          const factKey = `${stableKey}:fact:${created.id}`;
          const serverEventId = await resolveServerEventId(eventId);
          if (accountEpoch !== accountEpochRef.current) return;
          if (!serverEventId) {
            recordEventWriteFailure(
              factKey,
              new Error("事件尚未建立完成，就醫重點已保留於草稿，請點擊重試失敗寫入。"),
              {
                eventId,
                kind: "fact",
                fact: created,
              },
            );
            return;
          }
          try {
            const savedFact = await apiClient.createClinicalFact(
              authToken,
              serverEventId,
              {
                fact_stage: "documented",
                fact_type: "diagnosis",
                event_start_date: fact.isoDate || null,
                raw_date_text: fact.rawRocDate || null,
                description: fact.summary,
                source_type: fact.sourceRef.includes("OCR")
                  ? "ephemeral_ocr"
                  : "manual",
              },
            );
            if (accountEpoch === accountEpochRef.current) {
              const updatedEvents = serverEventsRef.current.map((ev) =>
                ev.id === serverEventId
                  ? {
                      ...ev,
                      clinicalFacts: ev.clinicalFacts.map((f) =>
                        f.id === created.id ? { ...f, id: savedFact.id } : f,
                      ),
                    }
                  : ev,
              );
              serverEventsRef.current = updatedEvents;
              setServerEvents(updatedEvents);
              clearEventWriteFailure(factKey);
            }
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              recordEventWriteFailure(factKey, err, {
                eventId: serverEventId,
                kind: "fact",
                fact: created,
              });
            }
          }
        });
        return;
      }

      if (isDemoMode) {
        setDemoEventsLocal(apply);
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: apply(persisted.personalEvents),
        });
      }
    },
    [
      isAuthenticatedOnline,
      authToken,
      enqueueEventWrite,
      resolveServerEventId,
      apiClient,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const toggleReviewedClause = useCallback(
    (eventId: string, clauseId: string, explicitCoverageId?: string) => {
      const currentEvent = events.find((e) => e.id === eventId);
      if (!currentEvent) return;

      if (isAuthenticatedOnline && authToken) {
        const targetCoverageId =
          explicitCoverageId ??
          coverages.find((c) => c.id === clauseId)?.id ??
          coverages.find((c) => c.excerpts.some((ex) => ex.id === clauseId))
            ?.id;
        if (!targetCoverageId) return;
        const queueKey = `${getStableEventQueueKey(eventId)}:${targetCoverageId}`;
        if (
          noteConflictsMapRef.current.has(queueKey) ||
          (reloadingNoteCountsRef.current.get(queueKey) ?? 0) > 0
        ) {
          setSyncError(
            "這筆保障備忘正在重新載入最新版本或尚有未解決衝突，請等待載入完成後再編輯。",
          );
          return;
        }
        const exists = currentEvent.reviewedClauseIds.includes(targetCoverageId);
        const nextIds = exists
          ? currentEvent.reviewedClauseIds.filter(
              (id) => id !== targetCoverageId,
            )
          : [...currentEvent.reviewedClauseIds, targetCoverageId];
        const nextEvents = serverEventsRef.current.map((ev) =>
          ev.id === eventId ? { ...ev, reviewedClauseIds: nextIds } : ev,
        );
        serverEventsRef.current = nextEvents;
        setServerEvents(nextEvents);
        syncEventNotePatch(eventId, targetCoverageId, { reviewed: !exists });
        return;
      }

      const exists = currentEvent.reviewedClauseIds.includes(clauseId);
      const nextIds = exists
        ? currentEvent.reviewedClauseIds.filter((id) => id !== clauseId)
        : [...currentEvent.reviewedClauseIds, clauseId];

      if (isDemoMode) {
        commitPersisted({
          ...persisted,
          demoReviewedOverrides: {
            ...persisted.demoReviewedOverrides,
            [eventId]: nextIds,
          },
        });
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: persisted.personalEvents.map((ev) =>
            ev.id === eventId ? { ...ev, reviewedClauseIds: nextIds } : ev,
          ),
        });
      }
    },
    [
      events,
      coverages,
      isAuthenticatedOnline,
      authToken,
      getStableEventQueueKey,
      syncEventNotePatch,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const updateEventMemo = useCallback(
    (eventId: string, memo: string) => {
      if (isAuthenticatedOnline && authToken) {
        const serverEventId = resolvedEventIdRef.current.get(eventId) ?? eventId;
        const targetCoverageId =
          primaryNoteCoverageRef.current.get(serverEventId) ??
          coverages[0]?.id;
        if (targetCoverageId) {
          const queueKey = `${getStableEventQueueKey(eventId)}:${targetCoverageId}`;
          if (
            noteConflictsMapRef.current.has(queueKey) ||
            (reloadingNoteCountsRef.current.get(queueKey) ?? 0) > 0
          ) {
            setSyncError(
              "這筆個人備忘正在重新載入最新版本或尚有未解決衝突，請等待載入完成後再編輯。",
            );
            return;
          }
          const nextEvents = serverEventsRef.current.map((ev) =>
            ev.id === eventId ? { ...ev, personalMemo: memo } : ev,
          );
          serverEventsRef.current = nextEvents;
          setServerEvents(nextEvents);
          primaryNoteCoverageRef.current.set(serverEventId, targetCoverageId);
          syncEventNotePatch(eventId, targetCoverageId, { personalMemo: memo });
        } else {
          const nextEvents = serverEventsRef.current.map((ev) =>
            ev.id === eventId ? { ...ev, personalMemo: memo } : ev,
          );
          serverEventsRef.current = nextEvents;
          setServerEvents(nextEvents);
          const msg =
            "目前尚無任何保障項目可綁定個人備忘，請先至「保單與條款庫」新增保單後再儲存。";
          noteErrorsMapRef.current.set(
            `${getStableEventQueueKey(serverEventId)}:no-coverage`,
            msg,
          );
          setSyncError(msg);
          syncDerivedNoteUiState(false);
        }
        return;
      }

      if (isDemoMode) {
        commitPersisted({
          ...persisted,
          demoMemoOverrides: {
            ...persisted.demoMemoOverrides,
            [eventId]: memo,
          },
        });
      } else {
        commitPersisted({
          ...persisted,
          personalEvents: persisted.personalEvents.map((ev) =>
            ev.id === eventId ? { ...ev, personalMemo: memo } : ev,
          ),
        });
      }
    },
    [
      isAuthenticatedOnline,
      authToken,
      coverages,
      syncEventNotePatch,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const addPersonalPolicy = useCallback(
    async (input: AddPolicyInput): Promise<boolean> => {
      // Authenticated Demo mode is strictly isolated: never write to the signed-in
      // user's backend account or silently exit Demo mode.
      if (isDemoMode && authToken) {
        setSyncError(
          "目前為隔離合成範例模式，無法寫入雲端個人帳號。請先切換回個人空間後再新增。",
        );
        return false;
      }

      // Enforce masked-only policy numbers in BOTH online and offline localStorage modes.
      let maskedNo: string | null;
      try {
        maskedNo = normalizeMaskedPolicyNumber(input.policyNumberMasked);
      } catch (err) {
        const message = formatSyncError(err);
        if (authToken) {
          setSyncError(message);
        } else {
          setStorageError(message);
        }
        return false;
      }

      const territories =
        input.territories.length > 0 ? input.territories : (["other"] as const);

      if (isAuthenticatedOnline && authToken) {
        if (input.clauseSourceType === "pdf_upload") {
          setSyncError(
            "線上模式目前支援官方條款網址或公開條款庫查找；PDF 檔案上傳功能即將支援。",
          );
          return false;
        }
        const accountEpoch = accountEpochRef.current;
        let createdPolicyOk = false;
        inFlightPolicyWritesRef.current += 1;
        setHasInFlightPolicyWrites(true);
        try {
          const createdPolicy = await apiClient.createPolicy(authToken, {
            insurer_name: input.insurerName.trim(),
            policy_number_masked: maskedNo,
            effective_date: input.effectiveDate,
            status: input.contractStatus,
          });
          createdPolicyOk = true;
          if (accountEpoch !== accountEpochRef.current) return false;

          let clauseVersionId: string | null = null;
          if (input.clauseSourceType) {
            const sourceUrl =
              input.clauseSourceType === "official_url"
                ? input.clauseSourceValue.trim() || null
                : input.selectedPublicCandidate?.officialClauseUrl ?? null;
            const createdClause = await apiClient.createClauseVersion(
              authToken,
              {
                insurer_name: input.insurerName.trim(),
                product_name: input.displayName.trim(),
                source_type: mapSourceTypeToApi(input.clauseSourceType),
                source_url: sourceUrl,
                source_url_is_official:
                  input.clauseSourceType === "official_url" &&
                  Boolean(sourceUrl),
                readiness_status: "draft_pending_check",
              },
            );
            if (accountEpoch !== accountEpochRef.current) return false;
            clauseVersionId = createdClause.id;
          }

          await apiClient.createCoverage(authToken, {
            policy_id: createdPolicy.id,
            clause_version_id: clauseVersionId,
            coverage_role: input.role,
            territory_categories: territories,
            display_name: input.displayName.trim(),
            effective_date: input.effectiveDate,
            sum_insured_note: input.sumInsuredLabel.trim() || null,
            endorsement_note: input.benefitFocus.trim() || null,
            status: input.contractStatus,
          });
          if (accountEpoch !== accountEpochRef.current) return false;

          const refreshedOk = await refreshFromServer(accountEpoch, {
            forceOverwrite: false,
          });
          if (!refreshedOk && accountEpoch === accountEpochRef.current) {
            setSyncError(
              "保單與保障項目已建立，但列表重新整理失敗（請先重新整理頁面確認保單列表，避免重複建立）。",
            );
          }
          return true;
        } catch (err) {
          if (accountEpoch === accountEpochRef.current) {
            const detail = formatSyncError(err);
            let refreshedOk = false;
            if (createdPolicyOk) {
              refreshedOk = await refreshFromServer(accountEpoch, {
                forceOverwrite: false,
              });
            }
            if (accountEpoch === accountEpochRef.current) {
              setSyncError(
                createdPolicyOk
                  ? refreshedOk
                    ? `保單主檔已建立，但後續條款或保障項目建立失敗（列表已重新整理，請先確認保單列表再操作，避免重複建立）：${detail}`
                    : `保單主檔已建立，但後續條款或保障項目建立失敗，且列表重新整理失敗（請先重新整理頁面確認保單列表再操作，避免重複建立）：${detail}`
                  : detail,
              );
            }
          }
          return false;
        } finally {
          if (accountEpoch === accountEpochRef.current) {
            inFlightPolicyWritesRef.current = Math.max(
              0,
              inFlightPolicyWritesRef.current - 1,
            );
            setHasInFlightPolicyWrites(inFlightPolicyWritesRef.current > 0);
          }
        }
      }

      const policyId = `pol-user-${Date.now()}`;
      const covId = `cov-user-${Date.now()}`;
      const attached = input.clauseSourceType
        ? buildAttachedClause(
            {
              sourceType: input.clauseSourceType,
              sourceValue: input.clauseSourceValue,
              selectedCandidate: input.selectedPublicCandidate ?? null,
            },
            input.displayName.trim(),
            territories,
          )
        : null;

      const newCoverage: CoverageV2Item = {
        id: covId,
        policyId,
        insurerName: input.insurerName.trim(),
        policyNumberMasked: maskedNo ?? "****",
        effectiveDate: input.effectiveDate,
        role: input.role,
        displayName: input.displayName.trim(),
        territories,
        sumInsuredLabel: input.sumInsuredLabel.trim() || "依保單首頁載明",
        paymentStatusLabel: "個人建檔",
        benefitFocus: input.benefitFocus.trim() || "待補齊條款摘錄",
        contractStatus: input.contractStatus,
        clauseReadiness: attached ? attached.clauseReadiness : "missing",
        clauseVisibility: attached ? attached.clauseVisibility : null,
        clauseSourceType: attached ? attached.clauseSourceType : null,
        clauseVersionLabel: attached ? attached.clauseVersionLabel : null,
        pdfSourceUrl: attached ? attached.pdfSourceUrl : null,
        officialClauseUrl: attached ? attached.officialClauseUrl : null,
        endorsementNote: null,
        scanWarningNote: attached ? attached.scanWarningNote : null,
        isSynthetic: false,
        excerpts: attached ? attached.excerpts : [],
      };

      const newPolicy: PolicyV2Record = {
        id: policyId,
        insurerName: input.insurerName.trim(),
        policyNumberMasked: maskedNo ?? "****",
        effectiveDate: input.effectiveDate,
        status: input.contractStatus,
        isSynthetic: false,
        coverages: [newCoverage],
      };

      setDemoModeState(false);
      return commitPersisted({
        ...persisted,
        personalPolicies: [newPolicy, ...persisted.personalPolicies],
      });
    },
    [
      isDemoMode,
      isAuthenticatedOnline,
      authToken,
      apiClient,
      refreshFromServer,
      persisted,
      commitPersisted,
    ],
  );

  const attachClauseToCoverage = useCallback(
    (coverageId: string, input: AttachClauseInput) => {
      const target = coverages.find((c) => c.id === coverageId);
      if (!target) return;

      if (isAuthenticatedOnline && authToken) {
        if (input.sourceType === "pdf_upload") {
          setSyncError(
            "線上模式目前支援官方條款網址或公開條款庫查找；PDF 檔案上傳功能即將支援。",
          );
          return;
        }
        const accountEpoch = accountEpochRef.current;
        inFlightPolicyWritesRef.current += 1;
        setHasInFlightPolicyWrites(true);
        void (async () => {
          try {
            const sourceUrl =
              input.sourceType === "official_url"
                ? input.sourceValue.trim() || null
                : input.selectedCandidate?.officialClauseUrl ?? null;
            const createdClause = await apiClient.createClauseVersion(
              authToken,
              {
                insurer_name: target.insurerName,
                product_name: target.displayName,
                source_type: mapSourceTypeToApi(input.sourceType),
                source_url: sourceUrl,
                source_url_is_official:
                  input.sourceType === "official_url" && Boolean(sourceUrl),
                readiness_status: "draft_pending_check",
              },
            );
            if (accountEpoch !== accountEpochRef.current) return;
            await apiClient.updateCoverage(authToken, coverageId, {
              clause_version_id: createdClause.id,
            });
            if (accountEpoch !== accountEpochRef.current) return;
            const refreshedOk = await refreshFromServer(accountEpoch, {
              forceOverwrite: false,
            });
            if (!refreshedOk && accountEpoch === accountEpochRef.current) {
              setSyncError(
                "條款已附加，但列表重新整理失敗（請重新整理頁面確認最新狀態）。",
              );
            }
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              setSyncError(formatSyncError(err));
            }
          } finally {
            if (accountEpoch === accountEpochRef.current) {
              inFlightPolicyWritesRef.current = Math.max(
                0,
                inFlightPolicyWritesRef.current - 1,
              );
              setHasInFlightPolicyWrites(inFlightPolicyWritesRef.current > 0);
            }
          }
        })();
        return;
      }

      const attached = buildAttachedClause(
        input,
        target.displayName,
        target.territories,
      );

      if (isDemoMode) {
        commitPersisted({
          ...persisted,
          demoAttachedClauses: {
            ...persisted.demoAttachedClauses,
            [coverageId]: attached,
          },
          demoReadyCoverages: persisted.demoReadyCoverages.filter(
            (id) => id !== coverageId,
          ),
        });
      } else {
        commitPersisted({
          ...persisted,
          personalPolicies: persisted.personalPolicies.map((pol) => ({
            ...pol,
            coverages: pol.coverages.map((cov) =>
              cov.id === coverageId ? { ...cov, ...attached } : cov,
            ),
          })),
        });
      }
    },
    [
      coverages,
      isAuthenticatedOnline,
      authToken,
      apiClient,
      refreshFromServer,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const markCoverageClauseReady = useCallback(
    (coverageId: string) => {
      if (isAuthenticatedOnline && authToken) {
        const accountEpoch = accountEpochRef.current;
        const clauseId = coverageClauseIdRef.current.get(coverageId);
        if (!clauseId) return;
        inFlightPolicyWritesRef.current += 1;
        setHasInFlightPolicyWrites(true);
        void (async () => {
          try {
            await apiClient.updateClauseVersion(authToken, clauseId, {
              readiness_status: "ready",
            });
            if (accountEpoch !== accountEpochRef.current) return;
            const refreshedOk = await refreshFromServer(accountEpoch, {
              forceOverwrite: false,
            });
            if (!refreshedOk && accountEpoch === accountEpochRef.current) {
              setSyncError(
                "條款狀態已更新為可檢索，但列表重新整理失敗（請重新整理頁面確認最新狀態）。",
              );
            }
          } catch (err) {
            if (accountEpoch === accountEpochRef.current) {
              setSyncError(formatSyncError(err));
            }
          } finally {
            if (accountEpoch === accountEpochRef.current) {
              inFlightPolicyWritesRef.current = Math.max(
                0,
                inFlightPolicyWritesRef.current - 1,
              );
              setHasInFlightPolicyWrites(inFlightPolicyWritesRef.current > 0);
            }
          }
        })();
        return;
      }

      if (isDemoMode) {
        if (persisted.demoReadyCoverages.includes(coverageId)) return;
        commitPersisted({
          ...persisted,
          demoReadyCoverages: [...persisted.demoReadyCoverages, coverageId],
        });
      } else {
        commitPersisted({
          ...persisted,
          personalPolicies: persisted.personalPolicies.map((pol) => ({
            ...pol,
            coverages: pol.coverages.map((cov) =>
              cov.id === coverageId
                ? {
                    ...cov,
                    clauseReadiness: "ready" as const,
                    scanWarningNote: null,
                  }
                : cov,
            ),
          })),
        });
      }
    },
    [
      isAuthenticatedOnline,
      authToken,
      apiClient,
      refreshFromServer,
      isDemoMode,
      persisted,
      commitPersisted,
    ],
  );

  const readOnly = coverageMapOnly && isAuthenticatedOnline;
  const rejectWrite = useCallback(() => {
    setSyncError("目前只能查看保障地圖，尚未開放新增或修改。這次變更沒有儲存。");
  }, []);

  const value = useMemo<V2WorkspaceContextValue>(
    () => ({
      isDemoMode,
      setDemoMode,
      isTourActive,
      tourStep,
      setTourStep,
      hasDismissedTour,
      startOnboardingTour,
      exitOnboardingTour,
      authClient,
      isAuthChecking,
      authToken,
      authEmail,
      authUserId,
      setAuthToken,
      setAuthSession,
      signOut,
      signedOutNotice,
      signOutRevokeFailed,
      retryRemoteSignOut,
      clearSignedOutNotice: () => setSignedOutNotice(null),
      getLogoutSyncSeq,
      subscribeLogout,
      isAuthenticatedOnline,
      syncStatus,
      syncError,
      clearSyncError: () => setSyncError(null),
      hasFailedEventWrites,
      hasUnsavedOnlineWork:
        hasInFlightEventWrites ||
        hasInFlightPolicyWrites ||
        hasFailedEventWrites ||
        noteConflict !== null ||
        noteSaveState === "error" ||
        noteSaveState === "saving",
      retryFailedEventWrites: readOnly ? async () => rejectWrite() : retryFailedEventWrites,
      noteSaveState,
      noteConflict,
      clearNoteConflict: () => {
        noteConflictsMapRef.current = new Map();
        syncDerivedNoteUiState(true);
      },
      reloadConflictedNote,
      refreshFromServer: async () => {
        await refreshFromServer(undefined, { forceOverwrite: false });
      },
      homeKeyword,
      setHomeKeyword,
      activeEventId,
      setActiveEventId,
      policies,
      coverages,
      events,
      storageError,
      clearStorageError: () => setStorageError(null),
      startEventFromKeyword: readOnly ? () => { rejectWrite(); return ""; } : startEventFromKeyword,
      updateEventGuided: readOnly ? rejectWrite : updateEventGuided,
      setEventStage: readOnly ? rejectWrite : setEventStage,
      addClinicalFact: readOnly ? rejectWrite : addClinicalFact,
      toggleReviewedClause: readOnly ? rejectWrite : toggleReviewedClause,
      updateEventMemo: readOnly ? rejectWrite : updateEventMemo,
      addPersonalPolicy: readOnly ? async () => { rejectWrite(); return false; } : addPersonalPolicy,
      attachClauseToCoverage: readOnly ? rejectWrite : attachClauseToCoverage,
      markCoverageClauseReady: readOnly ? rejectWrite : markCoverageClauseReady,
    }),
    [
      readOnly,
      rejectWrite,
      isDemoMode,
      setDemoMode,
      isTourActive,
      tourStep,
      hasDismissedTour,
      startOnboardingTour,
      exitOnboardingTour,
      authClient,
      isAuthChecking,
      authToken,
      authEmail,
      authUserId,
      setAuthToken,
      setAuthSession,
      signOut,
      signedOutNotice,
      signOutRevokeFailed,
      retryRemoteSignOut,
      getLogoutSyncSeq,
      subscribeLogout,
      isAuthenticatedOnline,
      syncStatus,
      syncError,
      hasFailedEventWrites,
      hasInFlightEventWrites,
      hasInFlightPolicyWrites,
      retryFailedEventWrites,
      noteSaveState,
      noteConflict,
      syncDerivedNoteUiState,
      reloadConflictedNote,
      refreshFromServer,
      homeKeyword,
      activeEventId,
      policies,
      coverages,
      events,
      storageError,
      startEventFromKeyword,
      updateEventGuided,
      setEventStage,
      addClinicalFact,
      toggleReviewedClause,
      updateEventMemo,
      addPersonalPolicy,
      attachClauseToCoverage,
      markCoverageClauseReady,
    ],
  );

  return (
    <V2WorkspaceContext.Provider key={authUserId} value={value}>
      {children}
    </V2WorkspaceContext.Provider>
  );
}

export function useV2Workspace(): V2WorkspaceContextValue {
  const ctx = useContext(V2WorkspaceContext);
  if (!ctx) {
    throw new Error("useV2Workspace must be used inside V2WorkspaceProvider");
  }
  return ctx;
}
