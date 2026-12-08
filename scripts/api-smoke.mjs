// Regression check for the Labify REST API.
// The browser client sends camelCase bodies (startingDate, designId, …);
// the server must persist them. Run with: npm run verify:api
const BASE = process.env.API_URL || "http://localhost:3000";
const STAMP = Date.now().toString(36);
const EXP_ID = `EXP-SMOKE-${STAMP}`;
const MAT_CODE = `MAT-SMOKE-${STAMP}`;

let failures = 0;

function check(label, cond, extra) {
  if (cond) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${extra ? ` — ${extra}` : ""}`);
  }
}

async function req(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function main() {
  console.log(`Checking ${BASE}`);

  const created = await req("POST", "/api/experiments", {
    id: EXP_ID,
    name: "API smoke experiment",
    designId: "",
    startingDate: "2026-01-01",
    endingDate: "2026-01-02",
    materials: [{ materialCode: "M-001", quantityNeeded: 2, unit: "mL" }],
    instruments: [{ instrumentCode: "I-001", quantityNeeded: 1 }],
    steps: [{ id: "s1", description: "step", completed: false, actualImages: [] }],
    docLinks: [],
    attachments: [],
  });
  check("POST camelCase experiment returns 201", created.status === 201, JSON.stringify(created.body));

  const fetched = await req("GET", `/api/experiments/${EXP_ID}`);
  check("experiment is stored", fetched.status === 200 && fetched.body?.id === EXP_ID);
  check("startingDate persisted", fetched.body?.starting_date === "2026-01-01", JSON.stringify(fetched.body?.starting_date));
  check("designId persisted", fetched.body?.design_id === "");
  check("materials persisted", Array.isArray(fetched.body?.materials) && fetched.body.materials.length === 1);
  check("steps persisted", Array.isArray(fetched.body?.steps) && fetched.body.steps.length === 1);

  const patched = await req("PATCH", `/api/experiments/${EXP_ID}`, { name: "API smoke experiment edited" });
  check("PATCH partial update returns 200", patched.status === 200, JSON.stringify(patched.body));
  const afterPatch = await req("GET", `/api/experiments/${EXP_ID}`);
  check("PATCH kept dates", afterPatch.body?.starting_date === "2026-01-01" && afterPatch.body?.ending_date === "2026-01-02", JSON.stringify(afterPatch.body));
  check("PATCH applied name", afterPatch.body?.name === "API smoke experiment edited");

  const mat = await req("POST", "/api/materials", {
    code: MAT_CODE,
    name: "API smoke material",
    supplierId: "S1",
    link: "",
    price: 1,
    consumable: true,
    unit: "g",
    attachments: [],
  });
  check("POST camelCase material returns 201", mat.status === 201, JSON.stringify(mat.body));

  const backup = await req("GET", "/api/backup");
  check("backup includes experiment", backup.status === 200 && (backup.body?.experiments ?? []).some((e) => e.id === EXP_ID));
  check("backup returns parsed experiment data", backup.status === 200 && Array.isArray(backup.body?.experiments));

  const delExp = await req("DELETE", `/api/experiments/${EXP_ID}`);
  const delMat = await req("DELETE", `/api/materials/${MAT_CODE}`);
  check("cleanup", delExp.status === 200 && delMat.status === 200);

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Smoke test crashed:", e);
  process.exit(1);
});
