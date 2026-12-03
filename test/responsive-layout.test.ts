import { SELF } from "./harness.js";
import { beforeAll, describe, expect, it } from "vitest";
import { initDb } from "./helpers.js";

/**
 * The stylesheet is asserted through the exact bytes the browser receives from
 * the static asset route (as in test/dark-mode.test.ts). Importing
 * `public/styles.css?raw` resolves to an empty module under the Cloudflare
 * vitest plugin, which would make every assertion below vacuous.
 */
let styles = "";

beforeAll(async () => {
	await initDb();
	const res = await SELF.fetch("http://example.com/static/styles.css");
	expect(res.status).toBe(200);
	styles = await res.text();
});

/** The declaration body of the first rule whose selector matches exactly. */
function ruleBody(selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return styles.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

/** Index of the first rule whose selector matches exactly. */
function firstRuleIndex(selector: string): number {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return styles.search(new RegExp(`${escaped}\\s*\\{`));
}

/** The body of an `@media <query>` block, matched with balanced braces. */
function mediaBlock(query: string): string {
	const start = styles.indexOf(`@media ${query}`);
	if (start === -1) return "";
	const open = styles.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < styles.length; i += 1) {
		if (styles[i] === "{") depth += 1;
		else if (styles[i] === "}") {
			depth -= 1;
			if (depth === 0) return styles.slice(open + 1, i);
		}
	}
	return "";
}

describe("responsive layout contracts", () => {
	it("loads a non-vacuous stylesheet and keeps the theme sizing tokens", () => {
		expect(styles.length).toBeGreaterThan(5000);
		expect(styles).toMatch(/--target-size:\s*24px/);
		expect(styles).toMatch(/@media \(pointer: coarse\)/);
		expect(styles).toMatch(/--target-size:\s*44px/);
	});

	it("bounds the visually hidden payer radios to 1px", () => {
		const body = ruleBody(".payer input");
		expect(body).not.toBe("");
		// Still an invisible, absolutely positioned control — not display:none.
		expect(body).toMatch(/position:\s*absolute/);
		expect(body).toMatch(/opacity:\s*0/);
		expect(body).not.toMatch(/display:\s*none/);
		// No longer inherits the full-width text-input sizing from `.field input`.
		expect(body).toMatch(/inline-size:\s*1px/);
		expect(body).toMatch(/block-size:\s*1px/);
		expect(body).toMatch(/min-inline-size:\s*0/);
		expect(body).toMatch(/min-block-size:\s*0/);
		expect(body).toMatch(/padding:\s*0/);
		expect(body).toMatch(/margin:\s*0/);
	});

	it("shows a visible focus ring on the payer label", () => {
		const body = ruleBody(".payer label:has(input:focus-visible)");
		expect(body).not.toBe("");
		expect(body).toMatch(/outline:\s*2px solid var\(--accent\)/);
		expect(body).toMatch(/outline-offset:\s*2px/);
	});

	it("scales both wordmarks by exactly 1.25", () => {
		expect(ruleBody(".wordmark")).toMatch(
			/font-size:\s*clamp\(2\.25rem,\s*1\.8rem \+ 2\.25vw,\s*2\.625rem\)/,
		);
		expect(ruleBody(".login .brand .wordmark")).toMatch(
			/font-size:\s*clamp\(3\.75rem,\s*3rem \+ 3\.75vw,\s*4\.5rem\)/,
		);
		// The sidebar brand is an <a>: `.sidebar a` menu sizing would override
		// the base `.wordmark` size without this more specific rule.
		expect(ruleBody(".sidebar .wordmark")).toMatch(
			/font-size:\s*clamp\(2\.25rem,\s*1\.8rem \+ 2\.25vw,\s*2\.625rem\)/,
		);
	});

	it("compacts the narrow-screen pill without hiding anything", () => {
		const narrow = mediaBlock("(max-width: 35rem)");
		expect(narrow).not.toBe("");
		expect(narrow).not.toMatch(/display:\s*none/);
		expect(narrow).not.toMatch(/overflow(-x)?:\s*(hidden|clip)/);
		expect(narrow).not.toMatch(/flex-wrap|column-reverse/);
		expect(narrow).toMatch(/\.bottombar\s*\{[^}]*padding-inline:\s*0\.25rem/);
		expect(narrow).toMatch(/\.bottombar \.pill\s*\{[^}]*gap:\s*0\.125rem/);
		expect(narrow).toMatch(/\.bottombar \.pill\s*\{[^}]*padding:\s*0\.25rem/);
		expect(narrow).toMatch(/\.bottombar \.pill\s*\{[^}]*max-inline-size:\s*100%/);
		expect(narrow).toMatch(/\.bottombar a\s*\{[^}]*padding:\s*0\.625rem 0\.5rem/);
		expect(narrow).toMatch(/\.bottombar a\s*\{[^}]*font-size:\s*0\.8125rem/);
		expect(narrow).toMatch(/white-space:\s*nowrap/);
	});

	it("keeps the pill destinations on one row, hiding nothing", () => {
		// With four destinations the pill fits one row at every supported width,
		// so there is no narrowest-screen grid override.
		expect(mediaBlock("(max-width: 23rem)")).toBe("");
		expect(styles).not.toMatch(/grid-template-columns:\s*repeat\(4,/);
	});

	it("keeps the fab and the coarse-pointer target size intact", () => {
		const narrow = mediaBlock("(max-width: 35rem)");
		expect(narrow).not.toMatch(/\.fab/);
		// Base fab dimensions are untouched by the narrow override.
		expect(ruleBody(".bottombar .fab")).toMatch(/inline-size:\s*3\.25rem/);
		expect(ruleBody(".bottombar .fab")).toMatch(/block-size:\s*3\.25rem/);
	});

	it("anchors the theme toggle to the bottom without CSS reordering", () => {
		// The brand now sits naturally at the top; the toggle carries the auto
		// top margin that pushes it to the bottom of the rail.
		expect(ruleBody(".sidebar .brand")).not.toMatch(/margin-block-start:\s*auto/);
		expect(ruleBody(".theme-toggle")).toMatch(/margin-block-start:\s*auto/);
		expect(styles).not.toMatch(/column-reverse/);
		// No `order` property on the interactive nav rules.
		expect(ruleBody(".sidebar .brand")).not.toMatch(/(^|;)\s*order:/);
		expect(ruleBody(".sidebar ul")).not.toMatch(/(^|;)\s*order:/);
		expect(ruleBody(".theme-toggle")).not.toMatch(/(^|;)\s*order:/);
	});

	it("renders the theme toggle as a round, icon-sized control", () => {
		const body = ruleBody(".theme-toggle");
		expect(body).not.toBe("");
		expect(body).toMatch(/border-radius:\s*50%/);
		// Equal width and height, at least the 44px coarse-pointer target.
		expect(body).toMatch(/inline-size:\s*2\.75rem/);
		expect(body).toMatch(/block-size:\s*2\.75rem/);
	});
});

describe("mobile layout integrity (MIL-232, MIL-233)", () => {
	it("resets the intrinsic width of native date inputs (MIL-232)", () => {
		// iOS Safari's date control keeps a min-content width wider than the
		// phone column; without this reset it escapes the form column. Asserted
		// on the shared rule, so it covers the Add form and the analytics export.
		const body = ruleBody('input[type="date"]');
		expect(body).not.toBe("");
		expect(body).toMatch(/min-inline-size:\s*0/);
	});

	it("caps the field track so no control can widen it (MIL-232)", () => {
		// Resetting the input's own min size was not enough: `.field` is a grid
		// whose implicit `auto` track grows to the widest child, so the native
		// date control still escaped the column on iOS. minmax(0, 1fr) pins the
		// track to the form column at every width, whatever a control's
		// intrinsic width happens to be.
		const body = ruleBody(".field");
		expect(body).not.toBe("");
		expect(body).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
	});

	it("gives the dashboard regions a base grid and gap below the desktop breakpoint (MIL-233)", () => {
		const desktop = styles.indexOf("@media (min-width: 64rem)");
		expect(desktop).toBeGreaterThan(-1);
		for (const selector of [".dash-grid", ".dash-hero", ".dash-side", ".dash-full"]) {
			const body = ruleBody(selector);
			expect(body, selector).toMatch(/display:\s*grid/);
			expect(body, selector).toMatch(/gap:\s*1rem/);
			expect(body, selector).toMatch(/align-content:\s*start/);
			expect(firstRuleIndex(selector), `${selector} must be defined outside the desktop block`).toBeLessThan(desktop);
		}
	});

	it("gives the analytics grid a base grid and gap below the desktop breakpoint (MIL-233)", () => {
		const desktop = styles.indexOf("@media (min-width: 64rem)");
		const body = ruleBody(".analytics-grid");
		expect(body).not.toBe("");
		expect(body).toMatch(/display:\s*grid/);
		expect(body).toMatch(/gap:\s*1rem/);
		expect(firstRuleIndex(".analytics-grid")).toBeLessThan(desktop);
	});

	it("keeps the desktop column templates and grid areas in the 64rem block", () => {
		const desktop = mediaBlock("(min-width: 64rem)");
		expect(desktop).toMatch(/grid-template-areas/);
		expect(desktop).toMatch(/grid-template-columns:\s*3fr 2fr/);
		expect(desktop).toMatch(/grid-area:\s*hero/);
		expect(desktop).toMatch(/grid-area:\s*side/);
		expect(desktop).toMatch(/grid-area:\s*full/);
		expect(desktop).toMatch(/grid-area:\s*trend/);
	});
});

describe("phone-width header and export form fit (MIL-236)", () => {
	it("lets the analytics export controls wrap instead of widening the page", () => {
		// The From/To date inputs and the download button sat on one unbreakable
		// flex row, so their min-content grew the whole app column past the
		// viewport and the top bar stretched with it.
		const body = ruleBody(".year-form");
		expect(body).not.toBe("");
		expect(body).toMatch(/flex-wrap:\s*wrap/);
	});

	it("keeps the top-bar action at its natural width", () => {
		const body = ruleBody(".topbar form");
		expect(body).not.toBe("");
		expect(body).toMatch(/flex:\s*none/);
	});

	it("scales a long page title to a single line on a phone", () => {
		const narrow = mediaBlock("(max-width: 30rem)");
		expect(narrow).not.toBe("");
		expect(narrow).toMatch(/\.topbar \.wordmark-long\s*\{[^}]*font-size:\s*clamp\(/);
		expect(narrow).toMatch(/\.topbar \.wordmark-long\s*\{[^}]*white-space:\s*nowrap/);
	});

	it("does not use the narrow header block to hide overflow", () => {
		const narrow = mediaBlock("(max-width: 30rem)");
		expect(narrow).not.toMatch(/overflow(-x)?:\s*(hidden|clip)/);
	});
});

describe("form field spacing (MIL-232)", () => {
	it("gives the form field column and the aside the base 1rem gap", () => {
		// `.form-grid` and `.form-fields` were only styled inside the 64rem
		// block, so on a phone every field touched the next and the date
		// input's shadow painted over the preview below it.
		const desktop = styles.indexOf("@media (min-width: 64rem)");
		expect(desktop).toBeGreaterThan(-1);
		for (const selector of [".form-grid", ".form-fields"]) {
			const body = ruleBody(selector);
			expect(body, selector).toMatch(/display:\s*grid/);
			expect(body, selector).toMatch(/gap:\s*1rem/);
			expect(firstRuleIndex(selector), `${selector} must be defined outside the desktop block`).toBeLessThan(desktop);
		}
	});
});

describe("phone touch targets (MIL-154)", () => {
	it("styles the export date inputs like the year select", () => {
		// `.year-form` styled only the select, so the From/To date inputs stayed
		// native boxes: ~22px tall and square, under the 44px coarse target.
		const body = ruleBody(".year-form input");
		expect(body).not.toBe("");
		expect(body).toMatch(/min-block-size:\s*var\(--target-size\)/);
		expect(body).toMatch(/border-radius:\s*var\(--radius-s\)/);
	});

	it("gives each settings card action link a full-height tap target", () => {
		const body = ruleBody(".settings-card > a");
		expect(body).not.toBe("");
		expect(body).toMatch(/display:\s*flex/);
		expect(body).toMatch(/min-block-size:\s*var\(--target-size\)/);
	});
});
