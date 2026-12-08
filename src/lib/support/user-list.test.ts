import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_USER_LIST_PARAMS,
  buildUserListOrderBy,
  buildUserListWhere,
  clampPage,
  escapeLike,
  parseUserListParams,
  rangeLabel,
  serializeUserListParams,
  totalPages,
} from "./user-list.ts";

const parse = (qs: string) => parseUserListParams(new URLSearchParams(qs));
const withParams = (over: Partial<typeof DEFAULT_USER_LIST_PARAMS>) => ({
  ...DEFAULT_USER_LIST_PARAMS,
  ...over,
});

describe("parseUserListParams", () => {
  it("defaults on an empty URL", () => {
    assert.deepEqual(parse(""), DEFAULT_USER_LIST_PARAMS);
  });

  it("reads every parameter", () => {
    assert.deepEqual(
      parse("q=%20ana%20&plan=Premium&verified=yes&disabled=no&role=staff&sort=lastSeen&dir=asc&page=3&size=50"),
      {
        q: "ana",
        plan: "premium",
        verified: "yes",
        disabled: "no",
        role: "staff",
        sort: "lastSeen",
        dir: "asc",
        page: 3,
        size: 50,
      },
    );
  });

  it("falls back on invalid values", () => {
    const p = parse("plan=a%20b&verified=maybe&sort=password&dir=up&page=-2&size=7");
    assert.equal(p.plan, "");
    assert.equal(p.verified, "");
    assert.equal(p.sort, "created");
    assert.equal(p.dir, "desc");
    assert.equal(p.page, 1);
    assert.equal(p.size, 25);
    assert.equal(parse("page=2.5").page, 1);
    assert.equal(parse("page=abc").page, 1);
  });

  it("sorts email ascending by default", () => {
    assert.equal(parse("sort=email").dir, "asc");
    assert.equal(parse("sort=email&dir=desc").dir, "desc");
  });
});

describe("serializeUserListParams", () => {
  it("leaves out the defaults", () => {
    assert.equal(serializeUserListParams(DEFAULT_USER_LIST_PARAMS), "");
    assert.equal(serializeUserListParams(withParams({ sort: "email", dir: "asc" })), "sort=email");
  });

  it("round-trips", () => {
    const state = withParams({
      q: "a&b=c",
      plan: "free",
      verified: "no",
      disabled: "yes",
      role: "lab",
      sort: "email",
      dir: "desc",
      page: 4,
      size: 100,
    });
    assert.deepEqual(parse(serializeUserListParams(state)), state);
  });
});

describe("buildUserListWhere", () => {
  it("is empty without filters", () => {
    assert.deepEqual(buildUserListWhere(DEFAULT_USER_LIST_PARAMS), {});
  });

  it("matches email, username and display name from one character", () => {
    assert.deepEqual(buildUserListWhere(withParams({ q: "a" })), {
      _and: [
        {
          _or: [
            { user: { email: { _ilike: "%a%" } } },
            { username: { _ilike: "%a%" } },
            { display_name: { _ilike: "%a%" } },
          ],
        },
      ],
    });
  });

  it("drops the @ and escapes wildcards", () => {
    const where = buildUserListWhere(withParams({ q: "@a_b%" })) as {
      _and: [{ _or: [{ user: { email: { _ilike: string } } }] }];
    };
    assert.equal(where._and[0]._or[0].user.email._ilike, "%a\\_b\\%%");
    assert.equal(escapeLike("\\"), "\\\\");
  });

  it("ignores a lone @", () => {
    assert.deepEqual(buildUserListWhere(withParams({ q: "@" })), {});
  });

  it("opens an exact UUID", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    assert.deepEqual(buildUserListWhere(withParams({ q: id.toUpperCase() })), {
      _and: [{ id: { _eq: id } }],
    });
  });

  it("combines the filters", () => {
    assert.deepEqual(
      buildUserListWhere(withParams({ plan: "premium", verified: "no", disabled: "yes", role: "staff" })),
      {
        _and: [
          { effective_subscription_tier: { _eq: "premium" } },
          { user: { emailVerified: { _eq: false } } },
          { user: { disabled: { _eq: true } } },
          {
            user: {
              _or: [{ defaultRole: { _eq: "staff" } }, { roles: { role: { _eq: "staff" } } }],
            },
          },
        ],
      },
    );
  });
});

describe("buildUserListOrderBy", () => {
  it("orders by sign-up date and breaks ties on id", () => {
    assert.deepEqual(buildUserListOrderBy({ sort: "created", dir: "desc" }), [
      { user: { createdAt: "desc" } },
      { id: "asc" },
    ]);
  });

  it("puts accounts that never signed in last", () => {
    assert.deepEqual(buildUserListOrderBy({ sort: "lastSeen", dir: "desc" })[0], {
      user: { lastSeen: "desc_nulls_last" },
    });
    assert.deepEqual(buildUserListOrderBy({ sort: "lastSeen", dir: "asc" })[0], {
      user: { lastSeen: "asc_nulls_last" },
    });
  });

  it("orders by email", () => {
    assert.deepEqual(buildUserListOrderBy({ sort: "email", dir: "asc" })[0], {
      user: { email: "asc" },
    });
  });
});

describe("pagination", () => {
  it("counts pages, at least one", () => {
    assert.equal(totalPages(0, 25), 1);
    assert.equal(totalPages(25, 25), 1);
    assert.equal(totalPages(26, 25), 2);
  });

  it("clamps the page", () => {
    assert.equal(clampPage(9, 51, 25), 3);
    assert.equal(clampPage(0, 51, 25), 1);
  });

  it("labels the range", () => {
    assert.equal(rangeLabel(1, 25, 0), "0 users");
    assert.equal(rangeLabel(2, 25, 51), "26-50 of 51");
    assert.equal(rangeLabel(3, 25, 51), "51-51 of 51");
  });
});
