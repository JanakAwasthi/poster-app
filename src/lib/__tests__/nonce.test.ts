/**
 * §91 — the Google sign-in nonce helpers (spec §12).
 * Digests are pinned to node's own SHA-256 so a hand-rolled implementation
 * cannot drift silently: GoTrue rejects the exchange the moment the hash of
 * the nonce and the ID-token claim disagree.
 */
import { randomNonce, sha256Hex } from "@app/lib/nonce";

describe("sha256Hex", () => {
  const VECTORS: [string, string][] = [
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    ["poster", "293b9207228b7854bc3ccb2959ebea1583e066d41983124a5b381d6fdf6575f8"],
    ["päyment", "0af0fb90163ab268eb22622d6c8f2bb43c14cbc002ff342166246fdf2c4981c7"],
    [
      "Google sign-in nonce",
      "8f4e7e075229a3c7cf45abcfc69fcf01d44ebadbc7773174acf6ce26601eda14",
    ],
    // Padding boundaries: 55/56 sit on the last-block edge, 64 starts a new one.
    [
      "a".repeat(55),
      "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318",
    ],
    [
      "a".repeat(56),
      "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a",
    ],
    [
      "a".repeat(64),
      "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb",
    ],
    [
      "a".repeat(119),
      "31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb",
    ],
    [
      "a".repeat(120),
      "2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c",
    ],
    [
      "a".repeat(1000),
      "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
    ],
    // Multi-byte BMP characters plus an astral code point (surrogate pair).
    [
      "héllo wörld 🚀",
      "29f5f135dd75f37391cd6c2b4ba87ddb705b617cb5ad611074f79d1273910967",
    ],
  ];

  it.each(VECTORS)("hashes %j to the reference digest", (input, expected) => {
    expect(sha256Hex(input)).toBe(expected);
  });

  it("returns lowercase 64-character hex", () => {
    expect(sha256Hex("anything")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is deterministic", () => {
    expect(sha256Hex("Google sign-in nonce")).toBe(sha256Hex("Google sign-in nonce"));
  });
});

describe("randomNonce", () => {
  const CRYPTO_DESCRIPTOR = Object.getOwnPropertyDescriptor(globalThis, "crypto");

  function restoreCrypto(): void {
    if (CRYPTO_DESCRIPTOR) {
      Object.defineProperty(globalThis, "crypto", CRYPTO_DESCRIPTOR);
    } else {
      delete (globalThis as { crypto?: unknown }).crypto;
    }
  }

  afterEach(() => {
    jest.restoreAllMocks();
    restoreCrypto();
  });

  it("is 64 hex characters", () => {
    expect(randomNonce()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("varies between attempts so no two sign-ins replay a token", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) seen.add(randomNonce());
    expect(seen.size).toBe(200);
  });

  it("uses crypto.getRandomValues when the runtime provides it", () => {
    const seen: Uint8Array[] = [];
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        getRandomValues: (array: Uint8Array) => {
          seen.push(array);
          array.fill(0xab);
          return array;
        },
      },
    });

    expect(randomNonce()).toBe("ab".repeat(32));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(32);
  });

  it("falls back to Math.random bytes without a usable crypto object", () => {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: {} });
    jest.spyOn(Math, "random").mockReturnValue(0);
    expect(randomNonce()).toBe("00".repeat(32));

    jest.spyOn(Math, "random").mockReturnValue(0.999999);
    expect(randomNonce()).toBe("ff".repeat(32));
  });

  it("falls back to Math.random bytes when crypto is missing entirely", () => {
    delete (globalThis as { crypto?: unknown }).crypto;
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    expect(randomNonce()).toBe("80".repeat(32));
  });
});
