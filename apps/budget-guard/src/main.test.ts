// The deploy entry: the guard reaches the Functions Framework as a CloudEvent function, whatever
// FUNCTION_SIGNATURE_TYPE the platform sets (#143).
import { expect, it, vi } from "vitest";

const cloudEvent = vi.hoisted(() => vi.fn<(name: string, handler: (cloudEvent: unknown) => Promise<void>) => void>());
// The framework is not a workspace dependency (its `cloudevents` declares Node ≤ 24): only the
// deployed function installs it (deploy/package.json).
vi.mock("@google-cloud/functions-framework", () => ({ cloudEvent }));

it("registers budgetGuard, the build's entry point, with the cloudevent signature", async () => {
  const { budgetGuard } = await import("./index.ts");
  await import("./main.ts");
  expect(cloudEvent).toHaveBeenCalledTimes(1);
  expect(cloudEvent).toHaveBeenCalledWith("budgetGuard", budgetGuard);
});
