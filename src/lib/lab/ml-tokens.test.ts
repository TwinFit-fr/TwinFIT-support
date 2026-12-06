import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ML_TOKEN_NOTE_MAX,
  createMlTokenSchema,
  expiresAtInDays,
  expiresAtOnDate,
  expiryDateBounds,
  expiryError,
  mlTokenErrorMessage,
  mlTokenIdSchema,
  mlTokenStatus,
  resolveExpiresAt,
} from "./ml-tokens.ts";

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

describe("expiryError", () => {
  it("accepts 5 minutes to 365 days ahead", () => {
    assert.equal(expiryError(new Date(NOW + 5 * 60 * 1000).toISOString(), NOW), null);
    assert.equal(expiryError(expiresAtInDays(90, NOW), NOW), null);
    assert.equal(expiryError(expiresAtInDays(365, NOW), NOW), null);
  });
  it("refuses the past, under 5 minutes, over 365 days and non-dates", () => {
    assert.match(expiryError(new Date(NOW - 1).toISOString(), NOW) ?? "", /5 minutes/);
    assert.match(expiryError(new Date(NOW + 4 * 60 * 1000).toISOString(), NOW) ?? "", /5 minutes/);
    assert.match(expiryError(new Date(NOW + 365 * DAY + 1).toISOString(), NOW) ?? "", /365 days/);
    assert.match(expiryError("not a date", NOW) ?? "", /expiry date/);
  });
});

describe("expiresAtInDays", () => {
  it("keeps 365 days a minute under the limit", () => {
    assert.equal(Date.parse(expiresAtInDays(365, NOW)), NOW + 365 * DAY - 60 * 1000);
    assert.equal(Date.parse(expiresAtInDays(30, NOW)), NOW + 30 * DAY);
  });
  it("is accepted by a Function whose clock is behind", () => {
    // The admin's clock runs 30 s ahead of the Function's.
    assert.equal(expiryError(expiresAtInDays(365, NOW + 30 * 1000), NOW), null);
  });
});

describe("resolveExpiresAt", () => {
  it("counts days from the server's clock", () => {
    assert.equal(resolveExpiresAt({ days: 365 }, NOW), expiresAtInDays(365, NOW));
    assert.equal(expiryError(resolveExpiresAt({ days: 365 }, NOW), NOW + 5 * 1000), null);
  });
  it("keeps a browser expiry under the limit of the server's clock", () => {
    // Picked on the last day allowed by a browser whose clock runs 10 minutes ahead.
    const browserNow = NOW + 10 * 60 * 1000;
    const picked = expiresAtOnDate(expiryDateBounds(browserNow).max, browserNow);
    assert.ok(picked);
    assert.equal(expiryError(resolveExpiresAt({ expiresAt: picked }, NOW), NOW), null);
    const sooner = expiresAtInDays(30, NOW);
    assert.equal(resolveExpiresAt({ expiresAt: sooner }, NOW), sooner);
  });
  it("throws a plain error when neither is given", () => {
    assert.throws(() => resolveExpiresAt({}, NOW), /expiresAt or days is required/);
  });
});

describe("expiresAtOnDate", () => {
  it("is the end of the picked local day", () => {
    const iso = expiresAtOnDate("2027-01-15", NOW);
    assert.ok(iso);
    const date = new Date(iso);
    assert.equal(date.getFullYear(), 2027);
    assert.equal(date.getMonth(), 0);
    assert.equal(date.getDate(), 15);
    assert.equal(date.getHours(), 23);
    assert.equal(date.getMinutes(), 59);
  });
  it("stays within 365 days on the last day the picker offers", () => {
    const iso = expiresAtOnDate(expiryDateBounds(NOW).max, NOW);
    assert.ok(iso);
    assert.equal(expiryError(iso, NOW), null);
  });
  it("refuses text that is not a date", () => {
    assert.equal(expiresAtOnDate("", NOW), null);
    assert.equal(expiresAtOnDate("2027-02-30", NOW), null);
    assert.equal(expiresAtOnDate("15/01/2027", NOW), null);
  });
});

describe("mlTokenStatus", () => {
  it("flags expired and soon-to-expire tokens", () => {
    assert.equal(mlTokenStatus({ expired: true, expiresAt: expiresAtInDays(30, NOW) }, NOW), "expired");
    assert.equal(mlTokenStatus({ expired: false, expiresAt: new Date(NOW - 1).toISOString() }, NOW), "expired");
    assert.equal(mlTokenStatus({ expired: false, expiresAt: expiresAtInDays(3, NOW) }, NOW), "expiring");
    assert.equal(mlTokenStatus({ expired: false, expiresAt: expiresAtInDays(30, NOW) }, NOW), "active");
  });
});

describe("createMlTokenSchema", () => {
  it("takes days or an ISO expiry, and an optional trimmed note", () => {
    const expiresAt = expiresAtInDays(30, NOW);
    assert.deepEqual(createMlTokenSchema.parse({ expiresAt, note: "  cluster  " }), { expiresAt, note: "cluster" });
    assert.deepEqual(createMlTokenSchema.parse({ expiresAt, extra: 1 }), { expiresAt });
    assert.deepEqual(createMlTokenSchema.parse({ days: 365 }), { days: 365 });
  });
  it("refuses no expiry, both, days out of range and a long note", () => {
    assert.equal(createMlTokenSchema.safeParse({}).success, false);
    assert.equal(createMlTokenSchema.safeParse({ expiresAt: "tomorrow" }).success, false);
    assert.equal(createMlTokenSchema.safeParse({ days: 30, expiresAt: expiresAtInDays(30, NOW) }).success, false);
    for (const days of [0, 366, 1.5, "30"]) {
      assert.equal(createMlTokenSchema.safeParse({ days }).success, false, String(days));
    }
    const note = "x".repeat(ML_TOKEN_NOTE_MAX + 1);
    assert.equal(createMlTokenSchema.safeParse({ expiresAt: expiresAtInDays(1, NOW), note }).success, false);
  });
});

describe("mlTokenIdSchema", () => {
  it("takes a uuid only", () => {
    assert.equal(mlTokenIdSchema.safeParse("30c388c2-eaef-48eb-b0c1-b4a1aa5e9d59").success, true);
    assert.equal(mlTokenIdSchema.safeParse("abc").success, false);
  });
});

describe("mlTokenErrorMessage", () => {
  it("names the contract errors", () => {
    assert.match(
      mlTokenErrorMessage("create", 409, {
        success: false,
        error: "The service account id is taken",
        code: "ml_service_account_conflict",
      }),
      /no token was created/,
    );
    assert.match(
      mlTokenErrorMessage("revoke", 404, {
        success: false,
        error: "No ML access token has that id.",
        code: "ml_token_not_found",
      }),
      /no token with this id/,
    );
    assert.match(mlTokenErrorMessage("list", 403, null), /Only an admin/);
    assert.match(mlTokenErrorMessage("create", 400, { success: false, error: "note too long" }), /note too long/);
  });
  it("reads the code, not the message", () => {
    assert.equal(mlTokenErrorMessage("create", 409, { success: false, error: "Other" }), "Conflict: Other");
    assert.equal(
      mlTokenErrorMessage("revoke", 404, { success: false, error: "Something else" }),
      "Not found: Something else",
    );
  });
  it("tells a missing Function from a missing token", () => {
    assert.match(mlTokenErrorMessage("revoke", 404, "Not Found"), /backend 2\.12\.0/);
    assert.match(mlTokenErrorMessage("list", 404, { raw: "<html>" }), /backend 2\.12\.0/);
  });
  it("falls back to the status", () => {
    assert.equal(mlTokenErrorMessage("list", 500, null), "Loading the tokens failed (500)");
  });
});
