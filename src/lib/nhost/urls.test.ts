import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { nhostOrigin, nhostPortSuffix, nhostUrl, optionalNhostUrl } from "./urls.ts";

const saved = {
  subdomain: process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN,
  region: process.env.NEXT_PUBLIC_NHOST_REGION,
};

function setEnv(subdomain: string | undefined, region: string | undefined) {
  if (subdomain === undefined) delete process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN;
  else process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN = subdomain;
  if (region === undefined) delete process.env.NEXT_PUBLIC_NHOST_REGION;
  else process.env.NEXT_PUBLIC_NHOST_REGION = region;
}

describe("nhostUrl", () => {
  afterEach(() => setEnv(saved.subdomain, saved.region));

  it("builds the service URL from the project", () => {
    setEnv("abcd", "eu-central-1");
    assert.equal(nhostUrl("functions"), "https://abcd.functions.eu-central-1.nhost.run/v1");
    assert.equal(nhostUrl("storage"), "https://abcd.storage.eu-central-1.nhost.run/v1");
    assert.equal(optionalNhostUrl("graphql"), "https://abcd.graphql.eu-central-1.nhost.run/v1");
  });

  it("throws instead of calling https://undefined… when the project is missing", () => {
    for (const [subdomain, region] of [
      [undefined, "eu-central-1"],
      ["abcd", undefined],
      ["", ""],
      ["  ", "eu-central-1"],
    ] as const) {
      setEnv(subdomain, region);
      assert.throws(() => nhostUrl("functions"), /NEXT_PUBLIC_NHOST_SUBDOMAIN and NEXT_PUBLIC_NHOST_REGION/);
      assert.equal(optionalNhostUrl("storage"), null);
    }
  });
});

describe("NEXT_PUBLIC_NHOST_PORT", () => {
  const savedPort = process.env.NEXT_PUBLIC_NHOST_PORT;
  afterEach(() => {
    setEnv(saved.subdomain, saved.region);
    if (savedPort === undefined) delete process.env.NEXT_PUBLIC_NHOST_PORT;
    else process.env.NEXT_PUBLIC_NHOST_PORT = savedPort;
  });

  it("adds the port of a local stack slot", () => {
    setEnv("local", "local");
    process.env.NEXT_PUBLIC_NHOST_PORT = "8443";
    assert.equal(nhostUrl("graphql"), "https://local.graphql.local.nhost.run:8443/v1");
    assert.equal(nhostOrigin("local", "local", "auth", "9443"), "https://local.auth.local.nhost.run:9443");
  });

  it("adds nothing when unset, empty or not a port", () => {
    setEnv("abcd", "eu-central-1");
    for (const port of [undefined, "", " ", "84a3", "8443/evil", "123456"]) {
      if (port === undefined) delete process.env.NEXT_PUBLIC_NHOST_PORT;
      else process.env.NEXT_PUBLIC_NHOST_PORT = port;
      assert.equal(nhostUrl("auth"), "https://abcd.auth.eu-central-1.nhost.run/v1");
      assert.equal(nhostPortSuffix(port), "");
    }
  });
});
