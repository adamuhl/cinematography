"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  getPublishedId, set, unset, useClient, useCurrentUser, useEditState, useFormValue, type StringInputProps,
} from "sanity";
import { hashPassword, matchesPassword, reelCopyStore } from "../lib/reel-copy";

const studioApi = { apiVersion: "2025-02-19" };

type CopyState = {
  hash: string;
  password?: string;
  status: "saved" | "missing" | "temporary" | "unavailable";
};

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
  const userId = useCurrentUser()?.id ?? "";
  return <ReelFields key={JSON.stringify([userId, documentId])} {...props} documentId={documentId} userId={userId} />;
}

function ReelFields({ documentId, userId, value, onChange, readOnly, id }: StringInputProps & {
  documentId: string; userId: string;
}) {
  const client = useClient(studioApi);
  const store = useMemo(() => reelCopyStore(client.withConfig({ useCdn: false }), userId, documentId),
    [client, userId, documentId]);
  const [saved, setSaved] = useState<CopyState>();
  const [replacing, setReplacing] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const slug = useFormValue(["slug", "current"]);
  const active = useFormValue(["active"]);
  const expiration = useFormValue(["expiresAt"]);
  const current = saved?.hash === value && value ? saved : undefined;
  const loading = !!value && !current;
  const rememberExisting = !!value && !current?.password && !replacing;

  useEffect(() => {
    if (!value || !userId || !documentId || saving || current) return;
    let cancelled = false;
    store.load(value).then((found) => {
      if (!cancelled) setSaved({ hash: value, password: found, status: found ? "saved" : "missing" });
    }).catch(() => {
      if (!cancelled) setSaved({ hash: value, status: "unavailable" });
    });
    return () => { cancelled = true; };
  }, [value, store, current, userId, documentId, saving]);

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
    if (!trimmed || saving || loading || readOnly || !documentId || !userId) return;
    setSaving(true);
    setError("");
    try {
      if (rememberExisting && value && !await matchesPassword(trimmed, value)) {
        setError("That password doesn’t match. Try again or choose Change password.");
        return;
      }
      const hash = rememberExisting && value ? value : await hashPassword(trimmed);
      let status: CopyState["status"] = "saved";
      try {
        await store.save(hash, trimmed);
      } catch {
        status = "temporary";
      }
      setSaved({ hash, password: trimmed, status });
      if (!rememberExisting) onChange(set(hash));
      setPassword("");
      setReplacing(false);
    } catch {
      setError("Couldn’t save the password. Try again.");
    } finally {
      setSaving(false);
    }
  };

  async function removePassword() {
    if (readOnly || saving) return;
    setSaving(true);
    setError("");
    try {
      await store.remove();
    } catch {
      setError("Couldn’t clear the saved copy. Check your connection and try removing it again.");
      setSaving(false);
      return;
    }
    setSaved(undefined);
    setPassword("");
    setReplacing(false);
    onChange(unset());
    setSaving(false);
  }

  const action = rememberExisting ? "Remember password" : value ? "Replace password" : "Set password";

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <input
        id={id}
        type="password"
        autoComplete="new-password"
        readOnly={readOnly || saving || loading}
        value={password}
        placeholder={rememberExisting ? "Enter the existing password once" : value ? "Enter a new password" : "Enter a password"}
        onChange={(event) => { setPassword(event.currentTarget.value); setError(""); }}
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
            disabled={!password.trim() || saving || loading || !documentId || !userId}
            onClick={savePassword}
            style={{ ...button, opacity: password.trim() && !saving ? 1 : 0.55 }}
          >
            {saving ? "Saving…" : action}
          </button>
          {value && !loading && !current?.password && (
            <button
              type="button"
              disabled={saving}
              onClick={() => { setReplacing(!replacing); setPassword(""); setError(""); }}
              style={button}
            >
              {replacing ? "Use existing password" : "Change password"}
            </button>
          )}
          {value && (
            <button type="button" disabled={saving} onClick={removePassword} style={button}>
              Remove password
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" style={hint}>{error}</p>}
      {loading && !saving && <p style={hint}>Checking for your saved copy…</p>}
      {current?.status === "temporary" && (
        <p role="alert" style={hint}>Couldn’t save a copy for later. Copy it now before leaving this reel.</p>
      )}
      {current?.status === "unavailable" && (
        <p role="alert" style={hint}>Couldn’t load your saved copy. Reload to retry or enter the existing password.</p>
      )}
      {current?.status === "missing" && !replacing && (
        <p style={hint}>Enter this reel’s password once and click Remember password. The link and password stay the same.</p>
      )}
      {current?.status === "saved" && !pending && (
        <p style={hint}>Saved for later. Reopen this reel with the same Sanity account to copy it again.</p>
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
          key={JSON.stringify([link, value, current?.status])}
          documentId={documentId}
          link={link}
          savedPassword={current?.password}
        />
      ) : null}
    </div>
  );
}

function CopyReel({ documentId, link, savedPassword }: {
  documentId: string; link: string; savedPassword?: string;
}) {
  const { published, draft, ready } = useEditState(documentId, "privateReel");
  const [result, setResult] = useState<"link" | "both" | "manual" | null>(null);
  const [manualPassword, setManualPassword] = useState(false);
  const reminder = !ready || !published || draft;

  async function copy(includePassword: boolean) {
    const password = includePassword ? savedPassword : undefined;
    if (includePassword && !password) return;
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
        {savedPassword && (
          <button type="button" style={primary} onClick={() => copy(true)}>Copy link &amp; password</button>
        )}
        <button type="button" style={savedPassword ? button : primary} onClick={() => copy(false)}>Copy link</button>
      </div>
      <div role="status" style={hint}>
        {result === "both" && "Link and password copied. "}
        {result === "link" && "Link copied. "}
        {reminder && "Publish the reel before sending it."}
      </div>
      {result === "manual" && (
        <label style={hint}>
          Clipboard access was blocked. Select and copy the text below.
          <textarea
            readOnly
            rows={3}
            onFocus={(event) => event.currentTarget.select()}
            value={manualPassword ? `${link}\nPassword: ${savedPassword}` : link}
            style={{ ...control, width: "100%", marginTop: 6, boxSizing: "border-box" }}
          />
        </label>
      )}
    </div>
  );
}
