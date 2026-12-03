// Providers that can read an invoice photo. Configured from /settings, so a
// provider can be added, edited, or switched without a redeploy. The row holds
// everything the reader needs; the transport itself stays in deepseek.ts.

import { DEFAULT_MODEL, ENDPOINT } from "./deepseek.js";
import type { SqlDatabase } from "./ports.js";

export type ProviderKind = "deepseek" | "openai-compatible";

export const PROVIDER_KINDS: readonly ProviderKind[] = ["deepseek", "openai-compatible"];

/** A saved provider, key included: it is only ever sent to the provider. */
export interface InvoiceReader {
	id: number;
	name: string;
	provider: ProviderKind;
	apiKey: string;
	model: string | null;
	endpoint: string | null;
	isActive: boolean;
	createdAt: string;
}

interface InvoiceReaderRow {
	id: number;
	name: string;
	provider: ProviderKind;
	api_key: string;
	model: string | null;
	endpoint: string | null;
	is_active: number;
	created_at: string;
}

function mapReader(row: InvoiceReaderRow): InvoiceReader {
	return {
		id: row.id,
		name: row.name,
		provider: row.provider,
		apiKey: row.api_key,
		model: row.model,
		endpoint: row.endpoint,
		isActive: row.is_active === 1,
		createdAt: row.created_at,
	};
}

/** The endpoint a provider calls: DeepSeek's fixed one, or the row's own. */
export function endpointFor(reader: Pick<InvoiceReader, "provider" | "endpoint">): string {
	return reader.provider === "deepseek" ? ENDPOINT : (reader.endpoint ?? "");
}

/** A key safe to show back on the page: the last four characters only. */
export function maskKey(key: string): string {
	const tail = key.slice(-4);
	return tail.length === 4 ? `••••${tail}` : "••••";
}

/** What the transport in deepseek.ts needs for one call. */
export function readerOptions(reader: InvoiceReader): { apiKey: string; model?: string; endpoint: string } {
	return {
		apiKey: reader.apiKey,
		...(reader.model ? { model: reader.model } : {}),
		endpoint: endpointFor(reader),
	};
}

export async function listReaders(db: SqlDatabase): Promise<InvoiceReader[]> {
	const { results } = await db
		.prepare("SELECT * FROM invoice_readers ORDER BY is_active DESC, id ASC")
		.all<InvoiceReaderRow>();
	return results.map(mapReader);
}

export async function getReader(db: SqlDatabase, id: number): Promise<InvoiceReader | null> {
	const row = await db.prepare("SELECT * FROM invoice_readers WHERE id = ?").bind(id).first<InvoiceReaderRow>();
	return row ? mapReader(row) : null;
}

/** The provider /scan uses, or null when none is configured. */
export async function activeReader(db: SqlDatabase): Promise<InvoiceReader | null> {
	const row = await db
		.prepare("SELECT * FROM invoice_readers WHERE is_active = 1 ORDER BY id ASC")
		.first<InvoiceReaderRow>();
	return row ? mapReader(row) : null;
}

export interface ReaderInput {
	name: string;
	provider: ProviderKind;
	/** Empty on update means "keep the stored key". */
	apiKey: string;
	model: string | null;
	endpoint: string | null;
}

export type ReaderValidation = { ok: true; value: ReaderInput } | { ok: false; error: string };

/**
 * Validates the provider form. Shaping only — no live call — so saving is fast
 * and works offline; a wrong key surfaces at scan time, where it is reportable.
 */
export function validateReaderInput(
	fields: Record<string, unknown>,
	{ requireKey }: { requireKey: boolean },
): ReaderValidation {
	const name = String(fields.name ?? "").trim();
	if (!name) return { ok: false, error: "Give the provider a name." };

	const provider = String(fields.provider ?? "").trim();
	if (provider !== "deepseek" && provider !== "openai-compatible") {
		return { ok: false, error: "Choose a provider." };
	}

	const apiKey = String(fields.api_key ?? "").trim();
	if (requireKey && !apiKey) return { ok: false, error: "Enter the API key." };

	const model = String(fields.model ?? "").trim() || null;

	let endpoint: string | null = null;
	if (provider === "openai-compatible") {
		endpoint = String(fields.endpoint ?? "").trim();
		if (!endpoint) return { ok: false, error: "Enter the endpoint URL." };
		let url: URL;
		try {
			url = new URL(endpoint);
		} catch {
			return { ok: false, error: "The endpoint must be a valid URL." };
		}
		if (url.protocol !== "https:") return { ok: false, error: "The endpoint must be an https URL." };
	}

	return { ok: true, value: { name, provider, apiKey, model, endpoint } };
}

/** The provider's default model name, for the page to show as a placeholder. */
export const FALLBACK_MODEL = DEFAULT_MODEL;

export async function createReader(db: SqlDatabase, input: ReaderInput): Promise<InvoiceReader> {
	const row = await db
		.prepare(
			`INSERT INTO invoice_readers (name, provider, api_key, model, endpoint, is_active)
			 VALUES (?, ?, ?, ?, ?, 0)
			 RETURNING id`,
		)
		.bind(input.name, input.provider, input.apiKey, input.model, input.endpoint)
		.first<{ id: number }>();
	if (!row) throw new Error("invoice reader insert returned no row");
	const created = await getReader(db, row.id);
	if (!created) throw new Error("invoice reader insert returned an unknown id");
	return created;
}

export async function updateReader(db: SqlDatabase, id: number, input: ReaderInput): Promise<void> {
	if (input.apiKey) {
		await db
			.prepare("UPDATE invoice_readers SET name = ?, provider = ?, api_key = ?, model = ?, endpoint = ? WHERE id = ?")
			.bind(input.name, input.provider, input.apiKey, input.model, input.endpoint, id)
			.run();
		return;
	}
	await db
		.prepare("UPDATE invoice_readers SET name = ?, provider = ?, model = ?, endpoint = ? WHERE id = ?")
		.bind(input.name, input.provider, input.model, input.endpoint, id)
		.run();
}

export async function deleteReader(db: SqlDatabase, id: number): Promise<void> {
	await db.prepare("DELETE FROM invoice_readers WHERE id = ?").bind(id).run();
}

/** Makes `id` the only active provider. Falls back to the env reader if deleted. */
export async function setActiveReader(db: SqlDatabase, id: number): Promise<void> {
	const activate = async (conn: SqlDatabase) => {
		await conn.prepare("UPDATE invoice_readers SET is_active = 0 WHERE is_active = 1").run();
		await conn.prepare("UPDATE invoice_readers SET is_active = 1 WHERE id = ?").bind(id).run();
	};
	if (db.withTransaction) await db.withTransaction(activate);
	else await activate(db);
}
