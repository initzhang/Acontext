import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("node:fs", async () => {
	const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
	return {
		...actual,
		readFileSync: vi.fn(),
	};
});

import { loadConfig, resolveDataDir } from "../../config";

describe("loadConfig", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...originalEnv };
		vi.mocked(fs.readFileSync).mockImplementation(() => {
			throw new Error("ENOENT");
		});
	});

	afterEach(() => {
		process.env = originalEnv;
		vi.restoreAllMocks();
	});

	it("loads API key from env var", () => {
		process.env.ACONTEXT_API_KEY = "test-key-123";
		const config = loadConfig();
		expect(config.apiKey).toBe("test-key-123");
	});

	it("throws when no API key available", () => {
		delete process.env.ACONTEXT_API_KEY;
		expect(() => loadConfig()).toThrow("ACONTEXT_API_KEY is required");
	});

	it("trims whitespace from API key", () => {
		process.env.ACONTEXT_API_KEY = "  test-key  ";
		const config = loadConfig();
		expect(config.apiKey).toBe("test-key");
	});

	it("uses default base URL", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.baseUrl).toBe("https://api.acontext.app/api/v1");
	});

	it("respects custom base URL", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_BASE_URL = "http://localhost:8029/api/v1";
		const config = loadConfig();
		expect(config.baseUrl).toBe("http://localhost:8029/api/v1");
	});

	it("defaults userId to 'opencode'", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.userId).toBe("opencode");
	});

	it("resolves userId from ACONTEXT_USER_IDENTIFIER", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_USER_IDENTIFIER = "my-user";
		const config = loadConfig();
		expect(config.userId).toBe("my-user");
	});

	it("resolves userId from ACONTEXT_USER_ID as fallback", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_USER_ID = "user-from-id";
		const config = loadConfig();
		expect(config.userId).toBe("user-from-id");
	});

	it("ACONTEXT_USER_IDENTIFIER takes precedence over ACONTEXT_USER_ID", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_USER_IDENTIFIER = "preferred";
		process.env.ACONTEXT_USER_ID = "fallback";
		const config = loadConfig();
		expect(config.userId).toBe("preferred");
	});

	it("defaults skillsDir to .opencode/skills", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.skillsDir).toBe(path.join(".opencode", "skills"));
	});

	it("respects custom skills dir", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_SKILLS_DIR = "/custom/skills";
		const config = loadConfig();
		expect(config.skillsDir).toBe("/custom/skills");
	});

	it("defaults autoCapture to true", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.autoCapture).toBe(true);
	});

	it("disables autoCapture when set to 'false'", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_AUTO_CAPTURE = "false";
		const config = loadConfig();
		expect(config.autoCapture).toBe(false);
	});

	it("defaults autoLearn to true", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.autoLearn).toBe(true);
	});

	it("disables autoLearn when set to 'false'", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_AUTO_LEARN = "false";
		const config = loadConfig();
		expect(config.autoLearn).toBe(false);
	});

	it("defaults minTurnsForLearn to 4", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.minTurnsForLearn).toBe(4);
	});

	it("respects ACONTEXT_MIN_TURNS_FOR_LEARN", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_MIN_TURNS_FOR_LEARN = "8";
		const config = loadConfig();
		expect(config.minTurnsForLearn).toBe(8);
	});

	it("falls back to 4 for invalid minTurns", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_MIN_TURNS_FOR_LEARN = "not-a-number";
		const config = loadConfig();
		expect(config.minTurnsForLearn).toBe(4);
	});

	it("falls back to 4 for zero minTurns", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_MIN_TURNS_FOR_LEARN = "0";
		const config = loadConfig();
		expect(config.minTurnsForLearn).toBe(4);
	});

	it("loads API key from credentials.json", () => {
		process.env.ACONTEXT_API_KEY = undefined;
		delete process.env.ACONTEXT_API_KEY;
		vi.mocked(fs.readFileSync).mockImplementation((p: any) => {
			if (String(p).endsWith("credentials.json")) {
				return JSON.stringify({
					default_project: "my-project",
					keys: { "my-project": "cred-key-456" },
				});
			}
			throw new Error("ENOENT");
		});
		const config = loadConfig();
		expect(config.apiKey).toBe("cred-key-456");
	});

	it("credentials.json takes precedence over env var", () => {
		process.env.ACONTEXT_API_KEY = "env-key";
		vi.mocked(fs.readFileSync).mockImplementation((p: any) => {
			if (String(p).endsWith("credentials.json")) {
				return JSON.stringify({
					default_project: "proj",
					keys: { proj: "cred-key" },
				});
			}
			throw new Error("ENOENT");
		});
		const config = loadConfig();
		expect(config.apiKey).toBe("cred-key");
	});

	it("resolves userId from auth.json", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		vi.mocked(fs.readFileSync).mockImplementation((p: any) => {
			if (String(p).endsWith("auth.json")) {
				return JSON.stringify({
					user: { email: "user@example.com" },
				});
			}
			throw new Error("ENOENT");
		});
		const config = loadConfig();
		expect(config.userId).toBe("user@example.com");
	});

	it("respects ACONTEXT_LEARNING_SPACE_ID", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		process.env.ACONTEXT_LEARNING_SPACE_ID = "space-123";
		const config = loadConfig();
		expect(config.learningSpaceId).toBe("space-123");
	});

	it("learningSpaceId is undefined when not set", () => {
		process.env.ACONTEXT_API_KEY = "test-key";
		const config = loadConfig();
		expect(config.learningSpaceId).toBeUndefined();
	});
});

describe("resolveDataDir", () => {
	it("uses project directory when provided", () => {
		const dir = resolveDataDir("/my/project");
		expect(dir).toBe(
			path.join("/my/project", ".opencode", "acontext-data"),
		);
	});

	it("falls back to home directory when no project", () => {
		const dir = resolveDataDir();
		expect(dir).toBe(path.join(os.homedir(), ".acontext-opencode"));
	});

	it("falls back to home directory for empty string", () => {
		const dir = resolveDataDir("");
		expect(dir).toBe(path.join(os.homedir(), ".acontext-opencode"));
	});
});
