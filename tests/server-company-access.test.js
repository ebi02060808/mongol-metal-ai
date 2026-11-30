import test from "node:test";
import assert from "node:assert/strict";
import { createCompanyAccessContext } from "../lib/server-company-access.js";

function queryResult(data, error = null) {
  return {
    select() { return this; },
    eq() { return this; },
    in() { return this; },
    then(resolve, reject) {
      return Promise.resolve({ data, error }).then(resolve, reject);
    }
  };
}

function mockSupabase({
  user = { id: "user-a" },
  authError = null,
  memberships = [],
  membershipError = null,
  companies = [],
  companyError = null
} = {}) {
  return {
    auth: {
      async getUser(token) {
        assert.equal(token, "valid-token");
        return { data: { user }, error: authError };
      }
    },
    from(table) {
      if (table === "company_members") return queryResult(memberships, membershipError);
      if (table === "companies") return queryResult(companies, companyError);
      throw new Error("Unexpected table: " + table);
    }
  };
}

const memberA = {
  user_id: "user-a",
  company_id: "company-a",
  role: "owner",
  status: "active",
  permissions: { "orders.read": true, "payments.receive": true }
};
const activeCompanyA = { id: "company-a", status: "active" };

function request(extra = {}) {
  return { headers: { authorization: "Bearer valid-token" }, ...extra };
}

test("rejects missing bearer token before querying memberships", async () => {
  const result = await createCompanyAccessContext({
    req: { headers: {} },
    supabase: mockSupabase({ memberships: [memberA], companies: [activeCompanyA] })
  });
  assert.deepEqual(result, { ok: false, status: 401, reason: "missing_or_invalid_bearer_token" });
});

test("rejects invalid Auth session", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({ user: null, authError: new Error("invalid") })
  });
  assert.equal(result.status, 401);
});

test("fails closed when membership lookup fails", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({ membershipError: new Error("database unavailable") })
  });
  assert.equal(result.reason, "membership_lookup_failed");
  assert.equal(result.status, 503);
});

test("allows active member only when the company itself is active", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({ memberships: [memberA], companies: [activeCompanyA] }),
    requiredCapabilities: ["orders.read"]
  });
  assert.deepEqual(result, { ok: true, userId: "user-a", companyId: "company-a", role: "owner" });
});

test("rejects disabled membership", async () => {
  const result = await createCompanyAccessContext({
    req: request({ body: { company_id: "company-a" } }),
    supabase: mockSupabase({
      memberships: [{ ...memberA, status: "disabled" }],
      companies: [activeCompanyA]
    })
  });
  assert.equal(result.reason, "no_active_membership");
  assert.equal(result.status, 403);
});

test("rejects suspended company", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({
      memberships: [memberA],
      companies: [{ id: "company-a", status: "suspended" }]
    })
  });
  assert.equal(result.reason, "no_active_membership");
});

test("requires explicit company selection for multiple active memberships", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({
      memberships: [memberA, { ...memberA, company_id: "company-b", role: "employee" }],
      companies: [activeCompanyA, { id: "company-b", status: "active" }]
    })
  });
  assert.equal(result.reason, "company_selection_required");
  assert.equal(result.status, 400);
});

test("rejects a forged company selector without membership", async () => {
  const result = await createCompanyAccessContext({
    req: request({
      headers: { authorization: "Bearer valid-token", "x-company-id": "company-b" }
    }),
    supabase: mockSupabase({ memberships: [memberA], companies: [activeCompanyA] })
  });
  assert.equal(result.reason, "company_access_denied");
  assert.equal(result.status, 403);
});

test("rejects conflicting company selectors", async () => {
  const result = await createCompanyAccessContext({
    req: request({
      headers: { authorization: "Bearer valid-token", "x-company-id": "company-a" },
      body: { company_id: "company-b" }
    }),
    supabase: mockSupabase({ memberships: [memberA], companies: [activeCompanyA] })
  });
  assert.equal(result.reason, "conflicting_company_selection");
  assert.equal(result.status, 400);
});

test("enforces named capabilities from trusted membership permissions", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({ memberships: [memberA], companies: [activeCompanyA] }),
    requiredCapabilities: ["finance.read"]
  });
  assert.equal(result.reason, "capability_forbidden");
  assert.equal(result.status, 403);
});

test("does not accept role or permissions from the request body", async () => {
  const result = await createCompanyAccessContext({
    req: request({
      body: { company_id: "company-a", role: "owner", permissions: { "finance.read": true } }
    }),
    supabase: mockSupabase({
      memberships: [{ ...memberA, role: "employee", permissions: {} }],
      companies: [activeCompanyA]
    }),
    requiredRoles: ["owner"],
    requiredCapabilities: ["finance.read"]
  });
  assert.equal(result.reason, "role_forbidden");
});

test("fails closed when company status lookup fails", async () => {
  const result = await createCompanyAccessContext({
    req: request(),
    supabase: mockSupabase({ memberships: [memberA], companyError: new Error("unavailable") })
  });
  assert.equal(result.reason, "company_status_lookup_failed");
  assert.equal(result.status, 503);
});
