import type {
  AdherenceSummary,
  AIPlanResponse,
  ApprovedMedication,
  ApprovePlanResponse,
  CaregiverToken,
  DoseActionResponse,
  Medication,
  MedicationInput,
  MedicationWriteResult,
  SafetyRules,
  SeedResponse,
  SymptomGuidance,
  TodayDose,
  TodaySchedule,
  User,
  UserCreate,
} from "../types/api";

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:8000";

/** Every error carries a calm sentence that can be shown or read aloud. */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
  get isNetwork() {
    return this.status === 0;
  }
}

const FRIENDLY_NETWORK = "We can't reach the internet right now. Your saved schedule is still shown.";

async function request<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null; timeoutMs?: number } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20000);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, "network", FRIENDLY_NETWORK);
  } finally {
    clearTimeout(timer);
  }

  if (res.ok) return (await res.json()) as T;

  let code = "error";
  let message = "Something went wrong. Please try again.";
  try {
    const data = await res.json();
    const detail = data?.detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      code = detail.code ?? code;
      message = detail.message ?? message;
    } else if (Array.isArray(detail) && detail[0]?.msg) {
      // Pydantic validation error: surface the first readable message.
      code = "invalid";
      message = String(detail[0].msg).replace(/^Value error, /, "");
    }
  } catch {
    /* non-JSON error body */
  }
  throw new ApiError(res.status, code, message);
}

const q = (params: Record<string, string | number | boolean | undefined | null>) =>
  "?" +
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");

export interface DoseActionBody {
  medication_id: string;
  scheduled_for?: string;
  actioned_at?: string;
  synced_from_offline?: boolean;
}

export const api = {
  health: () => request<{ status: string; ai_configured: boolean }>("/health", { timeoutMs: 5000 }),

  // users & caregiver lock
  createUser: (body: UserCreate) => request<User>("/users", { method: "POST", body }),
  getUser: (id: string) => request<User>(`/users/${id}`),
  updatePreferences: (id: string, body: Partial<Pick<User, "preferred_name" | "theme" | "large_text" | "voice_locale">>) =>
    request<User>(`/users/${id}/preferences`, { method: "PATCH", body }),
  updateProfile: (id: string, body: Partial<User> & { new_caregiver_pin?: string }, token: string) =>
    request<User>(`/users/${id}`, { method: "PATCH", body, token }),
  unlock: (id: string, pin: string) => request<CaregiverToken>(`/users/${id}/unlock`, { method: "POST", body: { pin } }),

  // medications
  listMedications: (userId: string, filters: { search?: string; condition_tag?: string; time_slot?: string } = {}) =>
    request<Medication[]>(`/medications${q({ user_id: userId, ...filters })}`),
  refills: (userId: string) => request<Medication[]>(`/medications/refills${q({ user_id: userId })}`),
  createMedication: (userId: string, body: MedicationInput, token: string) =>
    request<MedicationWriteResult>("/medications", { method: "POST", body: { ...body, user_id: userId }, token }),
  updateMedication: (id: string, body: Partial<MedicationInput>, token: string) =>
    request<MedicationWriteResult>(`/medications/${id}`, { method: "PATCH", body, token }),
  deleteMedication: (id: string, token: string) => request<Medication>(`/medications/${id}`, { method: "DELETE", token }),

  // doses
  today: (userId: string) => request<TodaySchedule>(`/doses/today${q({ user_id: userId })}`, { timeoutMs: 8000 }),
  taken: (body: DoseActionBody) => request<DoseActionResponse>("/doses/taken", { method: "POST", body }),
  undo: (body: DoseActionBody) => request<DoseActionResponse>("/doses/undo", { method: "POST", body }),
  snooze: (body: DoseActionBody) => request<DoseActionResponse>("/doses/snooze", { method: "POST", body }),
  missed: (userId: string) => request<TodayDose[]>(`/doses/missed${q({ user_id: userId })}`),
  adherence: (userId: string, days = 7) => request<AdherenceSummary>(`/doses/adherence${q({ user_id: userId, days })}`),

  // safety
  rules: () => request<SafetyRules>("/safety/rules"),
  symptom: (userId: string, text: string) =>
    request<SymptomGuidance[]>("/safety/symptom", { method: "POST", body: { user_id: userId, text } }),

  // ai
  planSchedule: (userId: string, text: string, source: "voice_goal" | "text_goal") =>
    request<AIPlanResponse>("/ai/plan-schedule", { method: "POST", body: { user_id: userId, text, source }, timeoutMs: 30000 }),
  ask: (userId: string, question: string) =>
    request<{ answer: string; source: "ai" | "rules"; ai_available: boolean; show_call_caregiver: boolean; disclaimer: string }>("/ai/ask", {
      method: "POST",
      body: { user_id: userId, question },
      timeoutMs: 20000,
    }),
  parsePrescription: (userId: string, contentType: string, base64: string, filename?: string) =>
    request<AIPlanResponse>("/ai/parse-prescription", {
      method: "POST",
      body: { user_id: userId, content_type: contentType, data_base64: base64, filename },
      timeoutMs: 45000,
    }),
  approvePlan: (planId: string, medications: ApprovedMedication[], token: string) =>
    request<ApprovePlanResponse>(`/ai/approve-plan/${planId}`, {
      method: "POST",
      body: { medications, acknowledged_warnings: true },
      token,
    }),
  rejectPlan: (planId: string, token: string) => request<{ status: string }>(`/ai/reject-plan/${planId}`, { method: "POST", token }),

  // demo
  seed: (replaceUserId?: string) =>
    request<SeedResponse>("/demo/seed", { method: "POST", body: replaceUserId ? { replace_user_id: replaceUserId } : {} }),
  simulateMissed: (userId: string) => request<TodayDose>("/demo/simulate-missed-dose", { method: "POST", body: { user_id: userId } }),
};
