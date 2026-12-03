import { env } from "./harness.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	activeReader,
	createReader,
	deleteReader,
	endpointFor,
	getReader,
	listReaders,
	maskKey,
	setActiveReader,
	updateReader,
	validateReaderInput,
	type ReaderInput,
} from "../src/invoice-readers.js";
import { getPage, initDb, postForm, postMultipart, signUpAndLogIn } from "./helpers.js";

beforeAll(initDb);

const MIKE = "mike@example.com";

const deepseek = (over: Partial<ReaderInput> = {}): ReaderInput => ({
	name: "Work",
	provider: "deepseek",
	apiKey: "sk-live-9999",
	model: null,
	endpoint: null,
	...over,
});

const openai = (over: Partial<ReaderInput> = {}): ReaderInput => ({
	name: "Local",
	provider: "openai-compatible",
	apiKey: "local-key-7777",
	model: "llama-3",
	endpoint: "https://llm.example.test/v1/chat/completions",
	...over,
});

describe("validateReaderInput", () => {
	it("requires a name, a provider, and (on create) a key", () => {
		expect(validateReaderInput({}, { requireKey: true }).ok).toBe(false);
		expect(validateReaderInput({ name: "X" }, { requireKey: true }).ok).toBe(false);
		expect(validateReaderInput({ name: "X", provider: "nope", api_key: "k" }, { requireKey: true }).ok).toBe(false);
		expect(validateReaderInput({ name: "X", provider: "deepseek" }, { requireKey: true }).ok).toBe(false);
		// On update a blank key means "keep the stored one".
		expect(validateReaderInput({ name: "X", provider: "deepseek" }, { requireKey: false }).ok).toBe(true);
	});

	it("needs an https endpoint for an OpenAI-compatible provider", () => {
		expect(validateReaderInput({ name: "X", provider: "openai-compatible", api_key: "k" }, { requireKey: true }).ok).toBe(false);
		expect(
			validateReaderInput(
				{ name: "X", provider: "openai-compatible", api_key: "k", endpoint: "http://x.test" },
				{ requireKey: true },
			).ok,
		).toBe(false);
		const ok = validateReaderInput(
			{ name: "X", provider: "openai-compatible", api_key: "k", endpoint: "https://x.test/v1" },
			{ requireKey: true },
		);
		expect(ok.ok).toBe(true);
		if (ok.ok) expect(ok.value.endpoint).toBe("https://x.test/v1");
	});

	it("drops an endpoint for DeepSeek, whose endpoint is fixed", () => {
		const out = validateReaderInput(
			{ name: "X", provider: "deepseek", api_key: "k", endpoint: "https://ignored.test" },
			{ requireKey: true },
		);
		expect(out.ok).toBe(true);
		if (out.ok) expect(out.value.endpoint).toBeNull();
	});
});

describe("maskKey", () => {
	it("shows only the last four characters", () => {
		expect(maskKey("sk-live-9999")).toBe("••••9999");
		expect(maskKey("abc")).toBe("••••");
	});
});

describe("reader storage", () => {
	it("creates, renames, keeps the key on a blank update, and deletes", async () => {
		const created = await createReader(env.DB, deepseek());
		expect(created.name).toBe("Work");
		expect(created.isActive).toBe(false);
		expect((await listReaders(env.DB)).map((r) => r.id)).toContain(created.id);

		await updateReader(env.DB, created.id, deepseek({ name: "Renamed", apiKey: "" }));
		const renamed = await getReader(env.DB, created.id);
		expect(renamed?.name).toBe("Renamed");
		// A blank key keeps the stored one.
		expect(renamed?.apiKey).toBe("sk-live-9999");

		await deleteReader(env.DB, created.id);
		expect(await getReader(env.DB, created.id)).toBeNull();
	});

	it("keeps exactly one provider active", async () => {
		const a = await createReader(env.DB, deepseek({ name: "A" }));
		const b = await createReader(env.DB, openai({ name: "B" }));

		await setActiveReader(env.DB, a.id);
		expect((await activeReader(env.DB))?.id).toBe(a.id);

		await setActiveReader(env.DB, b.id);
		expect((await activeReader(env.DB))?.id).toBe(b.id);
		expect((await listReaders(env.DB)).filter((r) => r.isActive)).toHaveLength(1);
	});

	it("resolves the endpoint by provider", () => {
		expect(endpointFor({ provider: "deepseek", endpoint: null })).toContain("api.deepseek.com");
		expect(endpointFor({ provider: "openai-compatible", endpoint: "https://x.test/v1" })).toBe("https://x.test/v1");
	});
});

describe("settings: AI providers", () => {
	// Each test starts from an empty provider table, so "the first is active" is
	// deterministic and the masking test does not depend on an earlier test.
	beforeEach(async () => {
		await env.DB.prepare("DELETE FROM invoice_readers").run();
	});

	it("adds a provider and makes the first one active", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");

		const res = await postForm(
			"/settings/providers",
			{ name: "Env reader", provider: "deepseek", api_key: "sk-abc-4321" },
			session,
		);

		expect(res.status).toBe(303);
		const added = (await listReaders(env.DB)).find((r) => r.name === "Env reader");
		expect(added).toBeTruthy();
		expect(added?.isActive).toBe(true);
	});

	it("masks the key on the page and never re-renders it", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");
		await createReader(env.DB, deepseek({ name: "Masked", apiKey: "sk-abc-4321" }));

		const html = await getPage(session, "/settings");

		expect(html).toContain("AI providers");
		expect(html).toContain("••••4321");
		expect(html).not.toContain("sk-abc-4321");
	});

	it("switches the active provider", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");
		const other = await createReader(env.DB, openai({ name: "Second" }));

		const res = await postForm(`/settings/providers/${other.id}/use`, {}, session);

		expect(res.status).toBe(303);
		expect((await activeReader(env.DB))?.id).toBe(other.id);
	});

	it("rejects an invalid submission with 422 and stores nothing", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");

		const res = await postForm("/settings/providers", { name: "", provider: "deepseek" }, session);

		expect(res.status).toBe(422);
		expect(await listReaders(env.DB)).toHaveLength(0);
	});

	it("deletes a provider and 404s on an unknown one", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");
		const doomed = await createReader(env.DB, deepseek({ name: "Doomed" }));

		expect((await postForm(`/settings/providers/${doomed.id}/delete`, {}, session)).status).toBe(303);
		expect(await getReader(env.DB, doomed.id)).toBeNull();

		expect((await postForm("/settings/providers/99999/use", {}, session)).status).toBe(404);
	});
});

describe("scan uses the provider chosen in settings", () => {
	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn(() => {
				throw new Error("unexpected outbound fetch in test");
			}),
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("posts to the active provider's endpoint with its key, not the env key", async () => {
		const session = await signUpAndLogIn(MIKE, "twelve-chars-ok", "Mike");
		const reader = await createReader(env.DB, openai({ name: "Chosen", apiKey: "chosen-key-1234" }));
		await setActiveReader(env.DB, reader.id);

		const calls: Array<{ url: string; auth: string | undefined }> = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
				const headers = new Headers(init?.headers);
				calls.push({ url: String(input), auth: headers.get("authorization") ?? undefined });
				return new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: JSON.stringify({
										amount: "12.50",
										currency: "HKD",
										date: "2026-11-20",
										vendor: "Cafe",
										confidence: 0.9,
									}),
								},
							},
						],
					}),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			}),
		);

		const form = new FormData();
		form.set("_csrf", session.csrf);
		form.set("photo", new File([new Uint8Array([1, 2, 3])], "invoice.jpg", { type: "image/jpeg" }));

		const res = await postMultipart("/scan", form, session);

		expect(res.status).toBe(200);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe("https://llm.example.test/v1/chat/completions");
		expect(calls[0]?.auth).toBe("Bearer chosen-key-1234");
	});
});
