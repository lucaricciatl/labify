import { useState, useEffect } from "react";
import { Cloud, CloudOff, CheckCircle, AlertCircle, Upload } from "lucide-react";
import { setupWebDAV, disconnectWebDAV, loadWebDAVConfig, testWebDAV } from "../sync";
import { useStore } from "../store";
import Modal from "./Modal";

export default function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pushLocalData } = useStore();
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fileName, setFileName] = useState("labify-backup.json");
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [connected, setConnected] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushStatus, setPushStatus] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const cfg = loadWebDAVConfig();
    if (cfg) {
      setUrl(cfg.url);
      setUsername(cfg.username);
      setPassword(cfg.password);
      setFileName(cfg.fileName);
      setConnected(true);
    }
    setStatus(null);
  }, [open]);

  const handleTest = async () => {
    setStatus(null);
    setSaving(true);
    const res = await testWebDAV({ url, username, password });
    setStatus(res);
    setSaving(false);
  };

  const handleSave = async () => {
    if (!url.trim() || !username.trim()) return;
    setStatus(null);
    setSaving(true);
    const res = await setupWebDAV({ url, username, password, fileName: fileName.trim() || "labify-backup.json" });
    setStatus(res);
    setSaving(false);
    if (res.ok) setConnected(true);
  };

  const handleDisconnect = () => {
    disconnectWebDAV();
    setConnected(false);
    setUrl("");
    setUsername("");
    setPassword("");
    setStatus({ ok: true, message: "Disconnected" });
  };

  const handlePush = async () => {
    setPushStatus(null);
    setPushing(true);
    try {
      const res = await pushLocalData();
      setPushStatus({ ok: res.pushed > 0, message: res.message });
    } catch (e) {
      setPushStatus({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setPushing(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Cloud Sync (WebDAV)">
      <div className="form">
        <div className="field">
          <label>Server URL</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://my-cloud.example.com/remote.php/dav/files/user/"
          />
        </div>
        <div className="row">
          <div className="field">
            <label>Username</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label>Backup File Name</label>
          <input value={fileName} onChange={(e) => setFileName(e.target.value)} />
        </div>

        {status && (
          <div className={`sync-status ${status.ok ? "ok" : "err"}`}>
            {status.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
            <span>{status.message}</span>
          </div>
        )}

        <div className="form-actions">
          {connected ? (
            <button className="btn-secondary" onClick={handleDisconnect}>
              <CloudOff size={14} /> Disconnect
            </button>
          ) : (
            <button className="btn-secondary" onClick={handleTest} disabled={saving}>
              <Cloud size={14} /> Test
            </button>
          )}
          <button className="btn-primary" onClick={handleSave} disabled={saving || !url.trim() || !username.trim()}>
            {connected ? "Update" : "Connect"}
          </button>
        </div>

        <div className="field" style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #E0E6EA" }}>
          <label>Shared server database</label>
          <p style={{ fontSize: 12, color: "#78909C", margin: "4px 0 10px" }}>
            Upload experiments, designs and inventory that exist in this browser but not yet on the
            shared server. This runs automatically on page load; use the button if you need to force it.
          </p>
          <button className="btn-secondary" onClick={handlePush} disabled={pushing}>
            <Upload size={14} /> {pushing ? "Uploading…" : "Upload this browser's data"}
          </button>
          {pushStatus && (
            <div className={`sync-status ${pushStatus.ok ? "ok" : "err"}`} style={{ marginTop: 8 }}>
              {pushStatus.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
              <span>{pushStatus.message}</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
