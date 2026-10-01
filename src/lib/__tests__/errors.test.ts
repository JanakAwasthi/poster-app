import { plainError } from "@app/lib/errors";

const OFFLINE = "You're offline. Check your internet connection and try again.";

describe("plainError", () => {
  it("returns the fallback for empty or non-string input", () => {
    expect(plainError("", "Generic")).toBe("Generic");
    expect(plainError(null, "Generic")).toBe("Generic");
    expect(plainError(undefined, "Generic")).toBe("Generic");
    expect(plainError(new Error(""), "Generic")).toBe("Generic");
    expect(plainError({ code: 500 }, "Generic")).toBe("Generic");
  });

  it("collapses every transport failure to one offline sentence", () => {
    expect(plainError("Network request failed", "Generic")).toBe(OFFLINE);
    expect(
      plainError(
        "java.net.UnknownHostException: Unable to resolve host \"api.example.com\"",
        "Generic",
      ),
    ).toBe(OFFLINE);
    expect(
      plainError("The Internet connection appears to be offline.", "Generic"),
    ).toBe(OFFLINE);
    expect(plainError("Connection refused", "Generic")).toBe(OFFLINE);
    expect(plainError(new TypeError("fetch failed"), "Generic")).toBe(OFFLINE);
  });

  it("maps recognised auth failures to friendly copy", () => {
    expect(plainError("Invalid login credentials", "Generic")).toBe(
      "Wrong email or password.",
    );
    expect(plainError("Email not confirmed", "Generic")).toBe(
      "Confirm your email address first, then try signing in.",
    );
    expect(plainError("User already registered", "Generic")).toBe(
      "That email already has an account — try signing in instead.",
    );
    expect(plainError("Rate limit exceeded", "Generic")).toBe(
      "Too many attempts — wait a minute and try again.",
    );
    expect(plainError("Invalid Refresh Token: Refresh Token Not Found", "Generic")).toBe(
      "Your session expired — sign in again.",
    );
  });

  it("never lets internals through", () => {
    const stack = "Error: boom\n    at fn (file:///app/index.js:12:3)";
    expect(plainError(stack, "Generic")).toBe("Generic");
    expect(plainError("DEVELOPER_ERROR", "Generic")).toBe("Generic");
    expect(plainError("file_too_large", "Generic")).toBe("Generic");
    expect(plainError('{"error":"db down"}', "Generic")).toBe("Generic");
    expect(
      plainError("select * from posters where id = 'x' syntax error", "Generic"),
    ).toBe("Generic");
    expect(plainError("x".repeat(200), "Generic")).toBe("Generic");
    expect(
      plainError("Failed to execute at https://api.example.com/v1:42", "Generic"),
    ).toBe("Generic");
  });

  it("passes clean human sentences through untouched", () => {
    expect(
      plainError("Title must contain at least 3 characters", "Generic"),
    ).toBe("Title must contain at least 3 characters");
    expect(plainError("No further details.", "Generic")).toBe("No further details.");
    expect(
      plainError("That photo is too large (max 8 MB).", "Generic"),
    ).toBe("That photo is too large (max 8 MB).");
  });
});
