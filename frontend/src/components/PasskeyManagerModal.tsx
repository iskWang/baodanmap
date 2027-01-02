import { useEffect, useRef, useState, type FormEvent } from "react";
import { authError, type AuthClient, type PasskeySummary } from "../lib/authClient";
import { XIcon } from "./Icons";

function usePasskeys(client: AuthClient, expectedUserId: string) {
  const [keys, setKeys] = useState<PasskeySummary[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"loading" | "adding" | "deleting" | null>("loading");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [failedToLoad, setFailedToLoad] = useState(false);

  useEffect(() => {
    let active = true;
    void client.listPasskeys(expectedUserId).then((list) => {
      if (active) setKeys(list);
    }).catch((err: unknown) => {
      if (!active) return;
      setFailedToLoad(true);
      setError(authError(err).message);
    }).finally(() => {
      if (active) setBusy(null);
    });
    return () => { active = false; };
  }, [client, expectedUserId]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy("adding");
    setError(null);
    setNotice("");
    try {
      const key = await client.addPasskey(name.trim() || undefined, expectedUserId);
      setKeys((current) => [...current, key]);
      setName("");
      setNotice("已新增 Passkey。");
    } catch (err) {
      setError(authError(err).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string, label: string) {
    if (busy || !window.confirm(`刪除「${label}」？刪除後就不能再用這把 Passkey 登入。`)) return;
    setBusy("deleting");
    setError(null);
    setNotice("");
    try {
      await client.deletePasskey(id, expectedUserId);
      setKeys((current) => current.filter((item) => item.id !== id));
      setNotice("已刪除 Passkey。");
    } catch (err) {
      setError(authError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return { keys, name, setName, busy, error, notice, failedToLoad, add, remove };
}

interface PasskeyManagerProps {
  readonly client: AuthClient;
  readonly expectedUserId: string;
  readonly onClose: () => void;
}

export function PasskeyManagerModal({ client, expectedUserId, onClose }: PasskeyManagerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { keys, name, setName, busy, error, notice, failedToLoad, add, remove } = usePasskeys(client, expectedUserId);
  const supported = client.isPasskeySupported();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} className="passkey-manager" aria-labelledby="passkey-title" onCancel={dismiss}>
      <header>
        <h2 id="passkey-title" className="v2-pane-title">管理 Passkey</h2>
        <button type="button" className="v2-btn v2-btn--ghost" aria-label="關閉" onClick={dismiss}>
          <XIcon size={18} />
        </button>
      </header>
      <p>設定後，就能用裝置的指紋、臉部辨識或螢幕鎖定方式登入。</p>
      {error && <p role="alert" className="v2-auth-error-box">{error}</p>}
      <div role="status">
        {busy === "loading" ? "正在讀取 Passkey…" : busy === "adding" ? "請在裝置上完成驗證…"
          : busy === "deleting" ? "正在刪除 Passkey…" : notice}
      </div>
      {failedToLoad ? <p>無法讀取清單，請關閉後再開啟。</p> : (
        <>
          {!busy && !keys.length && <p>尚未設定 Passkey。</p>}
          {keys.length > 0 && (
            <ul aria-label="已設定的 Passkey">
              {keys.map((key, index) => {
                const label = key.name || `Passkey ${index + 1}`;
                return (
                  <li key={key.id}>
                    <span>{label}</span>
                    <button type="button" className="v2-btn v2-btn--ghost" aria-label={`刪除 ${label}`}
                      disabled={Boolean(busy)} onClick={() => void remove(key.id, label)}>刪除</button>
                  </li>
                );
              })}
            </ul>
          )}
          {supported ? (
            <form onSubmit={add}>
              <label htmlFor="passkey-name" className="v2-field-label">Passkey 名稱（選填）</label>
              <input id="passkey-name" className="v2-input" placeholder="例如：我的手機" maxLength={64}
                value={name} disabled={Boolean(busy)} onChange={(event) => setName(event.target.value)} />
              <button className="v2-btn v2-btn--primary" disabled={Boolean(busy)}>新增 Passkey</button>
            </form>
          ) : <p>此瀏覽器無法新增 Passkey，請改用支援 Passkey 的瀏覽器。</p>}
        </>
      )}
    </dialog>
  );
}
