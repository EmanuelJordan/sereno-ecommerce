import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "@/server/security/rate-limit";

afterEach(() => {
  vi.useRealTimers();
});

describe("rate limiter (janela fixa)", () => {
  it("permite até o limite e bloqueia em seguida", async () => {
    const rl = createRateLimiter({ name: "t", limit: 3, windowMs: 60_000 });
    expect((await rl.check("k")).ok).toBe(true); // 1
    expect((await rl.check("k")).ok).toBe(true); // 2
    const third = await rl.check("k"); // 3
    expect(third.ok).toBe(true);
    expect(third.remaining).toBe(0);
    const fourth = await rl.check("k"); // 4 → estoura
    expect(fourth.ok).toBe(false);
    expect(fourth.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("mantém contadores separados por chave", async () => {
    const rl = createRateLimiter({ name: "t2", limit: 1, windowMs: 60_000 });
    expect((await rl.check("a")).ok).toBe(true);
    expect((await rl.check("b")).ok).toBe(true);
    expect((await rl.check("a")).ok).toBe(false);
  });

  it("reset zera a contagem da chave", async () => {
    const rl = createRateLimiter({ name: "t3", limit: 1, windowMs: 60_000 });
    expect((await rl.check("k")).ok).toBe(true);
    expect((await rl.check("k")).ok).toBe(false);
    rl.reset("k");
    expect((await rl.check("k")).ok).toBe(true);
  });

  it("varre buckets expirados quando passa de maxBuckets (anti-DoS de memória)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const rl = createRateLimiter({
      name: "evict",
      limit: 5,
      windowMs: 1000,
      maxBuckets: 1,
    });
    await rl.check("a"); // bucket "a" expira em t=1000
    expect(rl.size()).toBe(1);

    vi.setSystemTime(2000); // "a" agora está expirado
    await rl.check("b"); // ao inserir "b", size passa de maxBuckets → varre "a"
    expect(rl.size()).toBe(1);
  });
});
