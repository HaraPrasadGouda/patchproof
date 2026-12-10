export type AttackType = "long_text" | "double_submit" | "invalid_input";

export type InvalidKind =
  | "negative_number"
  | "zero"
  | "empty"
  | "whitespace_only"
  | "huge_number";

export interface ValidValue {
  selector: string;
  value: string;
}

export interface AttackPlan {
  type: AttackType;
  selector: string;
  submit_selector?: string;
  valid_values?: ValidValue[];
  invalid_kind?: InvalidKind;
  reason: string;
}

export type AttackStatus = "REPRODUCED" | "NOT REPRODUCED" | "COULD NOT RUN";

export interface AttackResult {
  type: AttackType | "happy_path";
  status: AttackStatus;
  reason: string;
  selector: string;
  evidenceLines: string[];
  evidence: Record<string, unknown>;
}

export interface Sample {
  id: string;
  label: string;
  blurb: string;
  html: string;
  /** placeholder in M1; M2 replaces with cached AI plan, M1 uses hand-written */
  handPlan: AttackPlan[];
  cachedPlan?: AttackPlan[];
  cachedModel?: string;
  cachedPatch?: string;
}
