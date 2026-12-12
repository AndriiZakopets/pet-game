// The guard function (ADR-0013 → Cost guards, items 3–5): the imperative shell around
// `core/guard.ts`. A Cloud Run function in prod (infra/bootstrap/guard-function.tf) that Eventarc
// calls with every message on `budget-alerts`; `main.ts` registers it with the Functions Framework.
// It runs as `budget-guard`, with no dependencies besides the Functions Framework
// (deploy/package.json), and calls Google's REST APIs with the metadata server's token.
//
// Environment: PROD_PROJECT, NONPROD_PROJECT, SIMULATE_DEACTIVATION (`false` arms the kill switch).
// An exception makes Eventarc deliver the message again (retry policy), so only transient API
// failures throw; every action is idempotent.
import {
  type Action,
  type BudgetNotification,
  DETACH_PERMISSION,
  type GuardConfig,
  decide,
  decodeMessage,
  describeShape,
  detachStep,
  flagFields,
  parseNotification,
  reportedError,
  simulateDeactivation,
} from "./core/guard.ts";

const METADATA = "http://metadata.google.internal/computeMetadata/v1";

/** What the shell does to the outside world: HTTP, log lines, the environment, the clock. */
export interface Ports {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly log: (line: Record<string, unknown>) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => Date;
}

/** The guard over the given ports; `budgetGuard` below is it over the real ones. */
export function createGuard(ports: Ports): (cloudEvent: unknown) => Promise<void> {
  const info = (message: string, fields: Record<string, unknown> = {}): void => {
    ports.log({ severity: "INFO", message, component: "budget-guard", ...fields });
  };

  async function token(): Promise<string> {
    const response = await ports.fetch(`${METADATA}/instance/service-accounts/default/token`, {
      headers: { "metadata-flavor": "Google" },
    });
    if (!response.ok) throw new Error(`metadata token: ${response.status}`);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the metadata server's token response
    return ((await response.json()) as { access_token: string }).access_token;
  }

  async function google(url: string, method = "GET", body?: unknown): Promise<Response> {
    return ports.fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await token()}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Creates `ops/<flag>` in the project's Firestore; one that exists already stays as first set. */
  async function setFlag(project: string, flag: "brake" | "cloud-run-cap", n: BudgetNotification): Promise<void> {
    const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/ops?documentId=${flag}`;
    const response = await google(url, "POST", { fields: flagFields(n, ports.now()) });
    if (response.status === 409) {
      info(`ops/${flag} already set`, { project, budget: n.budgetDisplayName });
      return;
    }
    if (!response.ok) throw new Error(`set ops/${flag} in ${project}: ${response.status} ${await response.text()}`);
    ports.log(
      reportedError(
        flag === "brake"
          ? `cost brake on in ${project}: ${n.budgetDisplayName} reached its budget; only the owner lifts it (delete ops/brake)`
          : `Cloud Run spend cap on in ${project}: ${n.budgetDisplayName} reached its budget`,
        { project, budget: n.budgetDisplayName, costAmount: n.costAmount, budgetAmount: n.budgetAmount },
      ),
    );
  }

  async function billingEnabled(project: string): Promise<boolean> {
    const response = await google(`https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`);
    if (!response.ok) throw new Error(`billing info of ${project}: ${response.status} ${await response.text()}`);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud Billing's ProjectBillingInfo
    return ((await response.json()) as { billingEnabled?: boolean }).billingEnabled === true;
  }

  async function holdsDetachPermission(project: string): Promise<boolean> {
    const response = await google(
      `https://cloudresourcemanager.googleapis.com/v1/projects/${project}:testIamPermissions`,
      "POST",
      { permissions: [DETACH_PERMISSION] },
    );
    if (!response.ok) throw new Error(`testIamPermissions on ${project}: ${response.status} ${await response.text()}`);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Resource Manager's TestIamPermissionsResponse
    const body = (await response.json()) as { permissions?: string[] };
    return body.permissions?.includes(DETACH_PERMISSION) === true;
  }

  async function killSwitch(projects: readonly string[], simulate: boolean, n: BudgetNotification): Promise<void> {
    const fields = { budget: n.budgetDisplayName, costAmount: n.costAmount, budgetAmount: n.budgetAmount };
    for (const project of projects) {
      const step = detachStep(await billingEnabled(project), simulate);
      if (step === "skip") {
        info("kill switch: billing already off", { project, ...fields });
      } else if (step === "check-permission") {
        const holds = await holdsDetachPermission(project);
        ports.log(
          reportedError(`kill switch (SIMULATE_DEACTIVATION): would detach billing from ${project}`, {
            project,
            simulated: true,
            holdsDetachPermission: holds,
            ...fields,
          }),
        );
      } else {
        const response = await google(`https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`, "PUT", {
          billingAccountName: "",
        });
        if (!response.ok)
          throw new Error(`detach billing from ${project}: ${response.status} ${await response.text()}`);
        ports.log(
          reportedError(`kill switch: billing detached from ${project}`, { project, simulated: false, ...fields }),
        );
      }
    }
  }

  async function act(action: Action, n: BudgetNotification): Promise<void> {
    if (action.kind === "detach-billing") await killSwitch(action.projects, action.simulate, n);
    else await setFlag(action.project, action.kind, n);
  }

  return async function guard(cloudEvent: unknown): Promise<void> {
    const config: GuardConfig = {
      prodProject: ports.env["PROD_PROJECT"] ?? "",
      nonprodProject: ports.env["NONPROD_PROJECT"] ?? "",
      simulate: simulateDeactivation(ports.env["SIMULATE_DEACTIVATION"]),
    };
    if (config.prodProject === "" || config.nonprodProject === "") {
      ports.log(reportedError("budget guard misconfigured: PROD_PROJECT or NONPROD_PROJECT missing"));
      return;
    }
    const parsed = parseNotification(decodeMessage(cloudEvent));
    if ("error" in parsed) {
      ports.log({
        severity: "WARNING",
        message: `ignored a message: ${parsed.error}`,
        component: "budget-guard",
        ...describeShape(cloudEvent),
      });
      return;
    }
    const { action, reason } = decide(parsed, config);
    info(reason, { budget: parsed.budgetDisplayName, acting: action?.kind ?? null, simulate: config.simulate });
    if (action !== null) await act(action, parsed);
  };
}

/** The guard over the real ports; `main.ts` registers it as the entry point. */
export const budgetGuard = createGuard({
  fetch: (url, init) => fetch(url, init),
  log: (line) => console.log(JSON.stringify(line)),
  env: process.env,
  now: () => new Date(),
});
