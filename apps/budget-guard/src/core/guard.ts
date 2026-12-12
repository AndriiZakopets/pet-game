// The guard function's decisions (ADR-0013 → Cost guards, items 3–5), pure: what a budget
// notification on `budget-alerts` makes it do. The shell (`../index.ts`) receives the Pub/Sub
// event, calls Firestore and Cloud Billing, and logs.
//
// It runs as plain TypeScript under Node's type stripping (like the realtime supervisor), so it
// imports nothing.

/** The budget whose 100 % actual detaches billing from both projects: G (`infra/bootstrap/budgets.tf`). */
export const KILL_SWITCH_BUDGET = "infra-total";

/** The fields of a budget notification the guard reads (Cloud Billing's schema 1.0). */
export interface BudgetNotification {
  readonly budgetDisplayName: string;
  /** Actual cost of the budget's period so far. */
  readonly costAmount: number;
  readonly budgetAmount: number;
  readonly currencyCode: string;
  readonly costIntervalStart: string;
}

export interface GuardConfig {
  readonly prodProject: string;
  readonly nonprodProject: string;
  /** `SIMULATE_DEACTIVATION`: the kill switch only reports what it would do. */
  readonly simulate: boolean;
}

export type Action =
  /** `ops/brake` in the project: no new rooms, running rooms wind down; only the owner lifts it. */
  | { readonly kind: "brake"; readonly project: string; readonly budget: string }
  /** `ops/cloud-run-cap` in the project: the standard pool takes no new rooms (#51). */
  | { readonly kind: "cloud-run-cap"; readonly project: string; readonly budget: string }
  /** The kill switch: unlink billing from these projects, in this order. */
  | { readonly kind: "detach-billing"; readonly projects: readonly string[]; readonly simulate: boolean };

/**
 * Whether the kill switch only simulates. It is armed only by the exact value `false`: a typo or a
 * missing variable keeps billing attached (Google's `SIMULATE_DEACTIVATION` sample, made fail-safe).
 */
export function simulateDeactivation(value: string | undefined): boolean {
  return value !== "false";
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a non-array object read field by field, each checked
  return value as Readonly<Record<string, unknown>>;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A notification's fields, or why it cannot be one. */
export function parseNotification(raw: unknown): BudgetNotification | { readonly error: string } {
  const n = record(raw);
  if (n === undefined) return { error: "not a JSON object" };
  const name = n["budgetDisplayName"];
  if (typeof name !== "string" || name === "") return { error: "no budgetDisplayName" };
  const costAmount = n["costAmount"];
  const budgetAmount = n["budgetAmount"];
  if (!finite(costAmount) || !finite(budgetAmount) || budgetAmount <= 0) return { error: "no usable amounts" };
  const currency = n["currencyCode"];
  const start = n["costIntervalStart"];
  return {
    budgetDisplayName: name,
    costAmount,
    budgetAmount,
    currencyCode: typeof currency === "string" ? currency : "",
    costIntervalStart: typeof start === "string" ? start : "",
  };
}

/**
 * What a notification makes the guard do. Every budget sends updates several times a day, so each
 * action is idempotent; only actual cost counts (a 100 % forecast arrives with the cost below it).
 */
export function decide(n: BudgetNotification, config: GuardConfig): { action: Action | null; reason: string } {
  const projects = new Map([
    ["prod", config.prodProject],
    ["nonprod", config.nonprodProject],
  ]);
  const name = n.budgetDisplayName;
  const env = name.replace(/-cloud-run$/, "");
  const guarded = name === KILL_SWITCH_BUDGET || projects.has(env);
  if (!guarded) return { action: null, reason: `${name} is not a guarded budget` };
  if (n.costAmount < n.budgetAmount)
    return { action: null, reason: `${name} below its budget (${n.costAmount} of ${n.budgetAmount})` };
  if (name === KILL_SWITCH_BUDGET)
    return {
      action: {
        kind: "detach-billing",
        // The function runs in prod: nonprod goes first, so the guard is still running for prod.
        projects: [config.nonprodProject, config.prodProject],
        simulate: config.simulate,
      },
      reason: `${name} reached G`,
    };
  const project = projects.get(env) ?? "";
  return name === env
    ? { action: { kind: "brake", project, budget: name }, reason: `${name} reached its budget` }
    : { action: { kind: "cloud-run-cap", project, budget: name }, reason: `${name} reached its Cloud Run budget` };
}

/**
 * The kill switch's step for one project: nothing when its billing is already off (a repeated
 * notification), a permission check while simulating, the detach when armed.
 */
export function detachStep(billingEnabled: boolean, simulate: boolean): "skip" | "check-permission" | "detach" {
  if (!billingEnabled) return "skip";
  return simulate ? "check-permission" : "detach";
}

/** The permission that unlinks billing from a project (Project Billing Manager holds it). */
export const DETACH_PERMISSION = "resourcemanager.projects.deleteBillingAssignment";

type FirestoreValue =
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { stringValue: string }
  | { doubleValue: number };

/** The fields of `ops/brake` or `ops/cloud-run-cap` (Firestore REST values): why and since when. */
export function flagFields(n: BudgetNotification, now: Date): Record<string, FirestoreValue> {
  return {
    on: { booleanValue: true },
    since: { timestampValue: now.toISOString() },
    budget: { stringValue: n.budgetDisplayName },
    costAmount: { doubleValue: n.costAmount },
    budgetAmount: { doubleValue: n.budgetAmount },
    currencyCode: { stringValue: n.currencyCode },
    costIntervalStart: { stringValue: n.costIntervalStart },
  };
}

/**
 * A structured `ERROR` line that Error Reporting groups and emails about without a stack trace
 * (the `ReportedErrorEvent` type): every guard action is one.
 */
export function reportedError(message: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    severity: "ERROR",
    "@type": "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent",
    serviceContext: { service: "budget-guard" },
    message,
    component: "budget-guard",
    ...fields,
  };
}

/**
 * What an argument looked like, for the log line of an ignored message: its type, its top-level key
 * names and those of its `data`, sorted. Never a value: a message can carry anything.
 */
export function describeShape(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { receivedType: "array" };
  const object = record(value);
  if (object === undefined) return { receivedType: value === null ? "null" : typeof value };
  const data = record(object["data"]);
  return {
    receivedType: "object",
    receivedKeys: Object.keys(object).toSorted(),
    ...(data === undefined ? {} : { dataKeys: Object.keys(data).toSorted() }),
  };
}

/**
 * The budget notification inside Eventarc's `messagePublished` CloudEvent: `data.message.data`,
 * base64 JSON. The guard gets that CloudEvent only as a registered CloudEvent function
 * (`../main.ts`); the legacy `event` signature would pass the bare Pub/Sub message instead. `undefined` when any part is missing or does not decode; `parseNotification` then
 * says why it is ignored.
 */
export function decodeMessage(cloudEvent: unknown): unknown {
  const encoded = record(record(record(cloudEvent)?.["data"])?.["message"])?.["data"];
  if (typeof encoded !== "string" || encoded === "") return undefined;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return undefined;
  try {
    return JSON.parse(atob(encoded)) as unknown;
  } catch {
    return undefined;
  }
}
