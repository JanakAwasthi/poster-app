/**
 * §91 — validation. The zod schemas are shared with the web, so these
 * tests pin the exact copy both platforms must show.
 */
import { forgotSchema, signInSchema, signUpSchema } from "@/lib/validation/auth";
import { createPosterSchema } from "@/lib/validation/posters";
import { messageBodySchema, reactionEmojiSchema } from "@/lib/validation/messages";

function firstIssue(result: { success: false; error: { issues: { message: string }[] } }): string {
  return result.error.issues[0]?.message ?? "";
}

describe("signInSchema", () => {
  it("accepts an email and a password", () => {
    expect(signInSchema.safeParse({ email: "a@b.com", password: "hunter22" }).success).toBe(true);
  });

  it("rejects a malformed email with the shared message", () => {
    const parsed = signInSchema.safeParse({ email: "nope", password: "x" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("Enter a valid email address.");
  });

  it("rejects an empty password", () => {
    const parsed = signInSchema.safeParse({ email: "a@b.com", password: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("Enter your password.");
  });
});

describe("signUpSchema", () => {
  const valid = { email: "person@gmail.com", password: "longenough", fullName: "Ada Lovelace" };

  it("accepts a permanent email, a long enough password and a real name", () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects passwords under 8 characters", () => {
    const parsed = signUpSchema.safeParse({ ...valid, password: "short" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("At least 8 characters.");
  });

  it("rejects a one-character full name", () => {
    const parsed = signUpSchema.safeParse({ ...valid, fullName: "A" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("Tell us what to call you.");
  });

  it("rejects disposable email domains with the shared message", () => {
    const disposable = signUpSchema.safeParse({ ...valid, email: "someone@mailinator.com" });
    expect(disposable.success).toBe(false);
    if (!disposable.success) {
      expect(firstIssue(disposable)).toBe(
        "Temporary email addresses aren't accepted — please use a permanent one.",
      );
    }
  });
});

describe("forgotSchema", () => {
  it("accepts a valid email", () => {
    expect(forgotSchema.safeParse({ email: "person@gmail.com" }).success).toBe(true);
  });

  it("rejects a malformed email", () => {
    const parsed = forgotSchema.safeParse({ email: "person@" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("Enter a valid email address.");
  });
});

describe("createPosterSchema", () => {
  const valid = {
    title: "Bike for sale",
    categoryId: "10000000-0000-4000-8000-000000000001",
    locationPrivacy: "area" as const,
    visibility: "public" as const,
  };

  it("accepts a minimal notice", () => {
    expect(createPosterSchema.safeParse(valid).success).toBe(true);
  });

  it("requires one of the three location privacy modes", () => {
    for (const locationPrivacy of ["exact", "approximate", "area"] as const) {
      expect(createPosterSchema.safeParse({ ...valid, locationPrivacy }).success).toBe(true);
    }
    const parsed = createPosterSchema.safeParse({ ...valid, locationPrivacy: "hidden" });
    expect(parsed.success).toBe(false);
  });

  it("bounds coordinates like the database", () => {
    expect(createPosterSchema.safeParse({ ...valid, lat: 91 }).success).toBe(false);
    expect(createPosterSchema.safeParse({ ...valid, lat: -91 }).success).toBe(false);
    expect(createPosterSchema.safeParse({ ...valid, lng: 181 }).success).toBe(false);
    expect(createPosterSchema.safeParse({ ...valid, lat: 12.97, lng: 77.59 }).success).toBe(true);
  });

  it("enforces the title bounds", () => {
    const parsed = createPosterSchema.safeParse({ ...valid, title: "Hi" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(firstIssue(parsed)).toBe("Give your notice a title of at least 5 characters.");
    }
    expect(createPosterSchema.safeParse({ ...valid, title: "x".repeat(121) }).success).toBe(false);
  });

  it("caps a notice at 8 photos", () => {
    const parsed = createPosterSchema.safeParse({
      ...valid,
      imagePaths: Array.from({ length: 9 }, (_, i) => `posters/${i}.jpg`),
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("A notice can carry up to 8 photos.");
  });

  it("only allows public or unlisted visibility", () => {
    expect(createPosterSchema.safeParse({ ...valid, visibility: "friends" }).success).toBe(false);
    expect(createPosterSchema.safeParse({ ...valid, visibility: "unlisted" }).success).toBe(true);
  });
});

describe("messageBodySchema", () => {
  it("accepts and trims a normal message", () => {
    const parsed = messageBodySchema.safeParse("  hello there  ");
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe("hello there");
  });

  it("rejects an empty message with the shared message", () => {
    const parsed = messageBodySchema.safeParse("   ");
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed)).toBe("Write something first.");
  });

  it("caps messages at 2000 characters", () => {
    const parsed = messageBodySchema.safeParse("x".repeat(2001));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(firstIssue(parsed)).toBe("Messages are capped at 2000 characters.");
    }
    expect(messageBodySchema.safeParse("x".repeat(2000)).success).toBe(true);
  });
});

describe("reactionEmojiSchema", () => {
  it("accepts a quick reaction emoji", () => {
    expect(reactionEmojiSchema.safeParse("👍").success).toBe(true);
  });

  it("rejects an empty or overlong emoji value", () => {
    expect(reactionEmojiSchema.safeParse("").success).toBe(false);
    expect(reactionEmojiSchema.safeParse("x".repeat(9)).success).toBe(false);
  });
});
