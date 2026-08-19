import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseBody } from "@/server/http/validate";

const schema = z.object({ email: z.string() }).strict();

function jsonRequest(body: string): Request {
  return new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

describe("parseBody", () => {
  it("aceita corpo válido", async () => {
    const parsed = await parseBody(jsonRequest('{"email":"a@b.com"}'), schema);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.email).toBe("a@b.com");
  });

  it("rejeita JSON malformado com 400", async () => {
    const parsed = await parseBody(jsonRequest("{não é json"), schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.status).toBe(400);
  });

  it("rejeita corpo que falha no schema com 422", async () => {
    const parsed = await parseBody(jsonRequest('{"email":"a","extra":1}'), schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.status).toBe(422);
  });

  it("rejeita corpo acima do teto (Content-Length) com 413 — sem parsear", async () => {
    // Content-Length declarado acima de 16 KiB: rejeita ANTES de tocar o corpo.
    // (Um Request sintético não popula content-length sozinho, então declaramos.)
    let jsonCalled = false;
    const req = {
      headers: new Headers({ "content-length": String(20 * 1024) }),
      json: async () => {
        jsonCalled = true;
        return {};
      },
    } as unknown as Request;

    const parsed = await parseBody(req, schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.status).toBe(413);
    expect(jsonCalled).toBe(false); // não parseou
  });
});
