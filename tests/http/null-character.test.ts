import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  parseJsonBody,
  parseRequest,
  RequestValidationError,
} from "../../src/http/management-route";

const Product = z.object({ name: z.string(), options: z.array(z.object({ value: z.string() })) });

function issues(work: () => unknown) {
  try {
    work();
  } catch (error) {
    if (error instanceof RequestValidationError) return error.issues;
    throw error;
  }
  return null;
}

describe("the NUL character, which PostgreSQL text cannot hold", () => {
  it("is refused with the place it was found", () => {
    expect(issues(() => parseRequest(Product, { name: "T\u0000ee", options: [] }))).toMatchObject([
      { path: ["name"] },
    ]);
    expect(
      issues(() => parseRequest(Product, { name: "Tee", options: [{ value: "S\u0000" }] })),
    ).toMatchObject([{ path: ["options", 0, "value"] }]);
    expect(issues(() => parseRequest(z.unknown(), { "a\u0000": 1 }))).toMatchObject([{ path: [] }]);
  });

  it("is refused in a JSON body", async () => {
    const request = new Request("http://test/", {
      method: "POST",
      body: '{"name":"T\\u0000ee","options":[]}',
    });
    await expect(parseJsonBody(request, Product)).rejects.toBeInstanceOf(RequestValidationError);
  });

  it("leaves every other text alone", () => {
    const body = { name: "قميص أبيض 👕\n\tnew", options: [{ value: "L" }] };
    expect(parseRequest(Product, body)).toEqual(body);
  });
});
