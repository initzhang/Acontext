/**
 * Acontext Skill Memory Plugin for OpenCode
 *
 * Auto-capture conversations, extract tasks, distill reusable skills,
 * and sync them to OpenCode's native skill directory.
 *
 * Features:
 * - Auto-capture: stores each agent turn to an Acontext session
 * - Skill sync: downloads learned skills to .opencode/skills/ for native loading
 * - Auto-learn: triggers Learning Space skill distillation after sessions
 * - 3 tools: acontext_search_skills, acontext_session_history, acontext_learn_now
 */

import { tool } from "@opencode-ai/plugin";
import type { Plugin } from "@opencode-ai/plugin";
import { AcontextBridge } from "./bridge";
import { loadConfig, resolveDataDir } from "./config";

export type { AcontextConfig } from "./config";
export { AcontextBridge, sanitizeSkillName } from "./bridge";
export type { BridgeLogger, LearnResult } from "./bridge";
export { loadConfig, resolveDataDir } from "./config";

export const AcontextPlugin: Plugin = async (
	{ client, directory },
	options,
) => {
	let config;
	try {
		config = loadConfig();
	} catch (err) {
		console.error(
			`[acontext] config unavailable (${String(err)}), plugin disabled`,
		);
		return {};
	}

	const dataDir = resolveDataDir(directory);
	const logger = {
		info: (msg: string) => {
			try {
				client.app.log({ level: "info", message: msg });
			} catch {
				console.error(`[info] ${msg}`);
			}
		},
		warn: (msg: string) => {
			try {
				client.app.log({ level: "warn", message: msg });
			} catch {
				console.error(`[warn] ${msg}`);
			}
		},
	};

	const bridge = new AcontextBridge(config, dataDir, logger);

	logger.info(
		`acontext: plugin loaded (user: ${config.userId}, autoCapture: ${config.autoCapture}, autoLearn: ${config.autoLearn}, skillsDir: ${config.skillsDir})`,
	);

	// Sync skills on startup (fire-and-forget)
	bridge.syncSkillsToLocal().catch((err) => {
		logger.warn(`acontext: initial skill sync failed: ${String(err)}`);
	});

	return {
		// ================================================================
		// Events
		// ================================================================
		event: async ({ event }) => {
			if (event.type === "session.created") {
				if (!config.autoCapture) return;
				try {
					await bridge.clearSessionState();
					const sessionId = await bridge.ensureSession();
					await bridge.saveSessionState();
					logger.info(`acontext: session started: ${sessionId}`);
				} catch (err) {
					logger.warn(
						`acontext: session creation failed: ${String(err)}`,
					);
				}
			}

			if (event.type === "session.idle") {
				if (!config.autoCapture) return;

				try {
					let sessionId = bridge.getSessionId();
					if (!sessionId) {
						const restored = await bridge.loadSessionState();
						if (!restored) {
							sessionId = await bridge.ensureSession();
							await bridge.saveSessionState();
						} else {
							sessionId = bridge.getSessionId();
						}
					}
					if (!sessionId) return;

					bridge.incrementTurnCount();
					await bridge.saveSessionState();

					if (
						config.autoLearn &&
						bridge.getTurnCount() >= config.minTurnsForLearn
					) {
						try {
							await bridge.flush(sessionId);
							const result =
								await bridge.learnFromSession(sessionId);
							if (result.status === "learned") {
								logger.info(
									`acontext: auto-learn triggered (learning: ${result.id})`,
								);
								bridge.resetTurnCount();
								await bridge.saveSessionState();
								bridge.syncSkillsToLocal().catch((err) => {
									logger.warn(
										`acontext: skill sync after learn failed: ${String(err)}`,
									);
								});
							}
						} catch (err) {
							logger.warn(
								`acontext: auto-learn failed: ${String(err)}`,
							);
						}
					}
				} catch (err) {
					logger.warn(
						`acontext: session.idle handling failed: ${String(err)}`,
					);
				}
			}
		},

		// ================================================================
		// Message capture
		// ================================================================
		"chat.message": async ({ sessionID, message }) => {
			if (!config.autoCapture) return;

			try {
				let acontextSessionId = bridge.getSessionId();
				if (!acontextSessionId) {
					const restored = await bridge.loadSessionState();
					if (!restored) {
						acontextSessionId = await bridge.ensureSession();
						await bridge.saveSessionState();
					} else {
						acontextSessionId = bridge.getSessionId();
					}
				}
				if (!acontextSessionId) return;

				const blob: Record<string, unknown> = {
					role: message.role,
					content: message.content,
				};

				const lastIdx = bridge.getLastProcessedIndex();
				const { stored } = await bridge.storeMessages(
					acontextSessionId,
					[blob],
					lastIdx,
				);
				if (stored > 0) {
					bridge.setLastProcessedIndex(lastIdx + 1);
					await bridge.saveSessionState();
				}
			} catch (err) {
				logger.warn(
					`acontext: message capture failed: ${String(err)}`,
				);
			}
		},

		// ================================================================
		// Custom Tools
		// ================================================================
		tool: {
			acontext_search_skills: tool({
				description:
					"Search through learned skill files by keyword. Use when you need to find specific knowledge from past sessions.",
				args: {
					query: tool.schema
						.string()
						.describe("Search keyword or regex pattern"),
					limit: tool.schema
						.number()
						.optional()
						.describe("Max results (default: 10)"),
				},
				async execute({ query, limit = 10 }) {
					try {
						const skills = await bridge.listSkills();
						if (skills.length === 0) {
							return "No skills learned yet.";
						}

						const allMatches: Array<{
							skillName: string;
							path: string;
							filename: string;
						}> = [];

						for (const skill of skills) {
							if (!skill.diskId) continue;
							const remaining = limit - allMatches.length;
							if (remaining <= 0) break;
							const matches = await bridge.grepSkills(
								skill.diskId,
								query,
								remaining,
							);
							for (const m of matches) {
								allMatches.push({
									skillName: skill.name,
									path: m.path,
									filename: m.filename,
								});
							}
							if (allMatches.length >= limit) break;
						}

						if (allMatches.length === 0) {
							return `No matches for "${query}" in skill files.`;
						}

						const text = allMatches
							.slice(0, limit)
							.map(
								(m, i) =>
									`${i + 1}. [${m.skillName}] ${m.path}/${m.filename}`,
							)
							.join("\n");

						return `Found ${allMatches.length} matches:\n\n${text}`;
					} catch (err) {
						return `Skill search failed: ${String(err)}`;
					}
				},
			}),

			acontext_session_history: tool({
				description:
					"Get task summaries from recent past sessions. Use to recall what was done previously.",
				args: {
					limit: tool.schema
						.number()
						.optional()
						.describe(
							"Max sessions to include (default: 3, max: 20)",
						),
				},
				async execute({ limit = 3 }) {
					try {
						const clamped = Math.min(
							Math.max(limit, 1),
							20,
						);
						const summaries =
							await bridge.getRecentSessionSummaries(clamped);
						if (!summaries) {
							return "No session history available.";
						}
						return `Recent session history:\n\n${summaries}`;
					} catch (err) {
						return `Session history failed: ${String(err)}`;
					}
				},
			}),

			acontext_learn_now: tool({
				description:
					"Trigger skill learning from the current session immediately. Distills reusable skills from this conversation.",
				args: {},
				async execute() {
					try {
						await bridge.loadSessionState();
						const sessionId = bridge.getSessionId();
						if (!sessionId) {
							return "No active session to learn from.";
						}

						await bridge.flush(sessionId);
						const result =
							await bridge.learnFromSession(sessionId);

						if (result.status === "skipped") {
							return "This session has already been learned.";
						}
						if (result.status === "error") {
							return "Failed to trigger learning.";
						}

						bridge.syncSkillsToLocal().catch((err) => {
							logger.warn(
								`acontext: skill sync after learn_now failed: ${String(err)}`,
							);
						});

						return `Learning triggered (id: ${result.id}). Skills will be synced to ${config.skillsDir} once processing completes.`;
					} catch (err) {
						return `Learn failed: ${String(err)}`;
					}
				},
			}),

			acontext_stats: tool({
				description:
					"Show Acontext memory statistics — session count, skill count, and configuration.",
				args: {},
				async execute() {
					try {
						const stats = await bridge.getStats();
						const lines = [
							`User: ${config.userId}`,
							`Learning Space: ${stats.learningSpaceId ?? "not created"}`,
							`Sessions: ${stats.sessionCountIsApproximate ? `${stats.sessionCount}+` : stats.sessionCount}`,
							`Skills: ${stats.skillCount}`,
							`Skills directory: ${config.skillsDir}`,
							`Auto-capture: ${config.autoCapture}, Auto-learn: ${config.autoLearn}`,
						];
						return lines.join("\n");
					} catch (err) {
						return `Stats failed: ${String(err)}`;
					}
				},
			}),

			acontext_get_skill: tool({
				description:
					"Read the content of a specific skill file. Use after searching to read the full skill details.",
				args: {
					skill_id: tool.schema
						.string()
						.describe("The skill ID"),
					file_path: tool.schema
						.string()
						.describe(
							"File path within the skill (e.g. 'skill.md')",
						),
				},
				async execute({ skill_id, file_path }) {
					try {
						const content = await bridge.getSkillFileContent(
							skill_id,
							file_path,
						);
						return content;
					} catch (err) {
						return `Failed to read skill file: ${String(err)}`;
					}
				},
			}),
		},
	};
};
