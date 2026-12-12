// The one Functions Framework API `main.ts` uses. The framework is installed only in the deployed
// function (deploy/package.json, 5.0.5): its `cloudevents` dependency declares Node ≤ 24, which the
// workspace's engineStrict refuses on Node 26.
declare module "@google-cloud/functions-framework" {
  /** Registers `handler` under `name` with the `cloudevent` signature, whatever FUNCTION_SIGNATURE_TYPE says. */
  export function cloudEvent(name: string, handler: (cloudEvent: unknown) => Promise<void>): void;
}
