import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forkGuardProblems, GUARD, type WorkflowFile } from "./fork-guard.ts";

const wf = (text: string, name = "ci.yml"): WorkflowFile => ({ name, text });
const check = (text: string, name?: string) => forkGuardProblems([wf(text, name)]);

/** A pull_request workflow with one job whose `if:` and body are given. */
const prJob = (ifLine: string, body: string, head = "") =>
  `on:\n  pull_request:\n    types: [opened]\n${head}jobs:\n  deploy:\n${ifLine ? `    if: ${ifLine}\n` : ""}${body}    steps:\n      - run: echo\n`;
const idToken = "    permissions:\n      id-token: write\n";

describe("forkGuardProblems: credentialed jobs of a pull_request workflow", () => {
  it("accepts a guarded id-token job", () => {
    expect(check(prJob(`\${{ ${GUARD} && true }}`, idToken))).toEqual([]);
  });

  it("accepts the guard as a conjunct of a folded if", () => {
    const text = prJob(`>-\n      \${{ github.event_name == 'pull_request'\n      && ${GUARD} }}`, idToken);
    expect(check(text)).toEqual([]);
  });

  it("accepts the guard without the ${{ }} wrapper", () => {
    expect(check(prJob(`github.event_name == 'pull_request' && ${GUARD}`, idToken))).toEqual([]);
  });

  it("accepts a job without credentials and without the guard", () => {
    expect(check(prJob("", ""))).toEqual([]);
  });

  it("flags an unguarded id-token job", () => {
    expect(check(prJob("", idToken))).toEqual([
      `ci.yml → deploy: asks for id-token: write without ${GUARD} as an && term of its if:`,
    ]);
  });

  it("flags a job that reads a secret", () => {
    expect(check(prJob("${{ true }}", "    env:\n      X: ${{ secrets.X }}\n"))).toHaveLength(1);
  });

  it("flags secrets: inherit and explicit secrets on a reusable workflow call", () => {
    const inherit = "on: pull_request\njobs:\n  deploy:\n    uses: ./.github/workflows/x.yml\n    secrets: inherit\n";
    const explicit =
      "on: pull_request\njobs:\n  deploy:\n    uses: ./.github/workflows/x.yml\n    secrets:\n      token: abc\n";
    expect(check(inherit)).toHaveLength(1);
    expect(check(explicit)).toHaveLength(1);
  });

  it("flags permissions: write-all on the job", () => {
    expect(check(prJob("", "    permissions: write-all\n"))).toHaveLength(1);
  });

  it("treats top-level id-token: write or write-all as credentialing every job", () => {
    expect(check(prJob("", "", "permissions:\n  id-token: write\n"))).toHaveLength(1);
    expect(check(prJob("", "", "permissions: write-all\n"))).toHaveLength(1);
    expect(check(prJob(`\${{ ${GUARD} }}`, "", "permissions: write-all\n"))).toEqual([]);
  });

  it("treats a secret in the workflow-level env as credentialing every job", () => {
    expect(check(prJob("", "", "env:\n  X: ${{ secrets.X }}\n"))).toHaveLength(1);
  });

  it("reads a job key with a trailing comment", () => {
    const text =
      "on:\n  pull_request:\njobs:\n  deploy: # deploys\n    permissions:\n      id-token: write\n    steps:\n      - run: echo\n";
    expect(check(text)).toHaveLength(1);
  });

  it("does not count the guard in another job or outside the if", () => {
    const other = `on: pull_request\njobs:\n  deploy:\n${idToken}    steps:\n      - run: echo\n  other:\n    if: \${{ ${GUARD} }}\n    steps:\n      - run: echo\n`;
    const inStep = prJob("${{ true }}", idToken).replace("run: echo", `run: echo '${GUARD}'`);
    expect(check(other)).toHaveLength(1);
    expect(check(inStep)).toHaveLength(1);
  });

  it("requires the guard as a top-level && term, not negated, or-ed or nested", () => {
    for (const cond of [
      `!(${GUARD})`,
      `true || ${GUARD}`,
      `${GUARD} || true`,
      `(true || ${GUARD}) && true`,
      `${GUARD} == false`,
    ]) {
      expect({ cond, problems: check(prJob(`\${{ ${cond} }}`, idToken)).length }).toEqual({ cond, problems: 1 });
    }
  });

  it("rejects a mixed if, which GitHub reads as an always-true string template", () => {
    for (const cond of [
      `\${{ always() }} && ${GUARD}`,
      `\${{ always() }} && \${{ ${GUARD} }}`,
      `${GUARD} && \${{ true }}`,
    ]) {
      expect({ cond, problems: check(prJob(`"${cond}"`, idToken)).length }).toEqual({ cond, problems: 1 });
    }
  });

  it("accepts the guard in parentheses as a whole term", () => {
    expect(check(prJob(`\${{ (${GUARD}) && true }}`, idToken))).toEqual([]);
  });

  it("does not split on && inside a quoted string", () => {
    expect(check(prJob(`\${{ '${GUARD} && x' == 'y' }}`, idToken))).toHaveLength(1);
  });
});

describe("forkGuardProblems: trigger forms", () => {
  it("sees pull_request in every form of on:", () => {
    for (const on of [
      "on: pull_request",
      "on: [pull_request]",
      "on: [push, pull_request]",
      "on:\n  pull_request:\n    types: [opened]",
      "on:\n  pull_request: null",
    ]) {
      const text = `${on}\njobs:\n  deploy:\n${idToken}    steps:\n      - run: echo\n`;
      expect({ on, problems: check(text).length }).toEqual({ on, problems: 1 });
    }
  });

  it("needs no guard in a workflow without pull_request", () => {
    const text = `on:\n  push:\n    branches: [main]\n  workflow_dispatch:\njobs:\n  deploy:\n${idToken}    steps:\n      - run: echo\n`;
    expect(check(text, "release.yml")).toEqual([]);
  });

  it("allows only pull_request, push, schedule, workflow_dispatch and workflow_call", () => {
    const allowed =
      "on:\n  pull_request:\n  push:\n  schedule:\n    - cron: '0 0 * * 1'\n  workflow_dispatch:\n  workflow_call:\njobs: {}\n";
    expect(check(allowed)).toEqual([]);
    for (const trigger of [
      "pull_request_target",
      "workflow_run",
      "issue_comment",
      "pull_request_review",
      "pull_request_review_comment",
    ]) {
      for (const on of [`on: ${trigger}`, `on: [push, ${trigger}]`, `on:\n  ${trigger}:`]) {
        expect({ on, problems: check(`${on}\njobs: {}\n`, "bad.yml") }).toEqual({
          on,
          problems: [
            `bad.yml: trigger ${trigger} is not allowed (only pull_request, push, schedule, workflow_dispatch, workflow_call)`,
          ],
        });
      }
    }
  });

  it("checks .yaml files too and ignores other files", () => {
    const text = `on: pull_request\njobs:\n  deploy:\n${idToken}    steps:\n      - run: echo\n`;
    expect(forkGuardProblems([wf(text, "ci.yaml")])).toHaveLength(1);
    expect(forkGuardProblems([wf(text, "README.md")])).toEqual([]);
  });

  it("reports a file that does not parse or has no on:", () => {
    expect(check("on: [pull_request\n")).toEqual([expect.stringMatching(/^ci\.yml: does not parse/)]);
    expect(check("jobs: {}\n")).toEqual(["ci.yml: no on: triggers"]);
  });
});

describe("this repository's workflows", () => {
  it("pass the fork guard", () => {
    const dir = join(import.meta.dirname, "../../.github/workflows");
    const files = readdirSync(dir).map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
    expect(files.length).toBeGreaterThan(0);
    expect(forkGuardProblems(files)).toEqual([]);
  });
});
