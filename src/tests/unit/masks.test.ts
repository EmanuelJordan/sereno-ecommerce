import { describe, expect, it } from "vitest";
import { maskCEP, maskCPF, maskPhone } from "@/lib/masks";

describe("maskCEP", () => {
  it("formata CEP completo", () => {
    expect(maskCEP("01310100")).toBe("01310-100");
  });

  it("formata parcial enquanto digita", () => {
    expect(maskCEP("013")).toBe("013");
    expect(maskCEP("013101")).toBe("01310-1");
  });

  it("ignora não-dígitos e limita a 8 dígitos", () => {
    expect(maskCEP("01310-100")).toBe("01310-100");
    expect(maskCEP("01310100999")).toBe("01310-100");
    expect(maskCEP("abc")).toBe("");
  });
});

describe("maskCPF", () => {
  it("formata CPF completo", () => {
    expect(maskCPF("52998224725")).toBe("529.982.247-25");
  });

  it("formata parcial enquanto digita", () => {
    expect(maskCPF("529")).toBe("529");
    expect(maskCPF("5299")).toBe("529.9");
    expect(maskCPF("529982247")).toBe("529.982.247");
    expect(maskCPF("5299822472")).toBe("529.982.247-2");
  });

  it("ignora não-dígitos e limita a 11 dígitos", () => {
    expect(maskCPF("529.982.247-25")).toBe("529.982.247-25");
    expect(maskCPF("529982247259999")).toBe("529.982.247-25");
    expect(maskCPF("")).toBe("");
  });
});

describe("maskPhone", () => {
  it("formata celular (11 dígitos)", () => {
    expect(maskPhone("11987654321")).toBe("(11) 98765-4321");
  });

  it("formata fixo (10 dígitos)", () => {
    expect(maskPhone("1134567890")).toBe("(11) 3456-7890");
  });

  it("formata parcial enquanto digita", () => {
    expect(maskPhone("")).toBe("");
    expect(maskPhone("1")).toBe("(1");
    expect(maskPhone("11")).toBe("(11");
    expect(maskPhone("119")).toBe("(11) 9");
    expect(maskPhone("11987")).toBe("(11) 987");
  });

  it("ignora não-dígitos e limita a 11 dígitos", () => {
    expect(maskPhone("(11) 98765-4321")).toBe("(11) 98765-4321");
    expect(maskPhone("119876543219999")).toBe("(11) 98765-4321");
  });
});
