/**
 *
 * Copyright 2026 Mike Odnis
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// npm trusted publishing (OIDC) requirements:
// https://docs.npmjs.com/trusted-publishers
const MIN_NPM_FOR_OIDC = [11, 5, 1] as const;

const readRepoFile = (relativePath: string): string =>
	readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf-8");

const workflow = readRepoFile(".github/workflows/release.yml");
const releaseIt = JSON.parse(readRepoFile(".release-it.json")) as {
	npm?: { skipChecks?: boolean };
};
const manifest = JSON.parse(readRepoFile("package.json")) as {
	repository?: { url?: string };
};

/** Returns the text of the workflow step whose body contains `needle`. */
const stepContaining = (needle: string): string => {
	const steps = workflow.split(/\n(?= {6}- )/);
	const step = steps.find((s) => s.includes(needle));
	if (!step) throw new Error(`No release.yml step contains "${needle}"`);
	return step;
};

const isAtLeast = (version: string, min: readonly number[]): boolean => {
	const parts = version.split(".").map(Number);
	for (let i = 0; i < min.length; i++) {
		const part = parts[i] ?? 0;
		if (part !== min[i]) return part > min[i];
	}
	return true;
};

describe("release workflow uses npm trusted publishing", () => {
	it("does not reference a long-lived npm token", () => {
		expect(workflow).not.toMatch(/NPM_TOKEN/);
		expect(workflow).not.toMatch(/registry\.npmjs\.org\/:_authToken/);
	});

	it("grants the id-token permission OIDC needs", () => {
		expect(workflow).toMatch(/^\s+id-token:\s*write\s*$/m);
	});

	it("installs an npm CLI new enough for OIDC before release-it runs", () => {
		const match = workflow.match(/npm install --global npm@(\d+\.\d+\.\d+)/);
		expect(match).not.toBeNull();
		expect(isAtLeast(match?.[1] ?? "0.0.0", MIN_NPM_FOR_OIDC)).toBe(true);
		expect(workflow.indexOf(match?.[0] ?? "")).toBeLessThan(
			workflow.indexOf("bunx release-it"),
		);
	});

	it("passes no npm auth token to the release-it step", () => {
		const step = stepContaining("bunx release-it");
		expect(step).not.toMatch(/NODE_AUTH_TOKEN|NPM_TOKEN/);
		expect(step).toMatch(/GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
	});

	it("still publishes to GitHub Packages with GITHUB_TOKEN", () => {
		const step = stepContaining("npm.pkg.github.com");
		expect(step).toMatch(
			/npm publish --registry=https:\/\/npm\.pkg\.github\.com/,
		);
		expect(step).toMatch(/NODE_AUTH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
	});

	it("skips release-it's npm whoami/access checks, which OIDC cannot pass", () => {
		expect(releaseIt.npm?.skipChecks).toBe(true);
	});

	it("keeps package.json repository.url matching the trusted publisher", () => {
		expect(manifest.repository?.url).toBe(
			"git+https://github.com/ElysiumOSS/grepo.git",
		);
	});
});

describe("isAtLeast", () => {
	it("compares dotted versions numerically", () => {
		expect(isAtLeast("11.5.1", MIN_NPM_FOR_OIDC)).toBe(true);
		expect(isAtLeast("11.21.2", MIN_NPM_FOR_OIDC)).toBe(true);
		expect(isAtLeast("12.0.0", MIN_NPM_FOR_OIDC)).toBe(true);
		expect(isAtLeast("11.5.0", MIN_NPM_FOR_OIDC)).toBe(false);
		expect(isAtLeast("11.4.2", MIN_NPM_FOR_OIDC)).toBe(false);
		expect(isAtLeast("10.9.9", MIN_NPM_FOR_OIDC)).toBe(false);
	});
});
