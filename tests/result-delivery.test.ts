import { describe, expect, it, vi } from "vitest";
import { ResultDelivery, toolResult, toolResultChunk } from "../src/result-delivery.js";
import { withRequestContext } from "../src/request-context.js";

function readAll(delivery: ResultDelivery, id: string, budget: number) {
  const pieces: string[] = [];
  let offset: number | null = 0;
  do {
    const chunk = delivery.read(id, offset, budget);
    const wire = toolResultChunk(chunk);
    expect(JSON.stringify(wire).length).toBeLessThanOrEqual(budget);
    expect(JSON.parse(wire.content[0].text)).toEqual(chunk);
    if (chunk.nextOffset !== null) {
      expect(chunk.text.length).toBeGreaterThan(0);
      expect(chunk.nextOffset).toBe(offset + chunk.text.length);
    }
    pieces.push(chunk.text);
    offset = chunk.nextOffset;
  } while (offset !== null);
  return pieces;
}

describe("session result encoding", () => {
  it("fills chunks without splitting Unicode characters or cutting escaped JSON short", () => {
    const delivery = new ResultDelivery();
    try {
      const text = JSON.stringify({ data: 'plain text "quotes" \\ \n \r \u0000 😄'.repeat(400) });
      const id = delivery.publish(text, 1000, false)!.structuredContent!.resultId as string;
      for (const budget of [256, 501, 8192]) {
        const pieces = readAll(delivery, id, budget);
        expect(pieces.join("")).toBe(text);
        expect(pieces.every(piece => piece.isWellFormed())).toBe(true);
        // Apart from the last chunk, ordinary JSON should fill most of each envelope.
        for (const piece of pieces.slice(0, -1)) {
          expect(JSON.stringify(toolResultChunk({ text: piece, nextOffset: 1 })).length).toBeGreaterThan(budget - 24);
        }
      }
    } finally {
      delivery.close();
    }
  });

  it("bounds raw string chunks with controls and unpaired surrogates", () => {
    const delivery = new ResultDelivery();
    try {
      const text = '\u0000\b\f\r\n\t\u001f\ud800 lone \udfff🙂"\\'.repeat(70);
      const id = delivery.publish(text, 1000, false)!.structuredContent!.resultId as string;
      expect(readAll(delivery, id, 256).join("")).toBe(text);
    } finally {
      delivery.close();
    }
  });

  it("normalizes once and stores the same object that would be delivered inline", () => {
    const value = ["🚚".repeat(1000), undefined, NaN, { omitted: undefined, kept: true }];
    const payload = { toJSON: vi.fn(() => value) };
    const delivery = new ResultDelivery();
    try {
      const result = withRequestContext({ resultDelivery: delivery, maxResponseChars: 800 }, () => toolResult(payload));
      expect(payload.toJSON).toHaveBeenCalledTimes(1);
      const pieces = readAll(delivery, result.structuredContent!.resultId as string, 800);
      expect(pieces.join("")).toBe(JSON.stringify({ data: value }));
      const inline = withRequestContext({ maxResponseChars: 100_000 }, () => toolResult(payload));
      expect(inline.structuredContent).toEqual(JSON.parse(pieces.join("")));
    } finally {
      delivery.close();
    }
  });

  it("uses the exact full wire size when a result is near the budget", () => {
    const payload = { rows: Array(35).fill({ label: 'a "quoted" name\n', date: "2026-01-05" }) };
    const inline = withRequestContext({ maxResponseChars: 100_000 }, () => toolResult(payload));
    const size = JSON.stringify(inline).length;
    expect(withRequestContext({ maxResponseChars: size }, () => toolResult(payload))).toEqual(inline);
    const short = withRequestContext({ maxResponseChars: size - 1, resultDelivery: undefined }, () => toolResult(payload));
    expect(short.structuredContent).toMatchObject({ error: { code: "RESPONSE_TOO_LARGE", originalSize: size } });
  });
});
