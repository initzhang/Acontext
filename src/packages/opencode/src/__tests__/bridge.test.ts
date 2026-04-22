import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { AcontextBridge, sanitizeSkillName } from "../../bridge";
import type { AcontextConfig } from "../../config";

// -- sanitizeSkillName --------------------------------------------------------

describe("sanitizeSkillName", () => {
	it("lowercases and replaces special chars with hyphens", () => {
		expect(sanitizeSkillName("My Cool Skill!")).toBe("my-cool-skill");
	});

	it("preserves hyphens and underscores", () => {
		expect(sanitizeSkillName("my-skill_v2")).toBe("my-skill_v2");
	});

	it("strips leading and trailing hyphens", () => {
		expect(sanitizeSkillName("--test--")).toBe("test");
	});

	it("collapses consecutive special chars into single hyphen", () => {
		expect(sanitizeSkillName("a   b...c")).toBe("a-b-c");
	});

	it("throws on empty result", () => {
		expect(() => sanitizeSkillName("!!!")).toThrow(
			"Cannot sanitize skill name",
		);
	});

	it("throws on whitespace-only", () => {
		expect(() => sanitizeSkillName("   ")).toThrow(
			"Cannot sanitize skill name",
		);
	});

	it("handles unicode by replacing with hyphens", () => {
		expect(sanitizeSkillName("日本語skill")).toBe("skill");
	});
});

// -- computeMessageHash -------------------------------------------------------

describe("AcontextBridge.computeMessageHash", () => {
	it("returns index:hash format", () => {
		const hash = AcontextBridge.computeMessageHash(0, {
			role: "user",
			content: "hello",
		});
		expect(hash).toMatch(/^0:[a-f0-9]{16}$/);
	});

	it("different indices produce different hashes", () => {
		const blob = { role: "user", content: "hello" };
		const h1 = AcontextBridge.computeMessageHash(0, blob);
		const h2 = AcontextBridge.computeMessageHash(1, blob);
		expect(h1).not.toBe(h2);
	});

	it("different content produces different hashes", () => {
		const h1 = AcontextBridge.computeMessageHash(0, {
			role: "user",
			content: "hello",
		});
		const h2 = AcontextBridge.computeMessageHash(0, {
			role: "user",
			content: "world",
		});
		expect(h1).not.toBe(h2);
	});

	it("same input produces same hash (deterministic)", () => {
		const blob = { role: "assistant", content: "test" };
		const h1 = AcontextBridge.computeMessageHash(5, blob);
		const h2 = AcontextBridge.computeMessageHash(5, blob);
		expect(h1).toBe(h2);
	});
});

// -- Session state persistence ------------------------------------------------

describe("AcontextBridge session state", () => {
	let tmpDir: string;

	const makeConfig = (): AcontextConfig => ({
		apiKey: "test-key",
		baseUrl: "http://localhost",
		userId: "tester",
		skillsDir: path.join(tmpDir, "skills"),
		autoCapture: true,
		autoLearn: true,
		minTurnsForLearn: 4,
	});

	beforeEach(async () => {
		tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-test-"));
	});

	afterEach(async () => {
		await fs.rm(tmpDir, { recursive: true, force: true });
	});

	it("saveSessionState and loadSessionState round-trip", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		// Manually set internal state via the public accessors
		// We need to create a session first, but since we can't call ensureSession
		// without a real API, test the state file directly
		const statePath = path.join(dataDir, ".session-state.json");
		await fs.mkdir(dataDir, { recursive: true });
		await fs.writeFile(
			statePath,
			JSON.stringify({
				sessionId: "test-session-id",
				turnCount: 3,
				lastProcessedIndex: 10,
				timestamp: Date.now(),
			}),
		);

		const restored = await bridge.loadSessionState();
		expect(restored).toBe(true);
		expect(bridge.getSessionId()).toBe("test-session-id");
		expect(bridge.getTurnCount()).toBe(3);
		expect(bridge.getLastProcessedIndex()).toBe(10);
	});

	it("loadSessionState returns false for expired state (>24h)", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		const statePath = path.join(dataDir, ".session-state.json");
		await fs.mkdir(dataDir, { recursive: true });
		await fs.writeFile(
			statePath,
			JSON.stringify({
				sessionId: "old-session",
				turnCount: 1,
				lastProcessedIndex: 5,
				timestamp: Date.now() - 25 * 60 * 60 * 1000,
			}),
		);

		const restored = await bridge.loadSessionState();
		expect(restored).toBe(false);
		expect(bridge.getSessionId()).toBeNull();
	});

	it("loadSessionState returns false for missing file", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		const restored = await bridge.loadSessionState();
		expect(restored).toBe(false);
	});

	it("clearSessionState removes state file", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		const statePath = path.join(dataDir, ".session-state.json");
		await fs.mkdir(dataDir, { recursive: true });
		await fs.writeFile(
			statePath,
			JSON.stringify({
				sessionId: "to-clear",
				turnCount: 0,
				lastProcessedIndex: 0,
				timestamp: Date.now(),
			}),
		);

		await bridge.clearSessionState();
		const exists = await fs
			.access(statePath)
			.then(() => true)
			.catch(() => false);
		expect(exists).toBe(false);
	});

	it("turnCount accessors work correctly", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		expect(bridge.getTurnCount()).toBe(0);
		bridge.incrementTurnCount();
		expect(bridge.getTurnCount()).toBe(1);
		bridge.incrementTurnCount();
		expect(bridge.getTurnCount()).toBe(2);
		bridge.resetTurnCount();
		expect(bridge.getTurnCount()).toBe(0);
	});

	it("lastProcessedIndex accessors work correctly", async () => {
		const dataDir = path.join(tmpDir, "data");
		const bridge = new AcontextBridge(makeConfig(), dataDir);

		expect(bridge.getLastProcessedIndex()).toBe(0);
		bridge.setLastProcessedIndex(5);
		expect(bridge.getLastProcessedIndex()).toBe(5);
		bridge.setLastProcessedIndex(0);
		expect(bridge.getLastProcessedIndex()).toBe(0);
	});
});
