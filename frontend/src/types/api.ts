// Mirrors backend/app/schemas.py. Datetimes are naive local wall-clock strings ("2026-11-28T08:00:00").

export type TimeSlot = "morning" | "afternoon" | "evening" | "bedtime";
export type Severity = "high" | "medium" | "info";
export type DoseStatus = "upcoming" | "due_now" | "snoozed" | "taken" | "missed";
export type Theme = "light" | "dark";
export type VoiceLocale = "en-IN" | "hi-IN";
export type Gender = "female" | "male" | "other" | "prefer_not_to_say";

export interface User {
  id: string;
  name: string;
  preferred_name: string | null;
  age: number | null;
  gender: Gender | null;
  role: string;
  caregiver_name: string | null;
  emergency_phone: string | null;
  doctor_phone: string | null;
  conditions: string[];
  theme: Theme;
  large_text: boolean;
  voice_locale: VoiceLocale;
  created_at: string;
}

export interface UserCreate {
  name: string;
  preferred_name?: string | null;
  age?: number | null;
  gender?: Gender | null;
  caregiver_name?: string | null;
  emergency_phone?: string | null;
  doctor_phone?: string | null;
  conditions?: string[];
  caregiver_pin: string;
}

export interface CaregiverToken {
  token: string;
  expires_at: string;
}

export interface SafetyWarning {
  rule_id: string;
  source: "deterministic_safety_engine";
  severity: Severity;
  title: string;
  detail: string;
  related_medications: string[];
}

export interface Medication {
  id: string;
  user_id: string;
  name: string;
  dosage: string;
  condition_tag: string | null;
  time_slot: TimeSlot;
  scheduled_time: string;
  meal_instruction: string | null;
  pill_color: string | null;
  pill_shape: string | null;
  pills_per_dose: number;
  remaining_pills: number;
  refill_threshold_days: number;
  precautions: string | null;
  is_active: boolean;
  days_left: number;
  needs_refill: boolean;
  in_safety_database: boolean;
}

export interface MedicationInput {
  name: string;
  dosage: string;
  condition_tag?: string | null;
  scheduled_time: string;
  meal_instruction?: string | null;
  pill_color?: string | null;
  pill_shape?: string | null;
  pills_per_dose?: number;
  remaining_pills?: number;
  refill_threshold_days?: number;
}

export interface MedicationWriteResult {
  medication: Medication;
  warnings: SafetyWarning[];
}

export interface TodayDose {
  medication_id: string;
  name: string;
  dosage: string;
  condition_tag: string | null;
  time_slot: TimeSlot;
  scheduled_for: string;
  meal_instruction: string | null;
  pill_color: string | null;
  pill_shape: string | null;
  pills_per_dose: number;
  status: DoseStatus;
  taken_at: string | null;
  snoozed_until: string | null;
  snooze_count: number;
  can_snooze: boolean;
  read_aloud_text: string;
}

export interface TodaySchedule {
  user_id: string;
  date: string;
  generated_at: string;
  doses: TodayDose[];
}

export interface DoseActionResponse {
  ok: boolean;
  message: string;
  dose: TodayDose;
}

export interface AdherenceDay {
  date: string;
  scheduled: number;
  taken: number;
  missed: number;
}

export interface AdherenceSummary {
  user_id: string;
  days: AdherenceDay[];
  taken_percent: number;
}

export interface ProposedMedication {
  name: string;
  dosage: string;
  condition_tag: string | null;
  time_slot: TimeSlot;
  scheduled_time: string;
  meal_instruction: string | null;
  pill_color: string | null;
  pill_shape: string | null;
  reasoning: string;
  source_attribution: string;
  in_safety_database: boolean;
  confidence: number;
  needs_review: boolean;
}

export interface AIPlanResponse {
  plan_id: string;
  disclaimer: string;
  summary: string;
  proposed_medications: ProposedMedication[];
  warnings: SafetyWarning[];
  requires_approval: true;
  ai_available: boolean;
  notice: string | null;
}

export interface ApprovedMedication {
  name: string;
  dosage: string;
  condition_tag?: string | null;
  scheduled_time: string;
  meal_instruction?: string | null;
  pill_color?: string | null;
  pill_shape?: string | null;
  pills_per_dose?: number;
  remaining_pills?: number;
}

export interface ApprovePlanResponse {
  plan_id: string;
  status: "approved";
  medications: Medication[];
  warnings: SafetyWarning[];
}

export interface SymptomGuidance {
  rule_id: string;
  text: string;
  show_call_caregiver: boolean;
  emergency: boolean;
}

export interface SeedResponse {
  user: User;
  caregiver_pin: string;
  medication_count: number;
  message: string;
}

// Subset of backend/app/data/drug_safety.json used for offline voice answers.
export interface SafetyRules {
  version: string;
  drugs: Record<
    string,
    {
      display_name: string;
      aliases?: string[];
      class: string;
      condition_tag?: string;
      meal_instruction?: string;
      rules: { rule_id: string; severity: Severity; title: string; detail: string }[];
    }
  >;
  symptom_guidance: {
    rule_id: string;
    keywords: string[];
    text: string;
    show_call_caregiver?: boolean;
    emergency?: boolean;
  }[];
}
