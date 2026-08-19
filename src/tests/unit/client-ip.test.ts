import { describe, expect, it } from "vitest";
import { selectForwardedHop } from "@/server/http/request";

/**
 * Escolha do hop na cadeia X-Forwarded-For. A ameaça: um cliente forja
 * `XFF: <fake>` para escapar do rate limit por IP. Cada proxy confiável ANEXA o
 * peer real à DIREITA, então o hop confiável (não o forjado à esquerda) é o que
 * vale.
 */
describe("selectForwardedHop", () => {
  it("1 proxy confiável: escolhe o último hop (o peer que o nginx anexou)", () => {
    // Cliente forjou "1.2.3.4"; nginx anexou o peer real "9.9.9.9".
    expect(selectForwardedHop("1.2.3.4, 9.9.9.9", 1)).toBe("9.9.9.9");
  });

  it("1 proxy, cliente sem XFF: a cadeia tem só o IP real", () => {
    expect(selectForwardedHop("9.9.9.9", 1)).toBe("9.9.9.9");
  });

  it("2 proxies confiáveis (CDN + nginx): pega o cliente antes dos 2 hops", () => {
    // real, cdn (o nginx anexou o cdn; o cdn tinha setado o cliente).
    expect(selectForwardedHop("203.0.113.7, 172.16.0.1", 2)).toBe("203.0.113.7");
  });

  it("2 proxies, com forja à esquerda: ignora o valor forjável", () => {
    expect(selectForwardedHop("fake, 203.0.113.7, 172.16.0.1", 2)).toBe(
      "203.0.113.7",
    );
  });

  it("cadeia mais curta que o esperado → borda à direita (segura), nunca a forja", () => {
    // Espera 2 proxies mas só veio 1 item (header raspado): não confia no forjável.
    expect(selectForwardedHop("fake", 2)).toBe("fake"); // é o único e é a borda
    expect(selectForwardedHop("a, b", 5)).toBe("b"); // idx<0 → mais à direita
  });

  it("trata espaços e itens vazios; vazio → null", () => {
    expect(selectForwardedHop("  1.1.1.1 ,  2.2.2.2  ", 1)).toBe("2.2.2.2");
    expect(selectForwardedHop("", 1)).toBeNull();
    expect(selectForwardedHop(null, 1)).toBeNull();
  });
});
