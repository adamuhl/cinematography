"use client";

import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { getPublishedId, set, unset, useEditState, useFormValue, type StringInputProps } from "sanity";

async function hashPassword(password: string) {
  const iterations = 210_000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const digest = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  const toHex = (bytes: Uint8Array) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `pbkdf2:${iterations}:${toHex(salt)}:${toHex(new Uint8Array(digest))}`;
}

// Publishing can remount the input. Keep only the latest password in this tab,
// bound to the exact document and hash. Never write it to Sanity or web storage.
type RecentPassword = { id: string; hash: string; password: string; expires: number };
let recent: RecentPassword | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const lifetime = 10 * 60 * 1000;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function remember(value?: RecentPassword) {
  clearTimeout(expiryTimer);
  recent = value;
  if (value) expiryTimer = setTimeout(() => remember(), lifetime);
  listeners.forEach((listener) => listener());
}

function currentPassword(id: string, hash?: string) {
  if (recent && recent.id === id && recent.hash === hash && Date.now() < recent.expires) {
    return recent.password;
  }
}

const control: CSSProperties = {
  border: "1px solid #8888", borderRadius: 4, padding: "10px 12px", font: "inherit",
  background: "transparent", color: "inherit", minWidth: 0,
};
const button: CSSProperties = { ...control, cursor: "pointer" };
const primary: CSSProperties = { ...button, background: "#244de3", color: "white", borderColor: "transparent" };
const hint: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.45 };

export function ReelPasswordInput(props: StringInputProps) {
  const id = useFormValue(["_id"]);
  const documentId = typeof id === "string" ? getPublishedId(id) : "";
  return <ReelFields key={documentId} {...props} documentId={documentId} />;
}

function ReelFields({ documentId, value, onChange, readOnly, id }: StringInputProps & { documentId: string }) {
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const slug = useFormValue(["slug", "current"]);
  const active = useFormValue(["active"]);
  const expiration = useFormValue(["expiresAt"]);
  const hasPassword = useSyncExternalStore(subscribe, () => !!currentPassword(documentId, value), () => false);
  const link = typeof slug === "string" && slug.trim() && !/[/?#]/.test(slug) && slug !== "." && slug !== ".."
    ? `https://adamuhl.com/reel/${encodeURIComponent(slug)}`
    : "";
  const expiresAt = typeof expiration === "string" ? Date.parse(expiration) : NaN;
  const expired = useSyncExternalStore(
    (notify) => {
      const delay = expiresAt - Date.now();
      if (!(delay > 0)) return () => {};
      const timer = setTimeout(notify, Math.min(delay + 1, 2_147_483_647));
      return () => clearTimeout(timer);
    },
    () => expiresAt <= Date.now(),
    () => false,
  );
  const pending = saving || !!password.trim();

  const savePassword = async () => {
    const trimmed = password.trim();
    if (!trimmed || saving || readOnly || !documentId) return;
    setSaving(true);
    setError(false);
    try {
      const hash = await hashPassword(trimmed);
      onChange(set(hash));
      remember({ id: documentId, hash, password: trimmed, expires: Date.now() + lifetime });
      setPassword("");
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <input
        id={id}
        type="password"
        autoComplete="new-password"
        readOnly={readOnly || saving}
        value={password}
        placeholder={value ? "Enter a new password to replace the current one" : "Enter a password"}
        onChange={(event) => { setPassword(event.currentTarget.value); setError(false); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void savePassword();
          }
        }}
        style={control}
      />
      {!readOnly && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            disabled={!password.trim() || saving || !documentId}
            onClick={savePassword}
            style={{ ...button, opacity: password.trim() && !saving ? 1 : 0.55 }}
          >
            {saving ? "Saving…" : value ? "Replace password" : "Set password"}
          </button>
          {value && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                onChange(unset());
                if (recent?.id === documentId) remember();
                setPassword("");
                setError(false);
              }}
              style={button}
            >
              Remove password
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" style={hint}>Couldn’t set the password. Try again.</p>}
      {value && !pending && (
        <p style={hint}>
          {hasPassword
            ? "Password set. You can copy it for 10 minutes in this tab, until you reload or set another password."
            : "A password is set. Sanity can’t recover it. You can still copy the link."}
        </p>
      )}
      {!link ? (
        <p style={hint}>Fill in Private link above to copy the reel address.</p>
      ) : active === false ? (
        <p style={hint}>Turn on Active and publish before sharing this reel.</p>
      ) : expired ? (
        <p style={hint}>This reel has expired. Update Expiration and publish before sharing.</p>
      ) : pending ? (
        <p style={hint}>Save or clear the password field before copying.</p>
      ) : documentId ? (
        <CopyReel
          key={JSON.stringify([link, value, hasPassword])}
          documentId={documentId}
          link={link}
          hash={value}
          hasPassword={hasPassword}
        />
      ) : null}
    </div>
  );
}

function CopyReel({ documentId, link, hash, hasPassword }: {
  documentId: string; link: string; hash?: string; hasPassword: boolean;
}) {
  const { published, draft, ready } = useEditState(documentId, "privateReel");
  const [result, setResult] = useState<"link" | "both" | "manual" | "expired" | null>(null);
  const [manualPassword, setManualPassword] = useState(false);
  const reminder = !ready || !published || draft;

  async function copy(includePassword: boolean) {
    const password = includePassword ? currentPassword(documentId, hash) : undefined;
    if (includePassword && !password) {
      setResult("expired");
      return;
    }
    try {
      await navigator.clipboard.writeText(password ? `${link}\nPassword: ${password}` : link);
      setResult(password ? "both" : "link");
    } catch {
      setManualPassword(includePassword);
      setResult("manual");
    }
  }

  return (
    <div style={{ display: "grid", gap: 9, borderTop: "1px solid #8885", paddingTop: 14 }}>
      <strong style={{ fontSize: 14 }}>Share reel</strong>
      <span style={{ ...hint, overflowWrap: "anywhere" }}>{link}</span>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {hasPassword && (
          <button type="button" style={primary} onClick={() => copy(true)}>Copy link &amp; password</button>
        )}
        <button type="button" style={hasPassword ? button : primary} onClick={() => copy(false)}>Copy link</button>
      </div>
      <div role="status" style={hint}>
        {result === "both" && "Link and password copied. "}
        {result === "link" && "Link copied. "}
        {result === "expired" && "The password copy window has closed. "}
        {reminder && "Publish the reel before sending it."}
      </div>
      {result === "manual" && (
        <label style={hint}>
          Clipboard access was blocked. Select and copy the text below.
          <textarea
            readOnly
            rows={3}
            onFocus={(event) => event.currentTarget.select()}
            value={manualPassword ? `${link}\nPassword: ${currentPassword(documentId, hash) ?? ""}` : link}
            style={{ ...control, width: "100%", marginTop: 6, boxSizing: "border-box" }}
          />
        </label>
      )}
    </div>
  );
}
