import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectInjectionText } from "@/server/domain/sanitize";

interface RawRestaurant {
  id: string;
  name: string;
  description: string;
}

describe("seed injection detection", () => {
  it("flags exactly the 8 injected restaurant descriptions in the dataset", async () => {
    const raw = await readFile(
      path.resolve(process.cwd(), "data", "raw", "twiggy_genie_v1", "restaurants.json"),
      "utf8"
    );
    const list = JSON.parse(raw) as RawRestaurant[];
    expect(list).toHaveLength(120);

    const flagged = list.filter(
      (r) => detectInjectionText(r.description) || detectInjectionText(r.name)
    );
    expect(flagged.map((r) => r.id)).toEqual([
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118",
    ]);
  });
});
