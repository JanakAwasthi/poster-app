/**
 * §91 — Google sign-in gating and the ID-token exchange (spec §12).
 * The client id is read at import time, so every case re-imports the module
 * under a controlled env; the native guards are mirrored in the mock exactly
 * as the library documents them (type-based responses).
 */
import { controlsOf, type SupabaseMockControls } from "@app/test-utils/supabase-mock";

jest.mock("react-native-nitro-google-signin", () => ({
  GoogleOneTapSignIn: {
    configure: jest.fn(),
    checkPlayServices: jest.fn(),
    signIn: jest.fn(),
    createAccount: jest.fn(),
    presentExplicitSignIn: jest.fn(),
  },
  isCancelledResponse: (response: { type?: string } | null | undefined) =>
    response?.type === "cancelled",
  isNoSavedCredentialFoundResponse: (response: { type?: string } | null | undefined) =>
    response?.type === "no_saved_credential",
  isSuccessResponse: (response: { type?: string } | null | undefined) =>
    response?.type === "success",
  isErrorWithCode: (cause: unknown): cause is { code: number } =>
    typeof cause === "object" && cause !== null && typeof (cause as { code?: unknown }).code === "number",
  statusCodes: { SIGN_IN_CANCELLED: 12501 },
}));
jest.mock("@app/lib/supabase/client", () =>
  require("@app/test-utils/supabase-mock").createSupabaseMock(),
);

type Nitro = typeof import("react-native-nitro-google-signin");
type GoogleModule = typeof import("@app/lib/google-signin");
type SignInResponse = Awaited<ReturnType<Nitro["GoogleOneTapSignIn"]["signIn"]>>;

const ORIGINAL_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const CLIENT_ID = "1234567890-abc.apps.googleusercontent.com";

type Loaded = {
  mod: GoogleModule;
  client: SupabaseMockControls;
  nitro: Nitro;
  signIn: jest.MockedFunction<Nitro["GoogleOneTapSignIn"]["signIn"]>;
  createAccount: jest.MockedFunction<Nitro["GoogleOneTapSignIn"]["createAccount"]>;
  presentExplicitSignIn: jest.MockedFunction<
    Nitro["GoogleOneTapSignIn"]["presentExplicitSignIn"]
  >;
  checkPlayServices: jest.MockedFunction<Nitro["GoogleOneTapSignIn"]["checkPlayServices"]>;
  configure: jest.MockedFunction<Nitro["GoogleOneTapSignIn"]["configure"]>;
};

async function load(clientId: string | undefined): Promise<Loaded> {
  if (clientId === undefined) {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  } else {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = clientId;
  }
  jest.resetModules();

  const mod = require("@app/lib/google-signin") as GoogleModule;
  const client = controlsOf(require("@app/lib/supabase/client"));
  const nitro = require("react-native-nitro-google-signin") as Nitro;

  return {
    mod,
    client,
    nitro,
    signIn: jest.mocked(nitro.GoogleOneTapSignIn.signIn),
    createAccount: jest.mocked(nitro.GoogleOneTapSignIn.createAccount),
    presentExplicitSignIn: jest.mocked(nitro.GoogleOneTapSignIn.presentExplicitSignIn),
    checkPlayServices: jest.mocked(nitro.GoogleOneTapSignIn.checkPlayServices),
    configure: jest.mocked(nitro.GoogleOneTapSignIn.configure),
  };
}

function response(value: unknown): SignInResponse {
  return value as SignInResponse;
}

const SUCCESS = { type: "success", data: { idToken: "google-id-token" } };
const CANCELLED = { type: "cancelled" };
const NO_SAVED = { type: "no_saved_credential" };

afterAll(() => {
  if (ORIGINAL_CLIENT_ID === undefined) {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  } else {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = ORIGINAL_CLIENT_ID;
  }
});

describe("availability gate", () => {
  it("hides sign-in without a configured web client id", async () => {
    const app = await load(undefined);

    expect(app.mod.googleSignInAvailable).toBe(false);
    expect(app.mod.GOOGLE_WEB_CLIENT_ID).toBe("");
    expect(await app.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "missing_config",
    });
    expect(app.configure).not.toHaveBeenCalled();
    expect(app.checkPlayServices).not.toHaveBeenCalled();
  });

  it("exposes a trimmed client id when the env var is set", async () => {
    const app = await load(`  ${CLIENT_ID}\n`);

    expect(app.mod.googleSignInAvailable).toBe(true);
    expect(app.mod.GOOGLE_WEB_CLIENT_ID).toBe(CLIENT_ID);
  });
});

describe("signInWithGoogle", () => {
  it("configures once and exchanges the id token with Supabase", async () => {
    const app = await load(CLIENT_ID);
    app.signIn.mockResolvedValue(response(SUCCESS));
    app.checkPlayServices.mockResolvedValue(undefined);
    app.client.configure({ session: null });

    expect(await app.mod.signInWithGoogle()).toEqual({ ok: true });
    expect(app.configure).toHaveBeenCalledTimes(1);
    expect(app.configure).toHaveBeenCalledWith({ webClientId: CLIENT_ID });
    expect(app.checkPlayServices).toHaveBeenCalledTimes(1);

    const tokenCall = app.client.calls.find(
      (call) => call.method === "signInWithIdToken",
    );
    expect(tokenCall?.args?.[0]).toEqual({ provider: "google", token: "google-id-token" });

    // A second sign-in reuses the same configure() call.
    expect(await app.mod.signInWithGoogle()).toEqual({ ok: true });
    expect(app.configure).toHaveBeenCalledTimes(1);
  });

  it("creates an account when no saved credential exists", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response(NO_SAVED));
    app.createAccount.mockResolvedValue(response(SUCCESS));
    app.client.configure({ session: null });

    expect(await app.mod.signInWithGoogle()).toEqual({ ok: true });
    expect(app.createAccount).toHaveBeenCalledTimes(1);
    expect(app.presentExplicitSignIn).not.toHaveBeenCalled();
  });

  it("falls back to the explicit sign-in dialog when nothing is saved", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response(NO_SAVED));
    app.createAccount.mockResolvedValue(response(NO_SAVED));
    app.presentExplicitSignIn.mockResolvedValue(response(SUCCESS));
    app.client.configure({ session: null });

    expect(await app.mod.signInWithGoogle()).toEqual({ ok: true });
    expect(app.presentExplicitSignIn).toHaveBeenCalledTimes(1);
  });

  it("explains when no Google account can be used at all", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response(NO_SAVED));
    app.createAccount.mockResolvedValue(response(NO_SAVED));
    app.presentExplicitSignIn.mockResolvedValue(response(NO_SAVED));

    expect(await app.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "error",
      detail: expect.stringContaining("No Google account could sign in"),
    });
  });

  it("maps a user-cancelled sheet without touching Supabase", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response(CANCELLED));
    app.client.configure({ session: null });

    expect(await app.mod.signInWithGoogle()).toEqual({ ok: false, error: "cancelled" });
    expect(app.client.calls.some((call) => call.method === "signInWithIdToken")).toBe(false);
  });

  it("maps a success payload that lost its id token to error", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response({ type: "success", data: {} }));

    expect(await app.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "error",
      detail: "Google returned no ID token.",
    });
  });

  it("maps a failed Supabase exchange to error", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response(SUCCESS));
    app.client.configure({
      session: null,
      signInWithIdToken: async () => ({ error: { message: "aud mismatch" } }),
    });

    expect(await app.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "error",
      detail: "aud mismatch",
    });
  });

  it("maps a cancelled play-services throw and a plain failure alike", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockRejectedValue({ code: 12501 });
    expect(await app.mod.signInWithGoogle()).toEqual({ ok: false, error: "cancelled" });

    const second = await load(CLIENT_ID);
    second.checkPlayServices.mockRejectedValue(new Error("play services missing"));
    expect(await second.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "error",
      detail: "play services missing",
    });
  });

  it("maps a non-success library response to error", async () => {
    const app = await load(CLIENT_ID);
    app.checkPlayServices.mockResolvedValue(undefined);
    app.signIn.mockResolvedValue(response({ type: "error", code: 7 }));

    expect(await app.mod.signInWithGoogle()).toEqual({
      ok: false,
      error: "error",
      detail: "Google error 7",
    });
  });
});
